-- Openranking — Invitation d'un non-inscrit à la saisie d'un score
-- (match déjà joué).
--
-- Un match réel exige deux joueurs (matches.joueur1_id / joueur2_id NOT NULL).
-- On ne relâche pas cette contrainte : la proposition vit dans
-- match_proposals jusqu'à ce que B réclame le jeton, crée son compte, et
-- valide. L'ELO n'est appliqué qu'à cette validation (cote de départ de B :
-- barème fédéral à l'inscription, sinon 1100).

begin;

-- ============================================================
-- match_proposals
-- ============================================================
create table if not exists public.match_proposals (
  id uuid primary key default uuid_generate_v4(),
  auteur_id uuid not null references public.users(id) on delete cascade,
  invited_email text not null,
  score_propose text not null,
  format_jeu text not null default 'deux_sets_gagnants'
    check (format_jeu in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break')),
  vainqueur_est_auteur boolean not null,
  abandon_par text check (abandon_par is null or abandon_par in ('auteur', 'invite')),
  date_jouee date not null,
  message_score text check (message_score is null or char_length(message_score) <= 300),
  statut text not null default 'en_attente'
    check (statut in ('en_attente', 'acceptee', 'refusee', 'expiree', 'annulee')),
  match_id uuid references public.matches(id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint match_proposals_email_minuscule check (
    invited_email = lower(invited_email)
  )
);

comment on table public.match_proposals is
  'Proposition de score envoyée à un non-inscrit. resource_id des invitations kind=match. Convertie en matches au claim, ELO appliqué seulement si B valide.';

create unique index if not exists match_proposals_unique_pending_email
  on public.match_proposals (auteur_id, invited_email)
  where statut = 'en_attente';

create index if not exists match_proposals_auteur_id_idx
  on public.match_proposals (auteur_id);

create index if not exists match_proposals_match_id_idx
  on public.match_proposals (match_id);

create index if not exists match_proposals_expires_pending_idx
  on public.match_proposals (expires_at)
  where statut = 'en_attente';

alter table public.match_proposals enable row level security;

revoke all on table public.match_proposals from anon, public;
grant select, insert, update on table public.match_proposals to authenticated;
grant all on table public.match_proposals to service_role;

create policy "L'auteur lit ses propositions de match"
  on public.match_proposals for select
  to authenticated
  using (auth.uid() = auteur_id);

create policy "L'auteur crée sa proposition de match"
  on public.match_proposals for insert
  to authenticated
  with check (auth.uid() = auteur_id);

-- L'auteur ne peut qu'annuler une proposition encore en attente.
-- claim / refuse / expire passent par des RPC security definer.
create policy "L'auteur annule sa proposition en attente"
  on public.match_proposals for update
  to authenticated
  using (auth.uid() = auteur_id and statut = 'en_attente')
  with check (auth.uid() = auteur_id and statut = 'annulee' and match_id is null);

-- ============================================================
-- invitations.kind : + match
-- ============================================================
alter table public.invitations drop constraint if exists invitations_kind_check;
alter table public.invitations
  add constraint invitations_kind_check check (kind in ('challenge', 'tournament', 'match'));

create unique index if not exists invitations_unique_pending_match
  on public.invitations (resource_id)
  where kind = 'match' and statut = 'en_attente';

-- ============================================================
-- get_invitation_preview : champs match
-- ============================================================
create or replace function public.get_invitation_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inv public.invitations;
  v_message text;
  v_tournoi_nom text;
  v_score text;
  v_date date;
  v_format text;
  v_vainqueur_est_auteur boolean;
  v_abandon text;
  v_message_score text;
begin
  if p_token is null or length(trim(p_token)) = 0 then
    return null;
  end if;

  select * into v_inv from public.invitations where token = p_token;
  if not found then
    return null;
  end if;

  if v_inv.kind = 'challenge' then
    select message into v_message from public.challenges where id = v_inv.resource_id;
  elsif v_inv.kind = 'tournament' then
    select nom into v_tournoi_nom from public.tournaments where id = v_inv.resource_id;
  elsif v_inv.kind = 'match' then
    select score_propose, date_jouee, format_jeu, vainqueur_est_auteur, abandon_par, message_score
      into v_score, v_date, v_format, v_vainqueur_est_auteur, v_abandon, v_message_score
      from public.match_proposals
      where id = v_inv.resource_id;
  end if;

  return jsonb_build_object(
    'kind', v_inv.kind,
    'statut', v_inv.statut,
    'expires_at', v_inv.expires_at,
    'created_by_id', v_inv.created_by_id,
    'resource_id', v_inv.resource_id,
    'challenge_message', v_message,
    'tournament_nom', v_tournoi_nom,
    'match_score', v_score,
    'match_date_jouee', v_date,
    'match_format_jeu', v_format,
    'match_vainqueur_est_auteur', v_vainqueur_est_auteur,
    'match_abandon_par', v_abandon,
    'match_message_score', v_message_score
  );
end;
$$;

grant execute on function public.get_invitation_preview(text) to anon, authenticated, service_role;

-- ============================================================
-- claim_invitation : branche match
-- ============================================================
create or replace function public.claim_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invitations;
  v_challenge public.challenges;
  v_proposal public.match_proposals;
  v_uid uuid := auth.uid();
  v_match_id uuid;
  v_max int;
  v_count_b int;
  v_abandon_id uuid;
begin
  if v_uid is null then
    raise exception 'Non authentifié';
  end if;

  select * into v_inv from public.invitations where token = p_token for update;
  if not found then
    raise exception 'Invitation introuvable';
  end if;
  if v_inv.created_by_id = v_uid then
    raise exception 'Vous ne pouvez pas réclamer votre propre invitation';
  end if;
  if v_inv.statut is distinct from 'en_attente' then
    raise exception 'Cette invitation n''est plus valable';
  end if;
  if v_inv.expires_at < now() then
    update public.invitations
      set statut = 'expiree'
      where id = v_inv.id and statut = 'en_attente';
    if v_inv.kind = 'match' then
      update public.match_proposals
        set statut = 'expiree'
        where id = v_inv.resource_id and statut = 'en_attente';
    end if;
    raise exception 'Cette invitation a expiré';
  end if;

  if v_inv.kind = 'challenge' then
    select * into v_challenge from public.challenges where id = v_inv.resource_id for update;
    if not found or v_challenge.statut is distinct from 'pending' then
      raise exception 'Ce défi n''est plus en attente';
    end if;
    if v_challenge.opponent_id is not null then
      raise exception 'Ce défi a déjà un adversaire';
    end if;
    declare
      v_sexe_a text;
      v_pref_a text;
      v_sexe_b text;
      v_pref_b text;
    begin
      select sexe, preference_mixite into v_sexe_a, v_pref_a from public.users where id = v_challenge.challenger_id;
      select sexe, preference_mixite into v_sexe_b, v_pref_b from public.users where id = v_uid;
      if coalesce(v_pref_a, 'peu_importe') = 'non_mixte' or coalesce(v_pref_b, 'peu_importe') = 'non_mixte' then
        if v_sexe_b is null then
          raise exception 'Complétez votre profil (genre) avant de rejoindre cette invitation';
        end if;
        if v_sexe_a is null or v_sexe_a is distinct from v_sexe_b then
          update public.challenges set statut = 'cancelled' where id = v_challenge.id and statut = 'pending';
          update public.invitations set statut = 'annulee' where id = v_inv.id and statut = 'en_attente';
          return jsonb_build_object(
            'ok', false,
            'erreur', 'Défi impossible : l''un des deux joueurs a choisi de ne participer qu''à des rencontres non-mixtes.'
          );
        end if;
      end if;
    end;
    if exists (
      select 1 from public.challenges
      where statut = 'pending'
        and (
          (challenger_id = v_challenge.challenger_id and opponent_id = v_uid)
          or (challenger_id = v_uid and opponent_id = v_challenge.challenger_id)
        )
    ) then
      raise exception 'Vous avez déjà un défi en attente avec ce joueur';
    end if;
    if exists (
      select 1 from public.matches
      where tournament_id is null
        and statut in ('en_attente', 'contre_proposition', 'litige')
        and (
          (joueur1_id = v_challenge.challenger_id and joueur2_id = v_uid)
          or (joueur1_id = v_uid and joueur2_id = v_challenge.challenger_id)
        )
    ) then
      raise exception 'Vous avez déjà un match en cours avec ce joueur';
    end if;

    perform set_config('app.autoriser_claim_invitation', 'on', true);
    update public.challenges
      set opponent_id = v_uid
      where id = v_challenge.id;

  elsif v_inv.kind = 'tournament' then
    declare
      v_mixite text;
      v_sexe text;
    begin
      select mixite into v_mixite from public.tournaments where id = v_inv.resource_id;
      select sexe into v_sexe from public.users where id = v_uid;
      if v_mixite is distinct from 'mixte' then
        if v_sexe is null then
          raise exception 'Complétez votre profil (genre) avant de rejoindre cette invitation';
        end if;
        if (v_mixite = 'masculin' and v_sexe is distinct from 'M')
           or (v_mixite = 'feminin' and v_sexe is distinct from 'F') then
          raise exception 'Ce tournoi est réservé aux personnes de sexe %',
            case when v_mixite = 'masculin' then 'masculin' else 'féminin' end;
        end if;
      end if;
    end;
    update public.tournament_invites
      set invited_user_id = v_uid
      where tournament_id = v_inv.resource_id
        and channel = 'email'
        and statut = 'en_attente'
        and invited_email is not distinct from v_inv.invited_email
        and invited_user_id is null;

  elsif v_inv.kind = 'match' then
    select * into v_proposal from public.match_proposals where id = v_inv.resource_id for update;
    if not found or v_proposal.statut is distinct from 'en_attente' then
      raise exception 'Cette proposition de match n''est plus en attente';
    end if;
    if v_proposal.auteur_id = v_uid then
      raise exception 'Vous ne pouvez pas réclamer votre propre invitation';
    end if;

    declare
      v_sexe_a text;
      v_pref_a text;
      v_sexe_b text;
      v_pref_b text;
    begin
      select sexe, preference_mixite into v_sexe_a, v_pref_a from public.users where id = v_proposal.auteur_id;
      select sexe, preference_mixite into v_sexe_b, v_pref_b from public.users where id = v_uid;
      if coalesce(v_pref_a, 'peu_importe') = 'non_mixte' or coalesce(v_pref_b, 'peu_importe') = 'non_mixte' then
        if v_sexe_b is null then
          raise exception 'Complétez votre profil (genre) avant de rejoindre cette invitation';
        end if;
        if v_sexe_a is null or v_sexe_a is distinct from v_sexe_b then
          update public.match_proposals set statut = 'annulee' where id = v_proposal.id and statut = 'en_attente';
          update public.invitations set statut = 'annulee' where id = v_inv.id and statut = 'en_attente';
          return jsonb_build_object(
            'ok', false,
            'erreur', 'Match impossible : l''un des deux joueurs a choisi de ne participer qu''à des rencontres non-mixtes.'
          );
        end if;
      end if;
    end;

    if exists (
      select 1 from public.matches
      where tournament_id is null
        and statut in ('en_attente', 'contre_proposition', 'litige')
        and (
          (joueur1_id = v_proposal.auteur_id and joueur2_id = v_uid)
          or (joueur1_id = v_uid and joueur2_id = v_proposal.auteur_id)
        )
    ) then
      raise exception 'Vous avez déjà un match en cours avec ce joueur';
    end if;

    select coalesce((valeur #>> '{}')::int, 3) into v_max
      from public.admin_settings
      where cle = 'max_defis_simultanes_tennis';
    if v_max is null then
      v_max := 3;
    end if;

    select
      (select count(*) from public.matches
        where tournament_id is null
          and statut in ('en_attente', 'contre_proposition', 'litige')
          and (joueur1_id = v_uid or joueur2_id = v_uid))
      + (select count(*) from public.match_proposals
          where auteur_id = v_uid and statut = 'en_attente')
      into v_count_b;
    if v_count_b >= v_max then
      raise exception 'Vous avez déjà % matchs en attente de résultat. Terminez-en un avant d''enregistrer celui-ci.', v_max;
    end if;

    if v_proposal.abandon_par = 'auteur' then
      v_abandon_id := v_proposal.auteur_id;
    elsif v_proposal.abandon_par = 'invite' then
      v_abandon_id := v_uid;
    else
      v_abandon_id := null;
    end if;

    insert into public.matches (
      joueur1_id,
      joueur2_id,
      statut,
      score_propose,
      propose_par_id,
      abandon_par_id,
      date_jouee,
      message_score,
      format_jeu
    ) values (
      v_proposal.auteur_id,
      v_uid,
      'en_attente',
      v_proposal.score_propose,
      v_proposal.auteur_id,
      v_abandon_id,
      v_proposal.date_jouee,
      v_proposal.message_score,
      v_proposal.format_jeu
    )
    returning id into v_match_id;

    update public.match_proposals
      set statut = 'acceptee',
          match_id = v_match_id
      where id = v_proposal.id and statut = 'en_attente';

  else
    raise exception 'Type d''invitation inconnu';
  end if;

  update public.invitations
    set statut = 'reclaimee',
        claimed_by_id = v_uid,
        claimed_at = now()
    where id = v_inv.id and statut = 'en_attente';

  return jsonb_build_object(
    'ok', true,
    'kind', v_inv.kind,
    'resource_id', v_inv.resource_id,
    'match_id', v_match_id
  );
end;
$$;

revoke execute on function public.claim_invitation(text) from anon, public;
grant execute on function public.claim_invitation(text) to authenticated, service_role;

-- ============================================================
-- refuser_invitation_match : B refuse sans compte (jeton = capability)
-- ============================================================
create or replace function public.refuser_invitation_match(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invitations;
begin
  if p_token is null or length(trim(p_token)) = 0 then
    return jsonb_build_object('ok', false, 'erreur', 'Invitation introuvable');
  end if;

  select * into v_inv from public.invitations where token = p_token for update;
  if not found or v_inv.kind is distinct from 'match' then
    return jsonb_build_object('ok', false, 'erreur', 'Invitation introuvable');
  end if;
  if v_inv.statut is distinct from 'en_attente' then
    return jsonb_build_object('ok', false, 'erreur', 'Cette invitation n''est plus valable');
  end if;
  if v_inv.expires_at < now() then
    update public.invitations
      set statut = 'expiree'
      where id = v_inv.id and statut = 'en_attente';
    update public.match_proposals
      set statut = 'expiree'
      where id = v_inv.resource_id and statut = 'en_attente';
    return jsonb_build_object('ok', false, 'erreur', 'Cette invitation a expiré');
  end if;

  update public.invitations
    set statut = 'annulee'
    where id = v_inv.id and statut = 'en_attente';
  update public.match_proposals
    set statut = 'refusee'
    where id = v_inv.resource_id and statut = 'en_attente';

  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.refuser_invitation_match(text) from public;
grant execute on function public.refuser_invitation_match(text) to anon, authenticated, service_role;

commit;
