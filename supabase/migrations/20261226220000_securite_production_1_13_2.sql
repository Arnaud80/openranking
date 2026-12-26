-- Openranking 1.13.2 — durcissement de production (2026-12-26).
-- À appliquer après validation locale. Ce fichier est aussi reproduit à la fin
-- de supabase/schema.sql pour les installations neuves.
begin;

-- ============================================================
-- 1. Intégrité des données (préflight production : aucun doublon)
-- ============================================================
alter table public.matches
  add constraint matches_joueurs_distincts check (joueur1_id <> joueur2_id) not valid;
alter table public.matches validate constraint matches_joueurs_distincts;
alter table public.matches
  add constraint matches_proposeur_participant check (
    propose_par_id is null or propose_par_id in (joueur1_id, joueur2_id)
  ) not valid;
alter table public.matches validate constraint matches_proposeur_participant;
alter table public.matches
  add constraint matches_abandonnant_participant check (
    abandon_par_id is null or abandon_par_id in (joueur1_id, joueur2_id)
  ) not valid;
alter table public.matches validate constraint matches_abandonnant_participant;
alter table public.matches
  add constraint matches_vainqueur_participant check (
    vainqueur_id is null or vainqueur_id in (joueur1_id, joueur2_id)
  ) not valid;
alter table public.matches validate constraint matches_vainqueur_participant;
alter table public.matches
  add constraint matches_terminal_coherent check (
    (statut in ('valide', 'valide_auto') and vainqueur_id is not null and score_propose is not null)
    or (statut not in ('valide', 'valide_auto') and vainqueur_id is null)
  ) not valid;
alter table public.matches validate constraint matches_terminal_coherent;

create unique index elo_history_unique_profil_match
  on public.elo_history (sport_profile_id, match_id)
  where match_id is not null;
create unique index matches_unique_paire_active_hors_tournoi
  on public.matches (least(joueur1_id, joueur2_id), greatest(joueur1_id, joueur2_id))
  where tournament_id is null and statut in ('en_attente', 'contre_proposition', 'litige');
create unique index matches_unique_position_bracket
  on public.matches (tournament_id, round, bracket_position)
  where round is not null and bracket_position is not null;
create unique index challenges_unique_paire_pending
  on public.challenges (least(challenger_id, opponent_id), greatest(challenger_id, opponent_id))
  where statut = 'pending' and opponent_id is not null;

-- ============================================================
-- 2. Email Auth = source d'identité, copie public.users protégée
-- ============================================================
create or replace function public.email_auth_courant()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select a.email from auth.users a where a.id = auth.uid();
$$;
revoke all on function public.email_auth_courant() from public, anon;
grant execute on function public.email_auth_courant() to authenticated, service_role;

create or replace function public.email_auth_pour_utilisateur(p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_email text;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  select a.email into v_email from auth.users a where a.id = p_user_id;
  return v_email;
end;
$$;
revoke all on function public.email_auth_pour_utilisateur(uuid) from public, anon, authenticated;
grant execute on function public.email_auth_pour_utilisateur(uuid) to service_role;

create or replace function public.compte_par_email_auth(p_email text)
returns table (id uuid, is_deleted boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if p_email is null or btrim(p_email) = '' then return; end if;
  return query
    select u.id, u.is_deleted
    from auth.users a
    join public.users u on u.id = a.id
    where lower(a.email) = lower(btrim(p_email))
    limit 1;
end;
$$;
revoke all on function public.compte_par_email_auth(text) from public, anon, authenticated;
grant execute on function public.compte_par_email_auth(text) to service_role;

create or replace function public.protege_email_user()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_sync_email', true), '') = 'on' then
    return new;
  end if;
  if new.email is distinct from old.email then
    raise exception 'email est synchronisé depuis auth.users, pas modifiable directement';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_email_user on public.users;
create trigger trg_protege_email_user
  before update on public.users
  for each row execute function public.protege_email_user();

create or replace function public.synchroniser_email_auth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.email is not distinct from old.email then return new; end if;
  perform set_config('app.autoriser_sync_email', 'on', true);
  update public.users set email = new.email
    where id = new.id and is_deleted = false;
  return new;
end;
$$;
drop trigger if exists trg_sync_email_auth on auth.users;
create trigger trg_sync_email_auth
  after insert or update of email on auth.users
  for each row execute function public.synchroniser_email_auth();
revoke all on function public.synchroniser_email_auth() from public, anon, authenticated;
revoke all on function public.protege_email_user() from public, anon, authenticated;

-- Les policies d'invitation ne lisent plus la copie mutable public.users.email.
drop policy if exists "Un utilisateur s'inscrit lui-même à un tournoi" on public.tournament_participants;
drop policy if exists "L'organisateur et l'invité voient l'invitation" on public.tournament_invites;
drop policy if exists "L'organisateur ou l'invité met à jour le statut de l'invitation" on public.tournament_invites;
create policy "L'organisateur et l'invité voient l'invitation"
  on public.tournament_invites for select
  using (
    auth.uid() = invited_by_id
    or auth.uid() = invited_user_id
    or exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
    or (channel = 'email' and invited_user_id is null and invited_email = public.email_auth_courant())
  );
create policy "L'organisateur ou l'invité met à jour le statut de l'invitation"
  on public.tournament_invites for update
  using (
    auth.uid() = invited_user_id
    or exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
    or (channel = 'email' and invited_user_id is null and invited_email = public.email_auth_courant())
  )
  with check (
    auth.uid() = invited_user_id
    or exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
    or (channel = 'email' and invited_user_id is null and invited_email = public.email_auth_courant())
  );

-- Tombstone publique d'un compte supprimé : l'historique des adversaires reste
-- lisible sous « Joueur supprimé », sans conserver ni exposer ses anciennes PII.
create or replace function public.get_public_profiles(p_user_ids uuid[])
returns table (
  id uuid, pseudo text, prenom text, nom text, club text, classement_federal text,
  avatar_url text, sexe text, preference_mixite text, email text, telephone text,
  whatsapp text, facebook text, contact_prefere text, is_deleted boolean,
  commune text, ancre_geo text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    u.id,
    case when u.is_deleted then 'deleted' else u.pseudo end,
    case when u.is_deleted then null else u.prenom end,
    case when u.is_deleted then null else u.nom end,
    case when u.is_deleted then null else u.club end,
    case when u.is_deleted then null else u.classement_federal end,
    case when u.is_deleted then null else u.avatar_url end,
    case when u.is_deleted then null else u.sexe end,
    case when u.is_deleted then 'peu_importe' else u.preference_mixite end,
    case when auth.uid() is not null and not u.is_deleted then u.email else null end,
    case when auth.uid() is not null and not u.is_deleted then u.telephone else null end,
    case when auth.uid() is not null and not u.is_deleted then u.whatsapp else null end,
    case when auth.uid() is not null and not u.is_deleted then u.facebook else null end,
    case when auth.uid() is not null and not u.is_deleted then u.contact_prefere else null end,
    u.is_deleted,
    case when u.is_deleted then null else u.commune end,
    case when u.is_deleted then null else u.ancre_geo end
  from public.users u
  where u.id = any(p_user_ids[1:200])
    and public.email_confirme(u.id);
$$;
revoke all on function public.get_public_profiles(uuid[]) from public;
grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated, service_role;

-- ============================================================
-- 3. Helpers métier réservés aux RPC (jamais exécutables par un navigateur)
-- ============================================================
create or replace function public.profil_complet_pour_competition(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users u
    where u.id = p_user_id
      and u.is_deleted = false and u.is_blocked = false
      and public.email_confirme(u.id)
      and nullif(btrim(u.prenom), '') is not null
      and nullif(btrim(u.nom), '') is not null
      and u.sexe in ('F', 'M')
      and u.ancre_geo in ('club', 'domicile')
  );
$$;

create or replace function public.joueurs_compatibles_mixite(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users a
    join public.users b on b.id = p_b
    where a.id = p_a
      and (
        coalesce(a.preference_mixite, 'peu_importe') = 'peu_importe'
        and coalesce(b.preference_mixite, 'peu_importe') = 'peu_importe'
        or a.sexe is not null and a.sexe = b.sexe
      )
  );
$$;

create or replace function public.joueur_compatible_tournoi(p_user_id uuid, p_mixite text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users u
    where u.id = p_user_id
      and (
        (p_mixite = 'mixte' and coalesce(u.preference_mixite, 'peu_importe') = 'peu_importe')
        or (p_mixite = 'masculin' and u.sexe = 'M')
        or (p_mixite = 'feminin' and u.sexe = 'F')
      )
  );
$$;

create or replace function public.nb_engagements_actifs(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(*)::integer from public.matches m
      where m.tournament_id is null
        and m.statut in ('en_attente', 'contre_proposition', 'litige')
        and (m.joueur1_id = p_user_id or m.joueur2_id = p_user_id))
    + (select count(*)::integer from public.match_proposals mp
        where mp.auteur_id = p_user_id and mp.statut = 'en_attente');
$$;

create or replace function public.parametre_max_defis()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (valeur #>> '{}')::integer from public.admin_settings
    where cle = 'max_defis_simultanes_tennis'), 3);
$$;

revoke all on function public.profil_complet_pour_competition(uuid) from public, anon, authenticated;
revoke all on function public.joueurs_compatibles_mixite(uuid, uuid) from public, anon, authenticated;
revoke all on function public.joueur_compatible_tournoi(uuid, text) from public, anon, authenticated;
revoke all on function public.nb_engagements_actifs(uuid) from public, anon, authenticated;
revoke all on function public.parametre_max_defis() from public, anon, authenticated;

-- ============================================================
-- 4. Cycle de vie des matchs : écritures navigateurs via RPC
-- ============================================================
create or replace function public.proposer_score_match(
  p_match_id uuid,
  p_acteur_id uuid,
  p_score_propose text,
  p_abandon_par_id uuid,
  p_date_jouee date,
  p_message_score text,
  p_format_jeu text,
  p_remplacer_format boolean,
  p_contre_proposition boolean,
  p_score_attendu text,
  p_propose_par_attendu uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_uid uuid := auth.uid();
begin
  if v_uid is null or v_uid is distinct from p_acteur_id then raise exception 'Non autorisé'; end if;
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then raise exception 'Match introuvable'; end if;
  if v_uid not in (v_match.joueur1_id, v_match.joueur2_id) then raise exception 'Non autorisé'; end if;
  if v_match.statut in ('valide', 'valide_auto', 'annule', 'litige') then
    raise exception 'Ce match est déjà clôturé ou en litige';
  end if;

  if p_contre_proposition then
    if v_match.statut not in ('en_attente', 'contre_proposition')
       or v_match.score_propose is null or v_match.propose_par_id is null then
      raise exception 'Aucun score à contre-proposer';
    end if;
    if v_match.propose_par_id = v_uid then
      raise exception 'Vous ne pouvez pas contre-proposer votre propre score';
    end if;
  else
    if v_match.statut <> 'en_attente' or v_match.score_propose is not null then
      raise exception 'Un score a déjà été proposé pour ce match';
    end if;
  end if;

  if v_match.score_propose is distinct from p_score_attendu
     or v_match.propose_par_id is distinct from p_propose_par_attendu then
    raise exception 'SCORE_CONCURRENT_MODIFICATION';
  end if;
  if p_score_propose is null or btrim(p_score_propose) = '' or char_length(p_score_propose) > 500 then
    raise exception 'Score invalide';
  end if;
  if p_abandon_par_id is not null and p_abandon_par_id not in (v_match.joueur1_id, v_match.joueur2_id) then
    raise exception 'Le joueur qui abandonne doit participer au match';
  end if;
  if p_date_jouee is not null and p_date_jouee > current_date + 1 then
    raise exception 'La date du match ne peut pas être dans le futur';
  end if;
  if p_message_score is not null and char_length(p_message_score) > 300 then
    raise exception 'Message de score trop long';
  end if;
  if p_format_jeu is not null and p_format_jeu not in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break') then
    raise exception 'Format de jeu invalide';
  end if;

  update public.matches
    set score_propose = p_score_propose,
        propose_par_id = v_uid,
        abandon_par_id = p_abandon_par_id,
        statut = case when p_contre_proposition then 'contre_proposition' else 'en_attente' end,
        nb_rappels_envoyes = 0,
        date_jouee = p_date_jouee,
        message_score = p_message_score,
        format_jeu = case when p_remplacer_format then p_format_jeu else format_jeu end,
        updated_at = now()
    where id = p_match_id;
end;
$$;

create or replace function public.mettre_match_en_litige(p_match_id uuid, p_acteur_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_match public.matches; v_uid uuid := auth.uid();
begin
  if v_uid is null or v_uid is distinct from p_acteur_id then raise exception 'Non autorisé'; end if;
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then raise exception 'Match introuvable'; end if;
  if v_uid not in (v_match.joueur1_id, v_match.joueur2_id) then raise exception 'Non autorisé'; end if;
  if v_match.statut not in ('en_attente', 'contre_proposition')
     or v_match.score_propose is null or v_match.propose_par_id is null then
    raise exception 'Ce match ne peut plus être contesté';
  end if;
  if v_match.propose_par_id = v_uid then raise exception 'Vous ne pouvez pas contester votre propre score'; end if;

  update public.matches set statut = 'annule', updated_at = now()
    where id = p_match_id and statut = v_match.statut;
  if not found then raise exception 'Transition concurrente du match'; end if;
end;
$$;

create or replace function public.annuler_defi_accepte(p_match_id uuid, p_acteur_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_match public.matches; v_uid uuid := auth.uid();
begin
  if v_uid is null or v_uid is distinct from p_acteur_id then raise exception 'Non autorisé'; end if;
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then raise exception 'Match introuvable'; end if;
  if v_uid not in (v_match.joueur1_id, v_match.joueur2_id) then raise exception 'Non autorisé'; end if;
  if v_match.statut <> 'en_attente' or v_match.score_propose is not null
     or v_match.challenge_id is null or v_match.tournament_id is not null then
    raise exception 'Ce défi ne peut plus être annulé';
  end if;
  update public.matches set statut = 'annule', updated_at = now()
    where id = p_match_id and statut = 'en_attente' and score_propose is null;
  if not found then raise exception 'Transition concurrente du match'; end if;
end;
$$;

-- Clôture ELO atomique. EXÉCUTION SERVICE-ROLE UNIQUEMENT (privilèges posés
-- plus bas) : le calcul TypeScript reste pure/transparent, mais la base
-- revérifie acteur, score, délai, participants et anciennes valeurs sous verrous.
create or replace function public.close_match_with_elo(
  p_match_id uuid,
  p_vainqueur_id uuid,
  p_statut text,
  p_acteur_id uuid,
  p_resultats jsonb,
  p_score_attendu text default null,
  p_score_nouveau jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_profile public.sport_profiles;
  v_result jsonb;
  v_profile_id uuid;
  v_new_elo numeric;
  v_expected_elo numeric;
  v_expected_nb integer;
  v_delai integer;
  v_organisateur boolean := false;
  v_profiles_vus uuid[] := array[]::uuid[];
  v_rows integer;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if p_statut not in ('valide', 'valide_auto') then raise exception 'Statut de clôture invalide'; end if;
  if p_resultats is null or jsonb_typeof(p_resultats) <> 'array' or jsonb_array_length(p_resultats) <> 2 then
    raise exception 'Deux résultats ELO sont requis';
  end if;

  select * into v_match from public.matches where id = p_match_id for update;
  if not found then raise exception 'Match introuvable'; end if;
  if v_match.joueur1_id = v_match.joueur2_id then raise exception 'Joueurs du match invalides'; end if;
  if p_vainqueur_id not in (v_match.joueur1_id, v_match.joueur2_id) then
    raise exception 'Le vainqueur doit être un des deux joueurs du match';
  end if;
  if v_match.statut in ('valide', 'valide_auto', 'annule', 'litige') then
    raise exception 'Ce match est déjà clôturé ou en litige';
  end if;
  if v_match.statut not in ('en_attente', 'contre_proposition') then
    raise exception 'Ce match ne peut pas être validé dans son état actuel';
  end if;
  if v_match.score_propose is distinct from p_score_attendu then
    raise exception 'SCORE_CONCURRENT_MODIFICATION';
  end if;

  if v_match.tournament_id is not null then
    select exists (select 1 from public.tournaments t
      where t.id = v_match.tournament_id and t.organisateur_id = p_acteur_id)
      into v_organisateur;
  end if;

  if p_statut = 'valide_auto' then
    if p_acteur_id is not null or p_score_nouveau is not null then
      raise exception 'Validation automatique invalide';
    end if;
    if v_match.score_propose is null or v_match.propose_par_id is null then
      raise exception 'Aucun score à valider automatiquement';
    end if;
    select coalesce((valeur #>> '{}')::integer, 72) into v_delai
      from public.admin_settings where cle = 'delai_validation_score_heures';
    v_delai := coalesce(v_delai, 72);
    if v_match.updated_at + make_interval(hours => v_delai) > now() then
      raise exception 'Le délai de validation automatique n''est pas écoulé';
    end if;
  else
    if p_acteur_id is null then raise exception 'Acteur authentifié requis'; end if;
    if not v_organisateur then
      if p_acteur_id not in (v_match.joueur1_id, v_match.joueur2_id)
         or v_match.propose_par_id is null or p_acteur_id = v_match.propose_par_id then
        raise exception 'Seul l''adversaire du proposant ou l''organisateur peut valider';
      end if;
      if p_score_nouveau is not null then raise exception 'Seul l''organisateur peut fournir un nouveau score'; end if;
    end if;
    if v_match.score_propose is null and p_score_nouveau is null then
      raise exception 'Aucun score à valider';
    end if;
  end if;

  -- Saisie organisateur : le nouveau score et la clôture sont dans la même
  -- transaction, sans UPDATE préalable exposé au navigateur.
  if p_score_nouveau is not null then
    if not v_organisateur then raise exception 'Non autorisé'; end if;
    if nullif(p_score_nouveau->>'score_propose', '') is null
       or char_length(p_score_nouveau->>'score_propose') > 500 then
      raise exception 'Nouveau score invalide';
    end if;
    if (p_score_nouveau->>'propose_par_id')::uuid not in (v_match.joueur1_id, v_match.joueur2_id) then
      raise exception 'Le proposant doit participer au match';
    end if;
    if p_score_nouveau->>'abandon_par_id' is not null
       and (p_score_nouveau->>'abandon_par_id')::uuid not in (v_match.joueur1_id, v_match.joueur2_id) then
      raise exception 'Le joueur qui abandonne doit participer au match';
    end if;
    if p_score_nouveau->>'message_score' is not null
       and char_length(p_score_nouveau->>'message_score') > 300 then
      raise exception 'Message de score trop long';
    end if;
    if p_score_nouveau->>'format_jeu' is not null
       and p_score_nouveau->>'format_jeu' not in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break') then
      raise exception 'Format de jeu invalide';
    end if;

    update public.matches
      set score_propose = p_score_nouveau->>'score_propose',
          propose_par_id = (p_score_nouveau->>'propose_par_id')::uuid,
          abandon_par_id = (p_score_nouveau->>'abandon_par_id')::uuid,
          date_jouee = (p_score_nouveau->>'date_jouee')::date,
          message_score = p_score_nouveau->>'message_score',
          format_jeu = p_score_nouveau->>'format_jeu',
          nb_rappels_envoyes = 0,
          updated_at = now()
      where id = p_match_id;
  end if;

  perform set_config('app.autoriser_ecriture_elo', 'on', true);
  perform set_config('app.autoriser_transition_match', 'on', true);

  -- Verrous dans l'ordre des UUID : deux matchs avec un joueur commun ne
  -- peuvent pas interbloquer. Toute ancienne valeur différente provoque un
  -- retry TypeScript borné avec de nouvelles lectures.
  for v_result in
    select value from jsonb_array_elements(p_resultats) order by value->>'profile_id'
  loop
    v_profile_id := (v_result->>'profile_id')::uuid;
    if v_profile_id = any(v_profiles_vus) then raise exception 'Profil ELO dupliqué'; end if;
    v_profiles_vus := array_append(v_profiles_vus, v_profile_id);

    select * into v_profile from public.sport_profiles
      where id = v_profile_id and sport = 'tennis'
      for update;
    if not found or v_profile.user_id not in (v_match.joueur1_id, v_match.joueur2_id) then
      raise exception 'Profil sportif hors de ce match';
    end if;

    v_expected_elo := (v_result->>'elo_avant')::numeric;
    v_expected_nb := (v_result->>'nb_matchs_avant')::integer;
    v_new_elo := (v_result->>'new_elo')::numeric;
    if v_profile.elo_rating is distinct from v_expected_elo
       or v_profile.nb_matchs_joues is distinct from v_expected_nb then
      raise exception 'ELO_CONCURRENT_MODIFICATION';
    end if;
    if v_new_elo is null or v_new_elo < 100 or v_new_elo > 4000
       or abs(v_new_elo - v_profile.elo_rating) > 32 then
      raise exception 'Nouvel ELO hors bornes autorisées';
    end if;

    update public.sport_profiles
      set elo_rating = v_new_elo, nb_matchs_joues = v_profile.nb_matchs_joues + 1
      where id = v_profile_id
        and elo_rating = v_expected_elo
        and nb_matchs_joues = v_expected_nb;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'ELO_CONCURRENT_MODIFICATION'; end if;

    insert into public.elo_history (sport_profile_id, elo_rating, elo_avant, match_id)
      values (v_profile_id, v_new_elo, v_expected_elo, p_match_id);
  end loop;

  if cardinality(v_profiles_vus) <> 2 or not exists (
    select 1 from public.sport_profiles sp
    where sp.id = any(v_profiles_vus) and sp.user_id = v_match.joueur1_id
  ) or not exists (
    select 1 from public.sport_profiles sp
    where sp.id = any(v_profiles_vus) and sp.user_id = v_match.joueur2_id
  ) then
    raise exception 'Les deux joueurs doivent avoir leur profil ELO mis à jour';
  end if;

  update public.matches
    set statut = p_statut, vainqueur_id = p_vainqueur_id, updated_at = now()
    where id = p_match_id and statut = v_match.statut;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Transition concurrente du match'; end if;
end;
$$;

-- ============================================================
-- 5. Défis et déclarations : plafonds/paire sous verrous utilisateur
-- ============================================================
create or replace function public.creer_defi_inscrit(
  p_challenger_id uuid,
  p_opponent_id uuid,
  p_sport text,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_challenge public.challenges;
  v_max integer := public.parametre_max_defis();
begin
  if v_uid is null or v_uid is distinct from p_challenger_id then raise exception 'Non autorisé'; end if;
  if p_challenger_id = p_opponent_id then raise exception 'Vous ne pouvez pas vous défier vous-même'; end if;
  if p_sport <> 'tennis' then raise exception 'Sport invalide'; end if;
  if p_message is not null and char_length(p_message) > 500 then raise exception 'Message trop long'; end if;

  perform 1 from public.users
    where id in (p_challenger_id, p_opponent_id)
    order by id for update;
  if not public.profil_complet_pour_competition(p_challenger_id)
     or not public.profil_complet_pour_competition(p_opponent_id) then
    raise exception 'Le profil des deux joueurs doit être complet et confirmé';
  end if;
  if not public.joueurs_compatibles_mixite(p_challenger_id, p_opponent_id) then
    raise exception 'Ces deux joueurs ne sont pas compatibles pour une rencontre mixte';
  end if;
  if (select count(*) from public.challenges c
      where c.challenger_id = p_challenger_id and c.statut = 'pending') >= v_max then
    raise exception 'Vous avez déjà % défis en attente', v_max;
  end if;
  if exists (select 1 from public.challenges c
    where c.statut = 'pending' and (
      (c.challenger_id = p_challenger_id and c.opponent_id = p_opponent_id)
      or (c.challenger_id = p_opponent_id and c.opponent_id = p_challenger_id))) then
    raise exception 'Vous avez déjà un défi en attente avec ce joueur';
  end if;
  if exists (select 1 from public.matches m
    where m.tournament_id is null and m.statut in ('en_attente', 'contre_proposition', 'litige')
      and ((m.joueur1_id = p_challenger_id and m.joueur2_id = p_opponent_id)
        or (m.joueur1_id = p_opponent_id and m.joueur2_id = p_challenger_id))) then
    raise exception 'Vous avez déjà un match en cours avec ce joueur';
  end if;

  insert into public.challenges (challenger_id, opponent_id, sport, statut, message)
    values (p_challenger_id, p_opponent_id, p_sport, 'pending', p_message)
    returning * into v_challenge;
  return to_jsonb(v_challenge);
end;
$$;

create or replace function public.creer_defi_invitation(
  p_challenger_id uuid,
  p_invited_email text,
  p_sport text,
  p_message text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_challenge public.challenges;
  v_max integer := public.parametre_max_defis();
begin
  if v_uid is null or v_uid is distinct from p_challenger_id then raise exception 'Non autorisé'; end if;
  if p_sport <> 'tennis' then raise exception 'Sport invalide'; end if;
  if p_message is not null and char_length(p_message) > 500 then raise exception 'Message trop long'; end if;
  if p_invited_email is not null and (
    p_invited_email <> lower(p_invited_email) or char_length(p_invited_email) > 320
    or position('@' in p_invited_email) < 2
  ) then raise exception 'Email d''invitation invalide'; end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '90 days' then
    raise exception 'Expiration d''invitation invalide';
  end if;

  perform 1 from public.users where id = p_challenger_id for update;
  if not public.profil_complet_pour_competition(p_challenger_id) then
    raise exception 'Complétez votre profil avant de lancer un défi';
  end if;
  if (select count(*) from public.challenges c
      where c.challenger_id = p_challenger_id and c.statut = 'pending') >= v_max then
    raise exception 'Vous avez déjà % défis en attente', v_max;
  end if;
  if p_invited_email is not null and exists (
    select 1 from public.challenges c
    where c.challenger_id = p_challenger_id and c.statut = 'pending'
      and c.invited_email = p_invited_email
  ) then
    raise exception 'Vous avez déjà un défi en attente vers cette adresse email';
  end if;

  insert into public.challenges (
    challenger_id, opponent_id, invited_email, sport, statut, message, expires_at
  ) values (
    p_challenger_id, null, p_invited_email, p_sport, 'pending', p_message, p_expires_at
  ) returning * into v_challenge;
  return to_jsonb(v_challenge);
end;
$$;

create or replace function public.accepter_defi(p_challenge_id uuid, p_opponent_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_challenge public.challenges;
  v_match public.matches;
  v_max integer := public.parametre_max_defis();
  v_rows integer;
begin
  if v_uid is null or v_uid is distinct from p_opponent_id then raise exception 'Non autorisé'; end if;
  select * into v_challenge from public.challenges where id = p_challenge_id for update;
  if not found or v_challenge.statut <> 'pending' or v_challenge.opponent_id is distinct from p_opponent_id then
    raise exception 'Défi introuvable ou déjà traité';
  end if;
  if v_challenge.expires_at < now() then raise exception 'Ce défi a expiré'; end if;

  perform 1 from public.users
    where id in (v_challenge.challenger_id, p_opponent_id)
    order by id for update;
  if not public.profil_complet_pour_competition(v_challenge.challenger_id)
     or not public.profil_complet_pour_competition(p_opponent_id) then
    raise exception 'Le profil des deux joueurs doit être complet et confirmé';
  end if;
  if not public.joueurs_compatibles_mixite(v_challenge.challenger_id, p_opponent_id) then
    raise exception 'Ces deux joueurs ne sont pas compatibles pour une rencontre mixte';
  end if;
  if public.nb_engagements_actifs(v_challenge.challenger_id) >= v_max
     or public.nb_engagements_actifs(p_opponent_id) >= v_max then
    raise exception 'Un des deux joueurs a déjà % matchs en attente de résultat', v_max;
  end if;
  if exists (select 1 from public.matches m
    where m.tournament_id is null and m.statut in ('en_attente', 'contre_proposition', 'litige')
      and ((m.joueur1_id = v_challenge.challenger_id and m.joueur2_id = p_opponent_id)
        or (m.joueur1_id = p_opponent_id and m.joueur2_id = v_challenge.challenger_id))) then
    raise exception 'Vous avez déjà un match en cours avec ce joueur';
  end if;

  perform set_config('app.autoriser_creation_match', 'on', true);
  insert into public.matches (challenge_id, joueur1_id, joueur2_id, statut)
    values (p_challenge_id, v_challenge.challenger_id, p_opponent_id, 'en_attente')
    returning * into v_match;

  perform set_config('app.autoriser_acceptation_defi', 'on', true);
  update public.challenges
    set statut = 'accepted', match_id = v_match.id
    where id = p_challenge_id and statut = 'pending' and opponent_id = p_opponent_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Défi déjà traité concurremment'; end if;

  return jsonb_build_object(
    'match', to_jsonb(v_match),
    'challenger_id', v_challenge.challenger_id,
    'opponent_id', p_opponent_id
  );
end;
$$;

create or replace function public.declarer_match_non_planifie(p_auteur_id uuid, p_adversaire_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_max integer := public.parametre_max_defis();
begin
  if v_uid is null or v_uid is distinct from p_auteur_id then raise exception 'Non autorisé'; end if;
  if p_auteur_id = p_adversaire_id then raise exception 'Vous ne pouvez pas déclarer un match contre vous-même'; end if;

  perform 1 from public.users
    where id in (p_auteur_id, p_adversaire_id)
    order by id for update;
  if not public.profil_complet_pour_competition(p_auteur_id)
     or not public.profil_complet_pour_competition(p_adversaire_id) then
    raise exception 'Le profil des deux joueurs doit être complet et confirmé';
  end if;
  if not public.joueurs_compatibles_mixite(p_auteur_id, p_adversaire_id) then
    raise exception 'Ces deux joueurs ne sont pas compatibles pour une rencontre mixte';
  end if;
  if public.nb_engagements_actifs(p_auteur_id) >= v_max
     or public.nb_engagements_actifs(p_adversaire_id) >= v_max then
    raise exception 'Un des deux joueurs a déjà % matchs en attente de résultat', v_max;
  end if;
  if exists (select 1 from public.challenges c
    where c.statut = 'pending' and (
      (c.challenger_id = p_auteur_id and c.opponent_id = p_adversaire_id)
      or (c.challenger_id = p_adversaire_id and c.opponent_id = p_auteur_id))) then
    raise exception 'Vous avez déjà un défi en attente avec ce joueur';
  end if;
  if exists (select 1 from public.matches m
    where m.tournament_id is null and m.statut in ('en_attente', 'contre_proposition', 'litige')
      and ((m.joueur1_id = p_auteur_id and m.joueur2_id = p_adversaire_id)
        or (m.joueur1_id = p_adversaire_id and m.joueur2_id = p_auteur_id))) then
    raise exception 'Vous avez déjà un match en cours avec ce joueur';
  end if;

  perform set_config('app.autoriser_creation_match', 'on', true);
  insert into public.matches (joueur1_id, joueur2_id, statut)
    values (p_auteur_id, p_adversaire_id, 'en_attente')
    returning * into v_match;
  return to_jsonb(v_match);
end;
$$;

-- ============================================================
-- 6. Tournois : capacité, deadline, identité et quotas transactionnels
-- ============================================================
create table public.compteurs_quota (
  cle text not null,
  heure timestamptz not null,
  compteur integer not null default 0,
  primary key (cle, heure)
);
alter table public.compteurs_quota enable row level security;
revoke all on public.compteurs_quota from public, anon, authenticated;
grant all on public.compteurs_quota to service_role;

create or replace function public.consommer_quota_horaire(p_cle text, p_limite integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_compteur integer;
begin
  if p_cle is null or char_length(p_cle) > 200 or p_limite is null or p_limite < 1 then
    raise exception 'Quota invalide';
  end if;
  insert into public.compteurs_quota (cle, heure, compteur)
    values (p_cle, date_trunc('hour', now()), 1)
  on conflict (cle, heure) do update set compteur = compteurs_quota.compteur + 1
  returning compteur into v_compteur;
  if v_compteur > p_limite then
    raise exception 'Quota horaire dépassé : réessayez plus tard';
  end if;
end;
$$;
revoke all on function public.consommer_quota_horaire(text, integer) from public, anon, authenticated;
grant execute on function public.consommer_quota_horaire(text, integer) to service_role;

create or replace function public.inscrire_tournoi(
  p_tournament_id uuid,
  p_user_id uuid,
  p_token text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tournament public.tournaments;
  v_participant public.tournament_participants;
  v_invite public.tournament_invites;
  v_invite_trouvee boolean := false;
  v_participant_actif boolean := false;
  v_nb_final integer;
  v_organisateur boolean;
  v_rows integer;
begin
  if v_uid is null or v_uid is distinct from p_user_id then raise exception 'Non autorisé'; end if;
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournoi introuvable'; end if;
  perform 1 from public.users where id = v_uid for update;
  if not public.profil_complet_pour_competition(v_uid) then
    raise exception 'Complétez votre profil et confirmez votre email avant de vous inscrire';
  end if;
  if not public.joueur_compatible_tournoi(v_uid, v_tournament.mixite) then
    raise exception 'Ce tournoi n''est pas compatible avec votre préférence de mixité';
  end if;

  select * into v_participant from public.tournament_participants
    where tournament_id = p_tournament_id and user_id = v_uid for update;
  v_participant_actif := found and v_participant.statut <> 'retire';

  select * into v_invite from public.tournament_invites i
    where i.tournament_id = p_tournament_id and i.statut = 'en_attente'
      and (
        i.invited_user_id = v_uid
        or (i.channel = 'email' and i.invited_user_id is null
            and lower(i.invited_email) = lower(public.email_auth_courant()))
      )
    limit 1 for update;
  v_invite_trouvee := found;

  if v_participant_actif and v_participant.statut = 'inscrit' then
    -- Confirmation rejouée : aucune place supplémentaire. On termine seulement
    -- le rattachement d'une invitation encore pending, sans rouvrir le tournoi.
    if v_invite_trouvee then
      update public.tournament_invites
        set statut = 'acceptee', responded_at = now(), invited_user_id = v_uid
        where id = v_invite.id and statut = 'en_attente';
    end if;
    return;
  end if;

  -- Un tirage publié verrouille les inscriptions, même si un organisateur a
  -- tenté de rouvrir manuellement le drapeau inscriptions_ouvertes.
  if exists (select 1 from public.matches m where m.tournament_id = p_tournament_id) then
    raise exception 'Le tirage est déjà généré : les inscriptions sont verrouillées';
  end if;

  v_organisateur := v_tournament.organisateur_id = v_uid;
  if not v_organisateur and not v_invite_trouvee and not v_participant_actif then
    if v_tournament.type <> 'ouvert'
       and (p_token is null or v_tournament.lien_invitation is distinct from p_token) then
      raise exception 'Ce tournoi privé nécessite une invitation valide';
    end if;
  end if;
  if p_token is not null and v_tournament.lien_invitation is distinct from p_token
     and not v_organisateur and not v_invite_trouvee and v_tournament.type <> 'ouvert' then
    raise exception 'Lien d''invitation invalide';
  end if;
  if not v_organisateur then
    if not v_tournament.inscriptions_ouvertes
       or (v_tournament.date_limite_inscription is not null
           and v_tournament.date_limite_inscription < current_date) then
      raise exception 'Les inscriptions sont fermées';
    end if;
  end if;

  -- Nombre de places après cette inscription. Une invitation email pending
  -- réserve déjà une place ; elle est exclue du comptage puis remplacée par
  -- la ligne participant, sans double consommation.
  select
    (select count(*) from public.tournament_participants tp
      where tp.tournament_id = p_tournament_id and tp.statut <> 'retire')
    + (select count(*) from public.tournament_invites i
        where i.tournament_id = p_tournament_id and i.channel = 'email'
          and i.statut = 'en_attente' and i.invited_user_id is null
          and (not v_invite_trouvee or i.id <> v_invite.id))
    + case when v_participant_actif then 0 else 1 end
    into v_nb_final;
  if v_tournament.max_participants is not null and v_nb_final > v_tournament.max_participants then
    raise exception 'Tournoi complet';
  end if;

  insert into public.tournament_participants (tournament_id, user_id, statut)
    values (p_tournament_id, v_uid, 'inscrit')
  on conflict (tournament_id, user_id) do update set statut = 'inscrit';

  if v_invite_trouvee then
    update public.tournament_invites
      set statut = 'acceptee', responded_at = now(), invited_user_id = v_uid
      where id = v_invite.id and statut = 'en_attente';
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Invitation déjà traitée concurremment'; end if;
  end if;
end;
$$;

create or replace function public.repondre_invitation_tournoi(
  p_tournament_id uuid,
  p_user_id uuid,
  p_accepte boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.tournament_invites;
  v_rows integer;
begin
  if v_uid is null or v_uid is distinct from p_user_id then raise exception 'Non autorisé'; end if;
  if p_accepte then
    perform public.inscrire_tournoi(p_tournament_id, v_uid, null);
    return;
  end if;

  perform 1 from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournoi introuvable'; end if;
  select * into v_invite from public.tournament_invites i
    where i.tournament_id = p_tournament_id and i.statut = 'en_attente'
      and (
        i.invited_user_id = v_uid
        or (i.channel = 'email' and i.invited_user_id is null
            and lower(i.invited_email) = lower(public.email_auth_courant()))
      )
    limit 1 for update;
  if not found then raise exception 'Invitation introuvable ou déjà traitée'; end if;

  -- Un refus suit exactement le retrait volontaire : jamais après un match
  -- validé, et les matchs non terminaux sont annulés dans la même transaction.
  if exists (select 1 from public.matches m
    where m.tournament_id = p_tournament_id
      and (m.joueur1_id = v_uid or m.joueur2_id = v_uid)
      and m.statut in ('valide', 'valide_auto')) then
    raise exception 'Vous avez déjà joué un match validé dans ce tournoi';
  end if;
  update public.matches set statut = 'annule', updated_at = now()
    where tournament_id = p_tournament_id
      and (joueur1_id = v_uid or joueur2_id = v_uid)
      and statut not in ('valide', 'valide_auto', 'annule');
  update public.tournament_participants set statut = 'retire'
    where tournament_id = p_tournament_id and user_id = v_uid;
  update public.tournament_invites
    set statut = 'refusee', responded_at = now(), invited_user_id = v_uid
    where id = v_invite.id and statut = 'en_attente';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Invitation déjà traitée concurremment'; end if;
end;
$$;

create or replace function public.se_desinscrire_tournoi(p_tournament_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or v_uid is distinct from p_user_id then raise exception 'Non autorisé'; end if;
  perform 1 from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournoi introuvable'; end if;
  if exists (select 1 from public.matches m
    where m.tournament_id = p_tournament_id
      and (m.joueur1_id = v_uid or m.joueur2_id = v_uid)
      and m.statut in ('valide', 'valide_auto')) then
    raise exception 'Vous avez déjà joué un match validé dans ce tournoi';
  end if;

  update public.matches set statut = 'annule', updated_at = now()
    where tournament_id = p_tournament_id
      and (joueur1_id = v_uid or joueur2_id = v_uid)
      and statut not in ('valide', 'valide_auto', 'annule');
  update public.tournament_participants set statut = 'retire'
    where tournament_id = p_tournament_id and user_id = v_uid;
  if not found then raise exception 'Inscription introuvable'; end if;
  update public.tournament_invites set statut = 'refusee', responded_at = now()
    where tournament_id = p_tournament_id and invited_user_id = v_uid and statut = 'en_attente';
end;
$$;

create or replace function public.inviter_email_tournoi(
  p_tournament_id uuid,
  p_invited_by_id uuid,
  p_invited_email text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tournament public.tournaments;
  v_nb_final integer;
begin
  if v_uid is null or v_uid is distinct from p_invited_by_id then raise exception 'Non autorisé'; end if;
  if p_invited_email is null or p_invited_email <> lower(p_invited_email)
     or char_length(p_invited_email) > 320 or position('@' in p_invited_email) < 2 then
    raise exception 'Email d''invitation invalide';
  end if;
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournoi introuvable'; end if;
  if v_tournament.organisateur_id <> v_uid then raise exception 'Non autorisé'; end if;
  if not v_tournament.inscriptions_ouvertes
     or (v_tournament.date_limite_inscription is not null
         and v_tournament.date_limite_inscription < current_date) then
    raise exception 'Les inscriptions sont fermées';
  end if;

  perform public.consommer_quota_horaire('invitation-tournoi:' || v_uid::text, 60);
  select
    (select count(*) from public.tournament_participants tp
      where tp.tournament_id = p_tournament_id and tp.statut <> 'retire')
    + (select count(*) from public.tournament_invites i
        where i.tournament_id = p_tournament_id and i.channel = 'email'
          and i.statut = 'en_attente' and i.invited_user_id is null)
    + 1 into v_nb_final;
  if v_tournament.max_participants is not null and v_nb_final > v_tournament.max_participants then
    raise exception 'Tournoi complet';
  end if;

  insert into public.tournament_invites (
    tournament_id, invited_by_id, channel, invited_email, statut
  ) values (p_tournament_id, v_uid, 'email', p_invited_email, 'en_attente');
end;
$$;

-- Invitation d'un joueur déjà inscrit : même verrou, même quota et même
-- comptage de capacité que le canal email.
create or replace function public.invite_existing_player(p_tournament_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
  v_nb_final integer;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournoi introuvable'; end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;
  if not v_tournament.inscriptions_ouvertes
     or (v_tournament.date_limite_inscription is not null
         and v_tournament.date_limite_inscription < current_date) then
    raise exception 'Les inscriptions sont fermées';
  end if;
  perform 1 from public.users where id = p_user_id for update;
  if not public.profil_complet_pour_competition(p_user_id) then
    raise exception 'Le profil du joueur invité est incomplet ou son compte est indisponible';
  end if;
  if not public.joueur_compatible_tournoi(p_user_id, v_tournament.mixite) then
    raise exception 'Ce joueur n''est pas compatible avec la mixité du tournoi';
  end if;
  if exists (select 1 from public.tournament_participants tp
    where tp.tournament_id = p_tournament_id and tp.user_id = p_user_id and tp.statut <> 'retire') then
    raise exception 'Ce joueur est déjà inscrit ou invité';
  end if;

  if not public.est_appel_service_role() then
    perform public.consommer_quota_horaire('invitation-tournoi:' || auth.uid()::text, 60);
  end if;
  select
    (select count(*) from public.tournament_participants tp
      where tp.tournament_id = p_tournament_id and tp.statut <> 'retire')
    + (select count(*) from public.tournament_invites i
        where i.tournament_id = p_tournament_id and i.channel = 'email'
          and i.statut = 'en_attente' and i.invited_user_id is null)
    + 1 into v_nb_final;
  if v_tournament.max_participants is not null and v_nb_final > v_tournament.max_participants then
    raise exception 'Tournoi complet';
  end if;

  perform set_config('app.autoriser_invitation_tournoi', 'on', true);
  insert into public.tournament_invites (tournament_id, invited_by_id, channel, invited_user_id, statut)
    values (p_tournament_id, coalesce(auth.uid(), v_tournament.organisateur_id), 'joueur', p_user_id, 'en_attente')
  on conflict (tournament_id, invited_user_id) where channel = 'joueur' and invited_user_id is not null
    do update set statut = 'en_attente', responded_at = null;
  insert into public.tournament_participants (tournament_id, user_id, statut)
    values (p_tournament_id, p_user_id, 'invite')
  on conflict (tournament_id, user_id) do update set statut = 'invite';
end;
$$;

create or replace function public.join_via_lien(p_tournament_id uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  perform public.inscrire_tournoi(p_tournament_id, auth.uid(), p_token);
end;
$$;

-- ============================================================
-- 7. Push : allowlist, propriété de l'endpoint et plafond par joueur
-- ============================================================
create or replace function public.enregistrer_abonnement_push(
  p_endpoint text,
  p_p256dh text,
  p_auth text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_rows integer;
begin
  if v_uid is null then raise exception 'Non authentifié'; end if;
  if p_endpoint is null or char_length(p_endpoint) > 2000 or p_endpoint like '%#%' then
    raise exception 'Endpoint push invalide';
  end if;
  if not (
    p_endpoint ~ '^https://fcm\.googleapis\.com/fcm/send/[^#]+$'
    or p_endpoint ~ '^https://android\.googleapis\.com/gcm/send/[^#]+$'
    or p_endpoint ~ '^https://updates\.push\.services\.mozilla\.com/wpush/[^#]+$'
    or p_endpoint ~ '^https://web\.push\.apple\.com/[^#]+$'
    or p_endpoint ~ '^https://[A-Za-z0-9.-]+\.notify\.windows\.com/[^#]+$'
  ) then
    raise exception 'Fournisseur push non autorisé';
  end if;
  if p_p256dh is null or char_length(p_p256dh) not between 16 and 200
     or p_p256dh !~ '^[A-Za-z0-9_=-]+$'
     or p_auth is null or char_length(p_auth) not between 8 and 200
     or p_auth !~ '^[A-Za-z0-9_=-]+$' then
    raise exception 'Clés push invalides';
  end if;

  perform 1 from public.users where id = v_uid for update;
  if not exists (select 1 from public.push_subscriptions ps
      where ps.endpoint = p_endpoint and ps.user_id = v_uid)
     and (select count(*) from public.push_subscriptions ps where ps.user_id = v_uid) >= 10 then
    raise exception 'Maximum de 10 appareils atteint';
  end if;

  -- En cas de conflit, seules les clés du propriétaire initial peuvent être
  -- mises à jour. user_id n'est jamais réassigné : pas de vol d'endpoint.
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (v_uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth
    where push_subscriptions.user_id = v_uid;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Cet endpoint appartient à un autre compte'; end if;
end;
$$;

create or replace function public.retirer_abonnement_push(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Non authentifié'; end if;
  delete from public.push_subscriptions ps
    where ps.user_id = auth.uid() and ps.endpoint = p_endpoint;
end;
$$;

-- ============================================================
-- 8. Triggers de défense en profondeur
-- ============================================================
create or replace function public.protege_transitions_match()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_transition_match', true), '') = 'on' then
    return new;
  end if;
  if old.statut in ('valide', 'valide_auto', 'annule', 'litige') then
    raise exception 'Un match terminal ou en litige est immuable';
  end if;
  if new.statut in ('valide', 'valide_auto') then
    raise exception 'La validation passe par close_match_with_elo';
  end if;
  if new.vainqueur_id is distinct from old.vainqueur_id then
    raise exception 'vainqueur_id est réservé au circuit de validation';
  end if;
  if new.joueur1_id is distinct from old.joueur1_id
     or new.joueur2_id is distinct from old.joueur2_id
     or new.tournament_id is distinct from old.tournament_id
     or new.challenge_id is distinct from old.challenge_id
     or new.pool_id is distinct from old.pool_id
     or new.round is distinct from old.round
     or new.bracket_position is distinct from old.bracket_position then
    raise exception 'Les participants et le rattachement du match sont immuables';
  end if;
  return new;
end;
$$;

create or replace function public.protege_insert_match()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_creation_match', true), '') = 'on'
     or coalesce(current_setting('app.autoriser_seeding', true), '') = 'on' then
    return new;
  end if;
  -- Seule une déclaration nue hors tournoi reste compatible avec l'ancien
  -- chemin direct. Tout score initial, statut terminal ou rattachement de
  -- tournoi/tableau passe obligatoirement par une RPC contrôlée.
  if new.statut <> 'en_attente' or new.score_propose is not null
     or new.propose_par_id is not null or new.vainqueur_id is not null
     or new.abandon_par_id is not null or new.tournament_id is not null
     or new.challenge_id is not null or new.pool_id is not null
     or new.round is not null or new.bracket_position is not null then
    raise exception 'Création de match réservée aux RPC contrôlées';
  end if;
  if new.joueur1_id = new.joueur2_id or auth.uid() not in (new.joueur1_id, new.joueur2_id) then
    raise exception 'Participants du match invalides';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_insert_match on public.matches;
create trigger trg_protege_insert_match
  before insert on public.matches
  for each row execute function public.protege_insert_match();

create or replace function public.protege_transition_challenge()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_acceptation_defi', true), '') = 'on'
     or coalesce(current_setting('app.autoriser_claim_invitation', true), '') = 'on' then
    return new;
  end if;
  if old.statut <> 'pending' and new.statut is distinct from old.statut then
    raise exception 'Un défi traité ne peut pas être rouvert';
  end if;
  if new.statut = 'accepted' or new.match_id is distinct from old.match_id then
    raise exception 'Acceptation et match_id sont réservés à accepter_defi';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_transition_challenge on public.challenges;
create trigger trg_protege_transition_challenge
  before update on public.challenges
  for each row execute function public.protege_transition_challenge();

create or replace function public.protege_insert_participant()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_invitation_tournoi', true), '') = 'on' then
    return new;
  end if;
  if auth.uid() is distinct from new.user_id then raise exception 'Inscription pour autrui interdite'; end if;
  if new.statut not in ('invite', 'inscrit') or new.pool_id is not null
     or new.bracket_position is not null or new.tete_de_serie or new.classement_poule is not null then
    raise exception 'Tirage et classement sont réservés aux RPC';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_insert_participant on public.tournament_participants;
create trigger trg_protege_insert_participant
  before insert on public.tournament_participants
  for each row execute function public.protege_insert_participant();

create or replace function public.protege_insert_invite_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then return new; end if;
  if auth.uid() is distinct from new.invited_by_id or new.statut <> 'en_attente'
     or new.responded_at is not null then
    raise exception 'Invitation de tournoi invalide';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_insert_invite_tournoi on public.tournament_invites;
create trigger trg_protege_insert_invite_tournoi
  before insert on public.tournament_invites
  for each row execute function public.protege_insert_invite_tournoi();

create or replace function public.protege_transition_invite_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_claim_invitation', true), '') = 'on'
     or coalesce(current_setting('app.autoriser_invitation_tournoi', true), '') = 'on' then
    return new;
  end if;
  if new.tournament_id is distinct from old.tournament_id
     or new.invited_by_id is distinct from old.invited_by_id
     or new.channel is distinct from old.channel
     or new.invited_email is distinct from old.invited_email
     or new.created_at is distinct from old.created_at then
    raise exception 'Les paramètres de l''invitation sont immuables';
  end if;
  if old.statut <> 'en_attente' and new.statut is distinct from old.statut then
    raise exception 'Une invitation traitée ne peut pas être rouverte';
  end if;
  if new.invited_user_id is distinct from old.invited_user_id
     and new.invited_user_id is distinct from auth.uid() then
    raise exception 'invited_user_id ne peut désigner que l''appelant';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_transition_invite_tournoi on public.tournament_invites;
create trigger trg_protege_transition_invite_tournoi
  before update on public.tournament_invites
  for each row execute function public.protege_transition_invite_tournoi();

create or replace function public.protege_configuration_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
declare v_nb integer;
begin
  if public.est_appel_service_role() then return new; end if;
  if new.organisateur_id is distinct from old.organisateur_id
     or new.mixite is distinct from old.mixite
     or new.format_jeu is distinct from old.format_jeu then
    raise exception 'Organisateur, mixité et format de jeu sont immuables';
  end if;
  if new.max_participants is distinct from old.max_participants and new.max_participants is not null then
    select
      (select count(*) from public.tournament_participants tp
        where tp.tournament_id = old.id and tp.statut <> 'retire')
      + (select count(*) from public.tournament_invites i
          where i.tournament_id = old.id and i.channel = 'email'
            and i.statut = 'en_attente' and i.invited_user_id is null)
      into v_nb;
    if v_nb > new.max_participants then
      raise exception 'Capacité inférieure aux % participants/invitations déjà réservées', v_nb;
    end if;
  end if;
  if new.inscriptions_ouvertes and not old.inscriptions_ouvertes
     and exists (select 1 from public.matches m where m.tournament_id = old.id) then
    raise exception 'Un tournoi dont le tirage est publié ne peut pas rouvrir ses inscriptions';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_configuration_tournoi on public.tournaments;
create trigger trg_protege_configuration_tournoi
  before update on public.tournaments
  for each row execute function public.protege_configuration_tournoi();

create or replace function public.protege_insert_sport_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then return new; end if;
  if new.nb_matchs_joues <> 0 or new.elo_k_factor <> 32 then
    raise exception 'Un nouveau profil sportif commence à zéro match et K=32';
  end if;
  if new.elo_rating <> 1100 and not exists (
    select 1 from public.federal_ranking_elo_mapping f where f.elo_initial = new.elo_rating
  ) then
    raise exception 'ELO initial hors barème fédéral';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_insert_sport_profile on public.sport_profiles;
create trigger trg_protege_insert_sport_profile
  before insert on public.sport_profiles
  for each row execute function public.protege_insert_sport_profile();

create or replace function public.protege_colonnes_competitives_sport_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_ecriture_elo', true), '') = 'on' then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.sport is distinct from old.sport then
    raise exception 'L''identité et le sport d''un profil sont immuables';
  end if;
  if new.nb_matchs_joues is distinct from old.nb_matchs_joues then
    raise exception 'nb_matchs_joues ne peut être modifié que via close_match_with_elo';
  end if;
  if new.elo_k_factor is distinct from old.elo_k_factor then
    raise exception 'elo_k_factor ne peut être modifié que via close_match_with_elo';
  end if;
  if new.elo_rating is distinct from old.elo_rating then
    if old.nb_matchs_joues <> 0 or new.nb_matchs_joues <> 0 then
      raise exception 'elo_rating figé après le premier match';
    end if;
    if new.elo_rating <> 1100 and not exists (
      select 1 from public.federal_ranking_elo_mapping f where f.elo_initial = new.elo_rating
    ) then
      raise exception 'elo_rating de départ hors barème fédéral';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.protege_insert_invitation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.est_appel_service_role() then return new; end if;
  if auth.uid() is distinct from new.created_by_id or new.statut <> 'en_attente'
     or new.claimed_by_id is not null or new.claimed_at is not null
     or new.expires_at <= now() or new.expires_at > now() + interval '90 days' then
    raise exception 'Invitation invalide';
  end if;

  -- Le jeton ne doit jamais pouvoir être rattaché à une ressource choisie
  -- arbitrairement : le binding est revérifié à l'insertion puis au claim.
  if new.kind = 'challenge' and not exists (
    select 1 from public.challenges c
    where c.id = new.resource_id and c.challenger_id = new.created_by_id
      and c.statut = 'pending'
      and c.invited_email is not distinct from new.invited_email
      and c.expires_at = new.expires_at
  ) then
    raise exception 'Invitation non liée à ce défi';
  elsif new.kind = 'match' and not exists (
    select 1 from public.match_proposals mp
    where mp.id = new.resource_id and mp.auteur_id = new.created_by_id
      and mp.statut = 'en_attente'
      and mp.invited_email is not distinct from new.invited_email
      and mp.expires_at = new.expires_at
  ) then
    raise exception 'Invitation non liée à cette proposition de match';
  elsif new.kind = 'tournament' and not exists (
    select 1 from public.tournament_invites i
    join public.tournaments t on t.id = i.tournament_id
    where i.tournament_id = new.resource_id and i.channel = 'email'
      and i.invited_email = new.invited_email and i.invited_by_id = new.created_by_id
      and i.statut = 'en_attente' and i.invited_user_id is null
      and t.organisateur_id = new.created_by_id
  ) then
    raise exception 'Invitation non liée à ce tournoi';
  elsif new.kind not in ('challenge', 'match', 'tournament') then
    raise exception 'Type d''invitation invalide';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_insert_invitation on public.invitations;
create trigger trg_protege_insert_invitation
  before insert on public.invitations
  for each row execute function public.protege_insert_invitation();

create or replace function public.protege_insert_match_proposal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer := public.parametre_max_defis();
begin
  if public.est_appel_service_role() then return new; end if;
  if auth.uid() is distinct from new.auteur_id or new.statut <> 'en_attente'
     or new.match_id is not null or new.invited_email is null
     or new.invited_email <> lower(new.invited_email)
     or char_length(new.invited_email) > 320 or position('@' in new.invited_email) < 2
     or new.expires_at <= now() or new.expires_at > now() + interval '90 days'
     or new.created_at < now() - interval '5 minutes'
     or new.created_at > now() + interval '5 minutes' then
    raise exception 'Proposition de match invalide';
  end if;
  if new.score_propose is null or btrim(new.score_propose) = ''
     or char_length(new.score_propose) > 500
     or (new.format_jeu is not null and new.format_jeu not in (
       'deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break'
     ))
     or (new.date_jouee is not null and new.date_jouee > current_date + 1)
     or (new.message_score is not null and char_length(new.message_score) > 300)
     or (new.abandon_par is not null and new.abandon_par not in ('auteur', 'invite')) then
    raise exception 'Score ou invitation de match invalide';
  end if;

  -- Verrou par auteur : deux insertions simultanées ne peuvent pas dépasser
  -- le plafond en comptant toutes les deux l'ancienne valeur.
  perform 1 from public.users where id = new.auteur_id for update;
  if not public.profil_complet_pour_competition(new.auteur_id) then
    raise exception 'Complétez votre profil et confirmez votre email avant de déclarer un match';
  end if;
  if public.nb_engagements_actifs(new.auteur_id) >= v_max then
    raise exception 'Vous avez déjà % matchs en attente de résultat', v_max;
  end if;
  if exists (select 1 from public.match_proposals mp
    where mp.auteur_id = new.auteur_id and mp.statut = 'en_attente'
      and mp.invited_email = new.invited_email) then
    raise exception 'Vous avez déjà une invitation de match en attente vers cette adresse email';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protege_insert_match_proposal on public.match_proposals;
create trigger trg_protege_insert_match_proposal
  before insert on public.match_proposals
  for each row execute function public.protege_insert_match_proposal();

-- ============================================================
-- 9. Privilèges tables : les RPC contrôlées remplacent les écritures larges
-- ============================================================
revoke insert on public.challenges from anon, authenticated;
revoke update on public.challenges from anon, authenticated;
grant update (statut) on public.challenges to authenticated;

revoke insert, update on public.matches from anon, authenticated;
revoke insert, update on public.tournament_participants from anon, authenticated;
revoke insert, delete on public.tournament_invites from anon, authenticated;
revoke update on public.tournament_invites from anon, authenticated;
grant update (statut, responded_at, invited_user_id) on public.tournament_invites to authenticated;
revoke insert, update, delete on public.push_subscriptions from anon, authenticated;

revoke insert on public.invitations from anon, authenticated;
grant insert (kind, resource_id, created_by_id, invited_email, expires_at) on public.invitations to authenticated;
revoke update on public.invitations from anon, authenticated;
grant update (statut) on public.invitations to authenticated;

-- ============================================================
-- 10. Tirage, tableau et poules sérialisés
-- ============================================================

create or replace function public.generate_tournament_matches(
  p_tournament_id uuid,
  p_pools jsonb default null,
  p_bracket jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
  v_pool jsonb;
  v_pool_id uuid;
  v_user_ids uuid[];
  v_i integer;
  v_j integer;
  v_entry jsonb;
  v_match jsonb;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament_id) then
    raise exception 'Les matchs ont déjà été générés pour ce tournoi';
  end if;

  if v_tournament.max_participants is not null and (
    (select count(*) from public.tournament_participants tp
      where tp.tournament_id = p_tournament_id and tp.statut <> 'retire')
    + (select count(*) from public.tournament_invites i
        where i.tournament_id = p_tournament_id and i.channel = 'email'
          and i.statut = 'en_attente' and i.invited_user_id is null)
  ) > v_tournament.max_participants then
    raise exception 'Le nombre de participants dépasse la capacité du tournoi';
  end if;
  update public.tournaments set inscriptions_ouvertes = false where id = p_tournament_id;
  perform set_config('app.autoriser_creation_match', 'on', true);

  -- Autorise le trigger protege_seeding_participant (faille H7).
  perform set_config('app.autoriser_seeding', 'on', true);

  if v_tournament.format = 'poule' then
    if p_pools is null then
      raise exception 'Paramètre p_pools requis pour un tournoi en poule';
    end if;

    for v_pool in select * from jsonb_array_elements(p_pools)
    loop
      select array_agg(value::uuid) into v_user_ids
        from jsonb_array_elements_text(v_pool->'participant_user_ids') as value;

      if v_user_ids is null or exists (
        select 1 from unnest(v_user_ids) as uid
        where not exists (
          select 1 from public.tournament_participants tp
          where tp.tournament_id = p_tournament_id and tp.user_id = uid and tp.statut in ('invite', 'inscrit')
        )
      ) then
        raise exception 'Un participant de la poule "%" n''est pas inscrit à ce tournoi', v_pool->>'nom';
      end if;

      insert into public.tournament_pools (tournament_id, nom, ordre)
        values (p_tournament_id, v_pool->>'nom', coalesce((v_pool->>'ordre')::integer, 0))
        returning id into v_pool_id;

      update public.tournament_participants
        set pool_id = v_pool_id
        where tournament_id = p_tournament_id and user_id = any(v_user_ids);

      for v_i in 1 .. array_length(v_user_ids, 1) loop
        for v_j in (v_i + 1) .. array_length(v_user_ids, 1) loop
          insert into public.matches (tournament_id, pool_id, joueur1_id, joueur2_id, statut)
            values (p_tournament_id, v_pool_id, v_user_ids[v_i], v_user_ids[v_j], 'en_attente');
        end loop;
      end loop;
    end loop;

  elsif v_tournament.format = 'elimination_directe' then
    if p_bracket is null then
      raise exception 'Paramètre p_bracket requis pour un tournoi à élimination directe';
    end if;

    if exists (
      select 1 from jsonb_array_elements(p_bracket->'entries') e
      where not exists (
        select 1 from public.tournament_participants tp
        where tp.tournament_id = p_tournament_id
          and tp.user_id = (e->>'userId')::uuid
          and tp.statut in ('invite', 'inscrit')
      )
    ) then
      raise exception 'Un joueur du tableau n''est pas inscrit à ce tournoi';
    end if;

    -- Faille H2b : valider aussi les deux joueurs de CHAQUE match du tableau,
    -- pas seulement la liste "entries".
    if exists (
      select 1 from jsonb_array_elements(p_bracket->'matches') m
      cross join lateral (values ((m->>'joueur1UserId')::uuid), ((m->>'joueur2UserId')::uuid)) as j(uid)
      where j.uid is not null
        and not exists (
          select 1 from public.tournament_participants tp
          where tp.tournament_id = p_tournament_id
            and tp.user_id = j.uid
            and tp.statut in ('invite', 'inscrit')
        )
    ) then
      raise exception 'Un joueur d''un match du tableau n''est pas inscrit à ce tournoi';
    end if;

    for v_entry in select * from jsonb_array_elements(p_bracket->'entries')
    loop
      update public.tournament_participants
        set bracket_position = (v_entry->>'bracketPosition')::integer,
            tete_de_serie = coalesce((v_entry->>'teteDeSerie')::boolean, false)
        where tournament_id = p_tournament_id and user_id = (v_entry->>'userId')::uuid;
    end loop;

    for v_match in select * from jsonb_array_elements(p_bracket->'matches')
    loop
      insert into public.matches (tournament_id, round, bracket_position, joueur1_id, joueur2_id, statut)
        values (
          p_tournament_id,
          (v_match->>'round')::integer,
          (v_match->>'bracketPosition')::integer,
          (v_match->>'joueur1UserId')::uuid,
          (v_match->>'joueur2UserId')::uuid,
          'en_attente'
        );
    end loop;
  end if;
end;
$$;

-- Appelée automatiquement par applyEloAndClose() (src/lib/matches.ts) chaque
-- fois qu'un match de tableau à élimination directe (round is not null) est
-- validé. Fait apparaître le match du tour suivant dès que ses deux
-- occupants sont connus : soit le vainqueur du match jumeau du même tour
-- (déjà validé), soit — uniquement possible à la transition tour 1 -> tour 2
-- — un exempt sans ligne de match au tour 1, retrouvé via
-- tournament_participants.bracket_position. Idempotente (ne recrée jamais un
-- match déjà existant pour ce tour/cette position).

create or replace function public.advance_tournament_bracket(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_next_round integer;
  v_next_position integer;
  v_sibling_position integer;
  v_partner_id uuid;
  v_sibling_match public.matches;
  v_exists integer;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if v_match is null or v_match.tournament_id is null or v_match.round is null then
    return; -- pas un match de tableau à élimination directe : rien à faire
  end if;
  if v_match.statut not in ('valide', 'valide_auto') or v_match.vainqueur_id is null then
    return;
  end if;
  perform 1 from public.tournaments where id = v_match.tournament_id for update;
  perform set_config('app.autoriser_creation_match', 'on', true);

  v_next_round := v_match.round + 1;
  v_next_position := v_match.bracket_position / 2;
  v_sibling_position := case when v_match.bracket_position % 2 = 0
    then v_match.bracket_position + 1 else v_match.bracket_position - 1 end;

  select count(*) into v_exists from public.matches
    where tournament_id = v_match.tournament_id and round = v_next_round and bracket_position = v_next_position;
  if v_exists > 0 then
    return; -- déjà créé
  end if;

  if v_match.round = 1 then
    select * into v_sibling_match from public.matches
      where tournament_id = v_match.tournament_id and round = 1 and bracket_position = v_sibling_position;
    if v_sibling_match is not null then
      if v_sibling_match.statut not in ('valide', 'valide_auto') or v_sibling_match.vainqueur_id is null then
        return; -- le match jumeau n'a pas encore de résultat
      end if;
      v_partner_id := v_sibling_match.vainqueur_id;
    else
      -- pas de ligne de match au tour 1 pour cette position : c'est un exempt
      select user_id into v_partner_id from public.tournament_participants
        where tournament_id = v_match.tournament_id
          and bracket_position in (v_sibling_position * 2, v_sibling_position * 2 + 1)
          and statut in ('invite', 'inscrit')
        limit 1;
      if v_partner_id is null then
        return;
      end if;
    end if;
  else
    select * into v_sibling_match from public.matches
      where tournament_id = v_match.tournament_id and round = v_match.round and bracket_position = v_sibling_position;
    if v_sibling_match is null
       or v_sibling_match.statut not in ('valide', 'valide_auto')
       or v_sibling_match.vainqueur_id is null then
      return;
    end if;
    v_partner_id := v_sibling_match.vainqueur_id;
  end if;

  insert into public.matches (tournament_id, round, bracket_position, joueur1_id, joueur2_id, statut)
    values (v_match.tournament_id, v_next_round, v_next_position, v_match.vainqueur_id, v_partner_id, 'en_attente')
    on conflict do nothing;
end;
$$;

-- Clôture d'une poule terminée (migration 020) : calcule et persiste le
-- classement final (tournament_participants.classement_poule, 1 = vainqueur)
-- CÔTÉ SQL — jamais fourni par le client, même posture que la faille C1 (019).
-- Renvoie true si la poule vient d'être clôturée par cet appel, false dans
-- tous les autres cas (poule inexistante, déjà clôturée, matchs restants,
-- aucun match validé) — idempotente, appelée en best-effort après chaque
-- clôture de match de poule (applyEloAndClose/mettreEnLitige) et balayée par
-- le batch quotidien (runPoolClosureBatch, src/lib/pools.ts). Règle de
-- départage : victoires, puis confrontation directe (égalité à deux joueurs),
-- puis différence de sets, puis différence de jeux, puis user_id.

create or replace function public.cloturer_poule_si_terminee(p_pool_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pool public.tournament_pools;
  v_nb_matchs integer;
  v_nb_non_terminaux integer;
  v_nb_valides integer;
  v_deja_classee integer;
  v_joueurs uuid[];
  v_victoires integer[];
  v_nb_joueurs integer;
  v_i integer;
  v_tmp_joueur uuid;
  v_vainqueur_direct uuid;
begin
  select * into v_pool from public.tournament_pools where id = p_pool_id for update;
  if v_pool is null then
    return false;
  end if;

  -- Autorisation : batch service-role, organisateur du tournoi, ou
  -- participant au tournoi (c'est un joueur qui, en validant le dernier
  -- score, déclenche la clôture de sa poule).
  if not public.est_appel_service_role()
     and not exists (
       select 1 from public.tournaments t
       where t.id = v_pool.tournament_id and t.organisateur_id = auth.uid()
     )
     and not exists (
       select 1 from public.tournament_participants tp
       where tp.tournament_id = v_pool.tournament_id and tp.user_id = auth.uid()
     )
  then
    raise exception 'Non autorisé';
  end if;

  -- Idempotence / écriture unique : le classement final est un résultat
  -- officiel figé, jamais recalculé une fois posé.
  select count(*) into v_deja_classee
    from public.tournament_participants
    where pool_id = p_pool_id and classement_poule is not null;
  if v_deja_classee > 0 then
    return false;
  end if;

  -- Terminée = au moins un match, aucun match non terminal, au moins un match
  -- réellement validé (une poule intégralement annulée n'a pas de vainqueur).
  select count(*),
         count(*) filter (where statut not in ('valide', 'valide_auto', 'annule')),
         count(*) filter (where statut in ('valide', 'valide_auto'))
    into v_nb_matchs, v_nb_non_terminaux, v_nb_valides
    from public.matches
    where pool_id = p_pool_id;
  if v_nb_matchs = 0 or v_nb_non_terminaux > 0 or v_nb_valides = 0 then
    return false;
  end if;

  -- Classement de base : victoires desc, puis différence de sets, puis
  -- différence de jeux, puis user_id (départage déterministe). Les sets/jeux
  -- sont extraits de score_propose (toujours stocké dans l'ordre
  -- joueur1/joueur2, cf. src/lib/score.ts) ; un token illisible (score
  -- antérieur au 2026-07-29, abandon au format allégé...) est simplement
  -- ignoré plutôt que de faire échouer la clôture. Un super tie-break
  -- (gagnant >= 10) compte 1 set et 1 jeu, pas ses points — même règle que
  -- ecartSetPoule dans src/lib/score.ts.
  with matchs as (
    select m.joueur1_id, m.joueur2_id, m.vainqueur_id, m.score_propose
    from public.matches m
    where m.pool_id = p_pool_id and m.statut in ('valide', 'valide_auto')
  ),
  sets as (
    select m.joueur1_id, m.joueur2_id,
           (regexp_match(t.token, '^(\d+)-(\d+)'))[1]::int as jeux1,
           (regexp_match(t.token, '^(\d+)-(\d+)'))[2]::int as jeux2
    from matchs m,
         regexp_split_to_table(coalesce(m.score_propose, ''), '\s+') as t(token)
    where t.token ~ '^\d+-\d+'
  ),
  par_joueur as (
    select tp.user_id,
      coalesce((select count(*) from matchs m where m.vainqueur_id = tp.user_id), 0) as victoires,
      coalesce((select sum(case when s.joueur1_id = tp.user_id
                                then (s.jeux1 > s.jeux2)::int - (s.jeux2 > s.jeux1)::int
                                else (s.jeux2 > s.jeux1)::int - (s.jeux1 > s.jeux2)::int end)
                from sets s where s.joueur1_id = tp.user_id or s.joueur2_id = tp.user_id), 0) as diff_sets,
      coalesce((select sum(case
                  when greatest(s.jeux1, s.jeux2) >= 10 then
                    case when s.joueur1_id = tp.user_id
                      then (s.jeux1 > s.jeux2)::int - (s.jeux2 > s.jeux1)::int
                      else (s.jeux2 > s.jeux1)::int - (s.jeux1 > s.jeux2)::int
                    end
                  when s.joueur1_id = tp.user_id then s.jeux1 - s.jeux2
                  else s.jeux2 - s.jeux1
                end)
                from sets s where s.joueur1_id = tp.user_id or s.joueur2_id = tp.user_id), 0) as diff_jeux
    from public.tournament_participants tp
    where tp.pool_id = p_pool_id and tp.statut <> 'retire'
  )
  select array_agg(user_id order by victoires desc, diff_sets desc, diff_jeux desc, user_id),
         array_agg(victoires order by victoires desc, diff_sets desc, diff_jeux desc, user_id)
    into v_joueurs, v_victoires
    from par_joueur;

  v_nb_joueurs := coalesce(array_length(v_joueurs, 1), 0);
  if v_nb_joueurs = 0 then
    return false;
  end if;

  -- Confrontation directe : quand exactement DEUX joueurs ont le même nombre
  -- de victoires, le vainqueur de leur match direct passe devant, quelle que
  -- soit la différence de sets/jeux (règle usuelle des poules). À trois
  -- joueurs ou plus à égalité, la différence de sets/jeux ci-dessus fait foi.
  for v_i in 1 .. v_nb_joueurs - 1 loop
    if v_victoires[v_i] = v_victoires[v_i + 1]
       and (v_i = 1 or v_victoires[v_i - 1] <> v_victoires[v_i])
       and (v_i + 1 = v_nb_joueurs or v_victoires[v_i + 2] <> v_victoires[v_i + 1]) then
      select m.vainqueur_id into v_vainqueur_direct
        from public.matches m
        where m.pool_id = p_pool_id and m.statut in ('valide', 'valide_auto')
          and ((m.joueur1_id = v_joueurs[v_i] and m.joueur2_id = v_joueurs[v_i + 1])
            or (m.joueur1_id = v_joueurs[v_i + 1] and m.joueur2_id = v_joueurs[v_i]))
        limit 1;
      if v_vainqueur_direct = v_joueurs[v_i + 1] then
        v_tmp_joueur := v_joueurs[v_i];
        v_joueurs[v_i] := v_joueurs[v_i + 1];
        v_joueurs[v_i + 1] := v_tmp_joueur;
      end if;
    end if;
  end loop;

  -- Autorise le trigger protege_seeding_participant (drapeau
  -- transaction-local, même mécanisme que app.autoriser_seeding).
  perform set_config('app.autoriser_classement_poule', 'on', true);

  for v_i in 1 .. v_nb_joueurs loop
    update public.tournament_participants
      set classement_poule = v_i
      where pool_id = p_pool_id and user_id = v_joueurs[v_i];
  end loop;

  return true;
end;
$$;

-- Phase finale d'un tournoi en poules (migration 040). Le tableau est
-- construit par tiragePhaseFinale (src/lib/tournament-seeding.ts) et persisté
-- ici : la fonction recalcule les qualifiés et refuse un autre ensemble, ou
-- un premier tour qui réunit deux joueurs de la même poule quand il y a plus
-- de deux qualifiés. service_role uniquement.
create or replace function public.remove_tournament_participant(p_tournament_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament_id) then
    raise exception 'Le tableau/les poules ont déjà été générés : les inscriptions sont verrouillées';
  end if;

  update public.tournament_participants set statut = 'retire'
    where tournament_id = p_tournament_id and user_id = p_user_id;

  update public.tournament_invites set statut = 'annulee', responded_at = now()
    where tournament_id = p_tournament_id and invited_user_id = p_user_id and statut = 'en_attente';
end;
$$;

-- Suppression du tournoi par son organisateur (migration 015). Aucune policy
-- DELETE sur public.tournaments : la suppression passe exclusivement par
-- cette fonction security definer, qui annule d'abord les matchs non
-- terminaux du tournoi (en_attente/contre_proposition/litige) avant de
-- supprimer la ligne — matches.tournament_id est en "on delete set null"
-- (pas cascade) donc l'historique de matchs déjà validés/l'ELO déjà
-- appliqué reste intact, seul le rattachement au tournoi disparaît ;
-- tournament_participants/tournament_invites/tournament_pools sont eux en
-- "on delete cascade" et disparaissent avec le tournoi.

create or replace function public.delete_tournament(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;

  update public.matches
    set statut = 'annule'
    where tournament_id = p_tournament_id
      and statut not in ('valide', 'valide_auto', 'annule');

  delete from public.tournaments where id = p_tournament_id;
end;
$$;

-- Persiste en une fois le tirage calculé côté client (seedPools / seedBracket
-- dans src/lib/tournaments.ts — calcul pur, refait confiance aux données
-- envoyées mais revérifie que chaque joueur cité est bien inscrit/invité à
-- CE tournoi avant d'écrire quoi que ce soit). Refuse si des matchs existent
-- déjà (appelée une seule fois, au moment où l'organisateur verrouille les
-- inscriptions).
--
-- p_pools (format 'poule') : [{ "nom": text, "ordre": int?, "participant_user_ids": uuid[] }, ...]
-- p_bracket (format 'elimination_directe') : {
--   "entries": [{ "userId": uuid, "bracketPosition": int, "teteDeSerie": bool }, ...],
--   "matches": [{ "round": int, "bracketPosition": int, "joueur1UserId": uuid, "joueur2UserId": uuid }, ...]
-- }

-- ============================================================
-- 11. Claim d’invitation lié à l’email Auth et aux verrous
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
  v_rows integer;
  v_email_auth text;
begin
  if v_uid is null then
    raise exception 'Non authentifié';
  end if;
  perform set_config('app.autoriser_creation_match', 'on', true);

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

  if v_inv.invited_email is not null then
    select a.email into v_email_auth from auth.users a where a.id = v_uid;
    if v_email_auth is null or lower(v_email_auth) <> lower(v_inv.invited_email) then
      raise exception 'Cette invitation a été émise pour une autre adresse email';
    end if;
  end if;

  if v_inv.kind = 'challenge' then
    select * into v_challenge from public.challenges where id = v_inv.resource_id for update;
    if not found or v_challenge.statut is distinct from 'pending' then
      raise exception 'Ce défi n''est plus en attente';
    end if;
    if v_challenge.challenger_id is distinct from v_inv.created_by_id
       or v_challenge.invited_email is distinct from v_inv.invited_email then
      raise exception 'Invitation non liée à ce défi';
    end if;
    if v_challenge.opponent_id is not null then
      raise exception 'Ce défi a déjà un adversaire';
    end if;
    perform 1 from public.users
      where id in (v_challenge.challenger_id, v_uid)
      order by id for update;
    if not public.profil_complet_pour_competition(v_challenge.challenger_id)
       or not public.profil_complet_pour_competition(v_uid) then
      raise exception 'Le profil des deux joueurs doit être complet et confirmé';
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
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Défi déjà réclamé concurremment'; end if;

  elsif v_inv.kind = 'tournament' then
    declare
      v_tournament public.tournaments;
    begin
      select * into v_tournament from public.tournaments where id = v_inv.resource_id for update;
      if not found or v_tournament.organisateur_id is distinct from v_inv.created_by_id then
        raise exception 'Invitation non liée à ce tournoi';
      end if;
      perform 1 from public.users where id = v_uid for update;
      if not public.profil_complet_pour_competition(v_uid) then
        raise exception 'Complétez votre profil et confirmez votre email avant de rejoindre ce tournoi';
      end if;
      if not public.joueur_compatible_tournoi(v_uid, v_tournament.mixite) then
        raise exception 'Ce tournoi n''est pas compatible avec votre préférence de mixité';
      end if;
    end;
    update public.tournament_invites
      set invited_user_id = v_uid
      where tournament_id = v_inv.resource_id
        and channel = 'email'
        and statut = 'en_attente'
        and invited_email is not distinct from v_inv.invited_email
        and invited_user_id is null;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Invitation de tournoi déjà réclamée'; end if;

  elsif v_inv.kind = 'match' then
    select * into v_proposal from public.match_proposals where id = v_inv.resource_id for update;
    if not found or v_proposal.statut is distinct from 'en_attente' then
      raise exception 'Cette proposition de match n''est plus en attente';
    end if;
    if v_proposal.auteur_id is distinct from v_inv.created_by_id
       or v_proposal.invited_email is distinct from v_inv.invited_email then
      raise exception 'Invitation non liée à cette proposition de match';
    end if;
    if v_proposal.auteur_id = v_uid then
      raise exception 'Vous ne pouvez pas réclamer votre propre invitation';
    end if;
    perform 1 from public.users
      where id in (v_proposal.auteur_id, v_uid)
      order by id for update;
    if not public.profil_complet_pour_competition(v_proposal.auteur_id)
       or not public.profil_complet_pour_competition(v_uid) then
      raise exception 'Le profil des deux joueurs doit être complet et confirmé';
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
    -- La proposition courante est déjà comptée pour son auteur : elle deviendra
    -- un match, sans augmentation nette. Au-delà du plafond, on refuse dans ce cas.
    if public.nb_engagements_actifs(v_proposal.auteur_id) > v_max then
      raise exception 'L''auteur a déjà % matchs en attente de résultat', v_max;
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
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Proposition de match déjà traitée'; end if;

  else
    raise exception 'Type d''invitation inconnu';
  end if;

  update public.invitations
    set statut = 'reclaimee',
        claimed_by_id = v_uid,
        claimed_at = now()
    where id = v_inv.id and statut = 'en_attente';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'Invitation déjà réclamée concurremment'; end if;

  return jsonb_build_object(
    'ok', true,
    'kind', v_inv.kind,
    'resource_id', v_inv.resource_id,
    'match_id', v_match_id
  );
end;
$$;

create or replace function public.annuler_match_sans_score(p_match_id uuid, p_acteur_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_match public.matches; v_uid uuid := auth.uid();
begin
  if v_uid is null or v_uid is distinct from p_acteur_id then raise exception 'Non autorisé'; end if;
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then raise exception 'Match introuvable'; end if;
  if v_uid not in (v_match.joueur1_id, v_match.joueur2_id) then raise exception 'Non autorisé'; end if;
  if v_match.statut <> 'en_attente' or v_match.score_propose is not null
     or v_match.tournament_id is not null or v_match.challenge_id is not null then
    raise exception 'Seul un match déclaré sans score peut être annulé ici';
  end if;
  update public.matches set statut = 'annule', updated_at = now()
    where id = p_match_id and statut = 'en_attente' and score_propose is null;
  if not found then raise exception 'Transition concurrente du match'; end if;
end;
$$;

-- ============================================================
-- 12. Secrets de colonnes et lectures autorisées
-- ============================================================

create or replace function public.lire_lien_invitation_tournoi(p_tournament_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then return null; end if;
  if v_tournament.type = 'prive' and not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;
  return v_tournament.lien_invitation;
end;
$$;

create or replace function public.regenerer_lien_invitation_tournoi(p_tournament_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
  v_token uuid := gen_random_uuid();
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournoi introuvable'; end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;
  update public.tournaments set lien_invitation = v_token where id = p_tournament_id;
  return v_token::text;
end;
$$;

create or replace function public.resoudre_lien_invitation_tournoi(p_token text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select t.id from public.tournaments t
  where p_token is not null and char_length(p_token) <= 100
    and t.lien_invitation::text = p_token
  limit 1;
$$;

create or replace function public.lire_messages_score_match(p_match_ids uuid[])
returns table(match_id uuid, message_score text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null and not public.est_appel_service_role() then
    raise exception 'Non authentifié';
  end if;
  return query
    select m.id, m.message_score
    from public.matches m
    where m.id = any(p_match_ids[1:100]) and m.message_score is not null
      and (
        public.est_appel_service_role()
        or auth.uid() in (m.joueur1_id, m.joueur2_id)
        or exists (
          select 1 from public.tournaments t
          where t.id = m.tournament_id and t.organisateur_id = auth.uid()
        )
      );
end;
$$;

-- La policy publique ne suffit pas à masquer une colonne : les privilèges
-- SELECT sont donc retirés sur la table puis rendus colonne par colonne.
revoke select on public.tournaments from public, anon, authenticated;
grant select (
  id, nom, organisateur_id, sport, type, format, date_debut, date_fin,
  date_limite_inscription, max_participants, pool_size, mixite, format_jeu,
  phase_finale, inscriptions_ouvertes, lieu_ancre, club_id, lieu_club,
  commune, code_postal, created_at
) on public.tournaments to anon, authenticated;

revoke select on public.matches from public, anon, authenticated;
grant select (
  id, tournament_id, challenge_id, pool_id, round, bracket_position,
  joueur1_id, joueur2_id, score_propose, propose_par_id, vainqueur_id,
  statut, nb_rappels_envoyes, abandon_par_id, date_jouee, format_jeu,
  created_at, updated_at
) on public.matches to anon, authenticated;

-- Seuls les réglages non sensibles restent lisibles par un compte connecté.
drop policy if exists "Réglages admin lisibles par les utilisateurs connectés" on public.admin_settings;
create policy "Réglages admin lisibles par les utilisateurs connectés"
  on public.admin_settings for select to authenticated
  using (cle <> 'lien_communaute_whatsapp');

-- Les propositions restent créées par le parcours existant, mais plus avec
-- des privilèges tables larges : statut, dates et rattachement sont posés par
-- les défauts, le trigger transactionnel et les RPC.
revoke insert, update on public.match_proposals from public, anon, authenticated;
grant insert (
  auteur_id, invited_email, score_propose, format_jeu, vainqueur_est_auteur,
  abandon_par, date_jouee, message_score, expires_at
) on public.match_proposals to authenticated;
grant update (statut) on public.match_proposals to authenticated;
revoke insert, update on public.invitations from public, anon, authenticated;
grant insert (kind, resource_id, created_by_id, invited_email, expires_at)
  on public.invitations to authenticated;
grant update (statut) on public.invitations to authenticated;
revoke insert, update on public.matches from public, anon, authenticated;

-- Moindre privilège sur les tables qui ne sont jamais écrites directement
-- par le navigateur. Le service-role conserve ses grants explicites.
revoke insert, update, delete on all tables in schema public from anon;
revoke insert, update, delete on table
  public.admin_settings, public.elo_history, public.trophies,
  public.user_trophies, public.tournament_pools
from public, authenticated;
revoke delete on table
  public.challenges, public.matches, public.invitations,
  public.match_proposals, public.tournament_participants, public.tournaments
from public, authenticated;
revoke insert, delete on table public.users from public, authenticated;
revoke delete on table public.sport_profiles from public, authenticated;

revoke all on function public.lire_lien_invitation_tournoi(uuid) from public, anon, authenticated;
revoke all on function public.regenerer_lien_invitation_tournoi(uuid) from public, anon, authenticated;
revoke all on function public.resoudre_lien_invitation_tournoi(text) from public, anon, authenticated;
revoke all on function public.lire_messages_score_match(uuid[]) from public, anon, authenticated;
grant execute on function public.lire_lien_invitation_tournoi(uuid) to anon, authenticated, service_role;
grant execute on function public.regenerer_lien_invitation_tournoi(uuid) to authenticated, service_role;
grant execute on function public.resoudre_lien_invitation_tournoi(text) to anon, authenticated, service_role;
grant execute on function public.lire_messages_score_match(uuid[]) to authenticated, service_role;

-- ============================================================
-- 13. Privilèges d'exécution : navigateurs limités aux RPC contrôlées
-- ============================================================
revoke all on function public.proposer_score_match(uuid, uuid, text, uuid, date, text, text, boolean, boolean, text, uuid) from public, anon, authenticated;
revoke all on function public.mettre_match_en_litige(uuid, uuid) from public, anon, authenticated;
revoke all on function public.annuler_defi_accepte(uuid, uuid) from public, anon, authenticated;
revoke all on function public.annuler_match_sans_score(uuid, uuid) from public, anon, authenticated;
revoke all on function public.creer_defi_inscrit(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.creer_defi_invitation(uuid, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.accepter_defi(uuid, uuid) from public, anon, authenticated;
revoke all on function public.declarer_match_non_planifie(uuid, uuid) from public, anon, authenticated;
revoke all on function public.inscrire_tournoi(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.repondre_invitation_tournoi(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.se_desinscrire_tournoi(uuid, uuid) from public, anon, authenticated;
revoke all on function public.inviter_email_tournoi(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.enregistrer_abonnement_push(text, text, text) from public, anon, authenticated;
revoke all on function public.retirer_abonnement_push(text) from public, anon, authenticated;

grant execute on function public.proposer_score_match(uuid, uuid, text, uuid, date, text, text, boolean, boolean, text, uuid) to authenticated, service_role;
grant execute on function public.mettre_match_en_litige(uuid, uuid) to authenticated, service_role;
grant execute on function public.annuler_defi_accepte(uuid, uuid) to authenticated, service_role;
grant execute on function public.annuler_match_sans_score(uuid, uuid) to authenticated, service_role;
grant execute on function public.creer_defi_inscrit(uuid, uuid, text, text) to authenticated, service_role;
grant execute on function public.creer_defi_invitation(uuid, text, text, text, timestamptz) to authenticated, service_role;
grant execute on function public.accepter_defi(uuid, uuid) to authenticated, service_role;
grant execute on function public.declarer_match_non_planifie(uuid, uuid) to authenticated, service_role;
grant execute on function public.inscrire_tournoi(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.repondre_invitation_tournoi(uuid, uuid, boolean) to authenticated, service_role;
grant execute on function public.se_desinscrire_tournoi(uuid, uuid) to authenticated, service_role;
grant execute on function public.inviter_email_tournoi(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.enregistrer_abonnement_push(text, text, text) to authenticated, service_role;
grant execute on function public.retirer_abonnement_push(text) to authenticated, service_role;

-- Clôture ELO : jamais appelable avec une session navigateur, même si son
-- p_acteur_id est forgé. Le service-role revérifie cet acteur dans la RPC.
revoke all on function public.close_match_with_elo(uuid, uuid, text, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.close_match_with_elo(uuid, uuid, text, uuid, jsonb, text, jsonb) to service_role;

-- Anciennes RPC trop permissives : transition uniquement côté service-role.
revoke execute on function public.apply_elo_update(uuid, uuid, numeric, integer) from public, anon, authenticated;
revoke execute on function public.close_match_with_result(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.check_and_award_trophies(uuid) from public, anon, authenticated;
revoke execute on function public.advance_tournament_bracket(uuid) from public, anon, authenticated;
revoke execute on function public.cloturer_poule_si_terminee(uuid) from public, anon, authenticated;
grant execute on function public.apply_elo_update(uuid, uuid, numeric, integer) to service_role;
grant execute on function public.close_match_with_result(uuid, uuid, text) to service_role;
grant execute on function public.check_and_award_trophies(uuid) to service_role;
grant execute on function public.advance_tournament_bracket(uuid) to service_role;
grant execute on function public.cloturer_poule_si_terminee(uuid) to service_role;

-- Fonctions de trigger/helper : jamais des endpoints RPC navigateur.
revoke all on function public.protege_transitions_match() from public, anon, authenticated;
revoke all on function public.protege_insert_match() from public, anon, authenticated;
revoke all on function public.protege_transition_challenge() from public, anon, authenticated;
revoke all on function public.protege_insert_participant() from public, anon, authenticated;
revoke all on function public.protege_insert_invite_tournoi() from public, anon, authenticated;
revoke all on function public.protege_transition_invite_tournoi() from public, anon, authenticated;
revoke all on function public.protege_configuration_tournoi() from public, anon, authenticated;
revoke all on function public.protege_insert_sport_profile() from public, anon, authenticated;
revoke all on function public.protege_colonnes_competitives_sport_profile() from public, anon, authenticated;
revoke all on function public.protege_insert_invitation() from public, anon, authenticated;
revoke all on function public.protege_insert_match_proposal() from public, anon, authenticated;

commit;
