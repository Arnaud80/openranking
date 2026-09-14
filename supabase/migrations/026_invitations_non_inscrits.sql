-- Openranking — Invitation d'un joueur non encore inscrit (défi + tournoi).
--
-- Un non-inscrit n'a pas de ligne public.users : on ne peut donc pas poser
-- challenges.opponent_id (FK) ni passer par inviteUserByEmail, qui créait un
-- compte Auth fantôme avant même que la personne ait choisi de s'inscrire.
-- À la place : un jeton applicatif (table invitations), un mail Resend ou un
-- lien copiable, inscription normale via /signup, puis réclamation du jeton.
--
-- challenges.opponent_id devient nullable tant que le défi est en attente
-- d'inscription. Le plafond de 3 défis pending continue de s'appliquer
-- (compté sur challenger_id + statut, pas sur opponent_id).
-- Un défi vers un non-inscrit expire à 7 jours (admin_settings), un défi
-- entre inscrits reste à 72 h.

begin;

-- ============================================================
-- Réglage : délai de réponse d'un défi envoyé à un non-inscrit
-- ============================================================
insert into public.admin_settings (cle, valeur, description) values
  (
    'delai_reponse_defi_non_inscrit_heures',
    '168'::jsonb,
    'Délai (en heures) avant expiration d''un défi envoyé à un joueur non encore inscrit (email ou lien). 168 h = 7 jours.'
  )
on conflict (cle) do nothing;

-- ============================================================
-- challenges : adversaire optionnel tant qu'il n'a pas de compte
-- ============================================================
alter table public.challenges
  alter column opponent_id drop not null;

alter table public.challenges
  add column if not exists invited_email text;

comment on column public.challenges.invited_email is
  'Email saisi pour inviter un non-inscrit ; null pour un défi classique ou un lien sans email. Normalisé en minuscules côté app.';

-- Un défi sans adversaire rattaché n'existe que tant qu'il est encore
-- pending (ou clos sans avoir été réclamé : cancelled / expired). Une fois
-- accepté / refusé, opponent_id est forcément posé par claim_invitation.
alter table public.challenges
  drop constraint if exists challenges_opponent_or_pending;
alter table public.challenges
  add constraint challenges_opponent_or_pending check (
    opponent_id is not null
    or statut in ('pending', 'cancelled', 'expired')
  );

create unique index if not exists challenges_unique_pending_email
  on public.challenges (challenger_id, invited_email)
  where statut = 'pending' and invited_email is not null;

-- opponent_id n'est plus posé que par claim_invitation (drapeau
-- transaction-local) ou le service-role. Sans ça, la policy UPDATE
-- "challenger ou opponent" laisserait le challenger d'un défi encore
-- sans adversaire écrire n'importe quel uuid dans opponent_id.
create or replace function public.protege_challenge_opponent()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if new.challenger_id is distinct from old.challenger_id then
    raise exception 'challenger_id n''est pas modifiable';
  end if;
  if new.invited_email is distinct from old.invited_email then
    raise exception 'invited_email n''est pas modifiable';
  end if;
  if new.opponent_id is distinct from old.opponent_id then
    if coalesce(current_setting('app.autoriser_claim_invitation', true), '') = 'on' then
      return new;
    end if;
    raise exception 'opponent_id n''est renseigné que par claim_invitation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_challenge_opponent on public.challenges;
create trigger trg_protege_challenge_opponent
  before update on public.challenges
  for each row execute function public.protege_challenge_opponent();

-- ============================================================
-- invitations : jeton unique défi / email-tournoi
-- (le lien réutilisable de tournoi reste tournaments.lien_invitation)
-- ============================================================
create table if not exists public.invitations (
  id uuid primary key default uuid_generate_v4(),
  token text unique not null default uuid_generate_v4()::text,
  kind text not null check (kind in ('challenge', 'tournament')),
  resource_id uuid not null,
  created_by_id uuid not null references public.users(id) on delete cascade,
  invited_email text,
  claimed_by_id uuid references public.users(id) on delete set null,
  statut text not null default 'en_attente'
    check (statut in ('en_attente', 'reclaimee', 'annulee', 'expiree')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  constraint invitations_email_minuscule check (
    invited_email is null or invited_email = lower(invited_email)
  )
);

comment on table public.invitations is
  'Invitation d''un non-inscrit par email ou lien à usage unique. kind=challenge → resource_id = challenges.id ; kind=tournament → resource_id = tournaments.id (canal email uniquement ; le lien partageable réutilisable reste tournaments.lien_invitation).';

create unique index if not exists invitations_unique_pending_challenge
  on public.invitations (resource_id)
  where kind = 'challenge' and statut = 'en_attente';

create unique index if not exists invitations_unique_pending_tournament_email
  on public.invitations (resource_id, invited_email)
  where kind = 'tournament' and statut = 'en_attente' and invited_email is not null;

alter table public.invitations enable row level security;

revoke all on table public.invitations from anon, public;
grant select, insert, update on table public.invitations to authenticated;
grant all on table public.invitations to service_role;

create policy "L'auteur et le réclamant lisent l'invitation"
  on public.invitations for select
  to authenticated
  using (auth.uid() = created_by_id or auth.uid() = claimed_by_id);

create policy "L'auteur crée son invitation"
  on public.invitations for insert
  to authenticated
  with check (auth.uid() = created_by_id);

-- L'auteur peut seulement annuler une invitation encore en attente.
-- Réclamation / expiration : RPC security definer ou service-role.
create policy "L'auteur annule son invitation en attente"
  on public.invitations for update
  to authenticated
  using (auth.uid() = created_by_id and statut = 'en_attente')
  with check (auth.uid() = created_by_id and statut = 'annulee' and claimed_by_id is null);

-- ============================================================
-- Lecture publique du landing /i/[token] (pas d'email, pas de PII cachée)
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
  end if;

  return jsonb_build_object(
    'kind', v_inv.kind,
    'statut', v_inv.statut,
    'expires_at', v_inv.expires_at,
    'created_by_id', v_inv.created_by_id,
    'resource_id', v_inv.resource_id,
    'challenge_message', v_message,
    'tournament_nom', v_tournoi_nom
  );
end;
$$;

-- Lecture publique pré-login, comme get_public_profiles / pseudo_disponible.
grant execute on function public.get_invitation_preview(text) to anon, authenticated, service_role;

-- ============================================================
-- Réclamation : pose opponent_id (défi) ou invited_user_id (tournoi email)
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
  v_uid uuid := auth.uid();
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
          -- RETURN (pas RAISE) : un RAISE après ces updates les annulerait
          -- (rollback de la fonction). On libère le slot et on signale l'échec.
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
  end if;

  update public.invitations
    set statut = 'reclaimee',
        claimed_by_id = v_uid,
        claimed_at = now()
    where id = v_inv.id and statut = 'en_attente';

  return jsonb_build_object(
    'ok', true,
    'kind', v_inv.kind,
    'resource_id', v_inv.resource_id
  );
end;
$$;

revoke execute on function public.claim_invitation(text) from anon, public;
grant execute on function public.claim_invitation(text) to authenticated, service_role;

-- Trigger d'écriture : jamais appelable en RPC.
revoke execute on function public.protege_challenge_opponent() from anon, authenticated, public;

commit;
