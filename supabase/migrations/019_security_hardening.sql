-- ============================================================
-- Migration 019 — Durcissement de sécurité
-- ============================================================
-- Corrige une classe de contournement d'autorisation exploitable par un
-- appelant ANONYME (clé anon publique uniquement), plus plusieurs failles RLS
-- et de validation. À appliquer sur préprod PUIS prod (cf. handoff). Idempotente
-- autant que possible (create or replace / drop policy if exists).
--
-- Résumé des failles corrigées :
--   C1  Les fonctions security-definer utilisaient `if auth.uid() <> owner` ;
--       pour le rôle anon auth.uid() vaut NULL, `NULL <> uuid` = NULL, donc le
--       `if` ne lève jamais l'exception. Aucun REVOKE n'existait → EXECUTE TO
--       PUBLIC. => REVOKE des fonctions d'écriture + garde explicite.
--   C2  La policy UPDATE de sport_profiles était aveugle aux colonnes : un
--       joueur pouvait écrire son propre elo_rating/nb_matchs_joues. => trigger.
--   H1  apply_elo_update écrivait p_new_elo verbatim, sans borne. => bornes.
--   H2b generate_tournament_matches ne validait pas les joueurs des matchs du
--       tableau (seulement les "entries"). => validation.
--   H3/H7 tournament_participants INSERT n'imposait aucune règle métier. => policy.
--   H4/L1 get_public_profiles / get_classement_tennis : tableau non borné. => borne.
--   H5  users UPDATE sans WITH CHECK ni protection des colonnes de modération. => trigger.
--   H8/M5 matches : un joueur pouvait poser statut='valide'/vainqueur_id en
--       direct, court-circuitant la machine à états. => trigger + close_match_with_result.
--   L4  tournament_invites UPDATE WITH CHECK perdait le garde invited_user_id is null.
--   M6  check_and_award_trophies / advance_tournament_bracket appelables par anon.
--   M7  handle_new_user posait avatar_source depuis un provider non contrôlé.
--
-- NOTE service-role : le batch planifié (src/lib/batch.ts) appelle ces fonctions
-- avec le client service-role (aucune session, auth.uid() NULL). On distingue ce
-- cas légitime du cas anon par le claim JWT `role = 'service_role'`
-- (est_appel_service_role ci-dessous), et non plus par le hasard du NULL.

-- ------------------------------------------------------------
-- Helper : l'appel courant provient-il du client service-role ?
-- ------------------------------------------------------------
create or replace function public.est_appel_service_role()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  ) = 'service_role';
$$;

-- ============================================================
-- C1 + H1 — apply_elo_update : garde explicite + bornes + drapeau d'écriture
-- ============================================================
create or replace function public.apply_elo_update(
  p_match_id uuid,
  p_sport_profile_id uuid,
  p_new_elo numeric,
  p_nb_matchs_joues integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_profile public.sport_profiles;
begin
  select * into v_match from public.matches where id = p_match_id;
  if v_match is null then
    raise exception 'Match introuvable';
  end if;

  if not public.est_appel_service_role()
     and auth.uid() is distinct from v_match.joueur1_id
     and auth.uid() is distinct from v_match.joueur2_id
     and not exists (
       select 1 from public.tournaments t
       where t.id = v_match.tournament_id and t.organisateur_id = auth.uid()
     )
  then
    raise exception 'Non autorisé';
  end if;

  -- Bornes : l'ELO et le nombre de matchs sont calculés côté serveur
  -- (src/lib/elo.ts) mais on refuse toute valeur aberrante en défense en
  -- profondeur (un client compromis ne doit pas pouvoir écrire 99999).
  if p_new_elo is null or p_new_elo < 100 or p_new_elo > 4000 then
    raise exception 'ELO hors bornes autorisées';
  end if;
  if p_nb_matchs_joues is null or p_nb_matchs_joues < 0 then
    raise exception 'Nombre de matchs invalide';
  end if;

  select * into v_profile from public.sport_profiles where id = p_sport_profile_id;
  if v_profile is null or (v_profile.user_id <> v_match.joueur1_id and v_profile.user_id <> v_match.joueur2_id) then
    raise exception 'Profil sportif hors de ce match';
  end if;

  -- Autorise le trigger protege_colonnes_competitives_sport_profile à laisser
  -- passer cette écriture (transaction-local : ne fuite pas hors de cet appel).
  perform set_config('app.autoriser_ecriture_elo', 'on', true);

  update public.sport_profiles
    set elo_rating = p_new_elo, nb_matchs_joues = p_nb_matchs_joues
    where id = p_sport_profile_id;

  insert into public.elo_history (sport_profile_id, elo_rating, match_id)
    values (p_sport_profile_id, p_new_elo, p_match_id);
end;
$$;

-- ============================================================
-- H8/M5 — Clôture d'un match (statut terminal + vainqueur) via définisseur
-- ============================================================
-- Le trigger protege_transitions_match (plus bas) interdit à un joueur de poser
-- directement statut='valide'/'valide_auto' ou vainqueur_id. La clôture
-- légitime (après calcul ELO) passe désormais par cette fonction, qui vérifie
-- l'appelant et pose le drapeau transaction-local que le trigger reconnaît.
create or replace function public.close_match_with_result(
  p_match_id uuid,
  p_vainqueur_id uuid,
  p_statut text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
begin
  if p_statut not in ('valide', 'valide_auto') then
    raise exception 'Statut de clôture invalide';
  end if;

  select * into v_match from public.matches where id = p_match_id;
  if v_match is null then
    raise exception 'Match introuvable';
  end if;

  if not public.est_appel_service_role()
     and auth.uid() is distinct from v_match.joueur1_id
     and auth.uid() is distinct from v_match.joueur2_id
     and not exists (
       select 1 from public.tournaments t
       where t.id = v_match.tournament_id and t.organisateur_id = auth.uid()
     )
  then
    raise exception 'Non autorisé';
  end if;

  if p_vainqueur_id is distinct from v_match.joueur1_id
     and p_vainqueur_id is distinct from v_match.joueur2_id then
    raise exception 'Le vainqueur doit être un des deux joueurs du match';
  end if;

  perform set_config('app.autoriser_transition_match', 'on', true);

  update public.matches
    set statut = p_statut, vainqueur_id = p_vainqueur_id, updated_at = now()
    where id = p_match_id;
end;
$$;

-- ============================================================
-- C2 — sport_profiles : colonnes compétitives protégées
-- ============================================================
create or replace function public.protege_colonnes_competitives_sport_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Écriture légitime : batch service-role, ou passage par apply_elo_update
  -- (qui pose le drapeau transaction-local ci-dessus).
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_ecriture_elo', true), '') = 'on' then
    return new;
  end if;

  if new.nb_matchs_joues is distinct from old.nb_matchs_joues then
    raise exception 'nb_matchs_joues ne peut être modifié que via apply_elo_update';
  end if;
  if new.elo_k_factor is distinct from old.elo_k_factor then
    raise exception 'elo_k_factor ne peut être modifié que via apply_elo_update';
  end if;
  if new.elo_rating is distinct from old.elo_rating then
    -- Toléré uniquement avant le premier match (dérivation du classement
    -- fédéral déclaré sur /profile via modifierClassementFederal), et borné au
    -- barème pour empêcher un ELO de départ arbitraire.
    if old.nb_matchs_joues <> 0 or new.nb_matchs_joues <> 0 then
      raise exception 'elo_rating figé après le premier match';
    end if;
    if new.elo_rating < 900 or new.elo_rating > 2200 then
      raise exception 'elo_rating de départ hors barème';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protege_sport_profile on public.sport_profiles;
create trigger trg_protege_sport_profile
  before update on public.sport_profiles
  for each row execute function public.protege_colonnes_competitives_sport_profile();

-- ============================================================
-- H8/M5 — matches : transitions terminales protégées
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

  -- Un joueur/organisateur ne peut pas poser un résultat validé en écrivant
  -- directement la table : cela doit passer par close_match_with_result
  -- (appelée par applyEloAndClose après calcul ELO). Les autres transitions
  -- (en_attente, contre_proposition, litige, annule) et l'écriture de
  -- score_propose restent autorisées (propose/contre-propose/litige/abandon).
  if new.statut in ('valide', 'valide_auto') and old.statut is distinct from new.statut then
    raise exception 'La validation d''un score passe par le circuit de validation (close_match_with_result)';
  end if;
  if new.vainqueur_id is distinct from old.vainqueur_id then
    raise exception 'vainqueur_id est déterminé par le circuit de validation, pas modifiable directement';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protege_match on public.matches;
create trigger trg_protege_match
  before update on public.matches
  for each row execute function public.protege_transitions_match();

-- ============================================================
-- H5 — users : WITH CHECK + protection des colonnes sensibles
-- ============================================================
drop policy if exists "Un utilisateur peut modifier son propre profil" on public.users;
create policy "Un utilisateur peut modifier son propre profil"
  on public.users for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.protege_colonnes_sensibles_user()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new; -- deleteAccount (service-role) doit pouvoir anonymiser/bannir
  end if;

  if new.id is distinct from old.id then
    raise exception 'id non modifiable';
  end if;
  if new.is_deleted is distinct from old.is_deleted
     or new.deleted_at is distinct from old.deleted_at then
    raise exception 'Le statut de suppression du compte est géré par le serveur';
  end if;
  if new.is_blocked is distinct from old.is_blocked
     or new.blocked_message is distinct from old.blocked_message then
    raise exception 'Le statut de blocage est réservé à la modération';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protege_user on public.users;
create trigger trg_protege_user
  before update on public.users
  for each row execute function public.protege_colonnes_sensibles_user();

-- ============================================================
-- H3/H7 — tournament_participants : inscription encadrée
-- ============================================================
-- INSERT : seulement pour soi, et seulement si (tournoi ouvert et inscriptions
-- ouvertes et deadline non dépassée) OU organisateur OU réellement invité
-- (ligne tournament_invites par user_id ou par email). Le canal "lien" passe
-- désormais par join_via_lien (security definer) — cf. plus bas.
drop policy if exists "Un utilisateur s'inscrit lui-même à un tournoi" on public.tournament_participants;
create policy "Un utilisateur s'inscrit lui-même à un tournoi"
  on public.tournament_participants for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tournaments t
      where t.id = tournament_id
        and (
          (t.type = 'ouvert' and t.inscriptions_ouvertes = true
            and (t.date_limite_inscription is null or t.date_limite_inscription >= current_date))
          or t.organisateur_id = auth.uid()
          or exists (
            select 1 from public.tournament_invites i
            where i.tournament_id = t.id
              and (
                i.invited_user_id = auth.uid()
                or (i.channel = 'email'
                    and i.invited_email = (select u.email from public.users u where u.id = auth.uid()))
              )
          )
        )
    )
  );

-- UPDATE : un participant ne peut pas se propulser tête de série ni changer
-- sa poule/position de tableau (réservé à generate_tournament_matches).
drop policy if exists "Un utilisateur modifie sa propre inscription" on public.tournament_participants;
create policy "Un utilisateur modifie sa propre inscription"
  on public.tournament_participants for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.protege_seeding_participant()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  -- generate_tournament_matches est security definer et tourne comme
  -- l'organisateur (auth.uid() = organisateur) ; on l'autorise via le drapeau
  -- posé ci-dessous. Un participant modifiant sa propre ligne (statut) ne doit
  -- pas pouvoir toucher au tirage.
  if coalesce(current_setting('app.autoriser_seeding', true), '') = 'on' then
    return new;
  end if;
  if new.pool_id is distinct from old.pool_id
     or new.bracket_position is distinct from old.bracket_position
     or new.tete_de_serie is distinct from old.tete_de_serie then
    raise exception 'Le tirage (poule/position/tête de série) est géré par l''organisateur';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_seeding_participant on public.tournament_participants;
create trigger trg_protege_seeding_participant
  before update on public.tournament_participants
  for each row execute function public.protege_seeding_participant();

-- ============================================================
-- H3 — Rejoindre via lien partageable (security definer)
-- ============================================================
-- Le token du lien est une capacité : sa possession suffit à rejoindre, mais la
-- policy INSERT ci-dessus ne peut pas le vérifier (elle ne voit pas le token).
-- Cette fonction valide le token côté serveur puis inscrit l'appelant.
create or replace function public.join_via_lien(p_tournament_id uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;

  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if p_token is null or v_tournament.lien_invitation is distinct from p_token then
    raise exception 'Lien d''invitation invalide';
  end if;
  if not v_tournament.inscriptions_ouvertes
     or (v_tournament.date_limite_inscription is not null
         and v_tournament.date_limite_inscription < current_date) then
    raise exception 'Les inscriptions sont fermées';
  end if;

  insert into public.tournament_participants (tournament_id, user_id, statut)
    values (p_tournament_id, auth.uid(), 'inscrit')
  on conflict (tournament_id, user_id) do update set statut = 'inscrit';
end;
$$;

-- ============================================================
-- H2b — generate_tournament_matches : valider aussi les joueurs des matchs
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
  select * into v_tournament from public.tournaments where id = p_tournament_id;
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

  -- Autorise le trigger protege_seeding_participant à laisser passer
  -- l'affectation des poules/positions ci-dessous.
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

    -- H2b : valider aussi les deux joueurs de CHAQUE match du tableau, pas
    -- seulement la liste "entries" — sinon un organisateur malveillant pouvait
    -- glisser dans un match deux joueurs jamais inscrits à son tournoi.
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

-- ============================================================
-- C1 — Gardes explicites sur les autres fonctions organisateur
-- ============================================================
create or replace function public.invite_existing_player(p_tournament_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
  v_nb_actifs integer;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;

  select count(*) into v_nb_actifs from public.tournament_participants
    where tournament_id = p_tournament_id and statut <> 'retire';
  if v_tournament.max_participants is not null and v_nb_actifs >= v_tournament.max_participants then
    raise exception 'Tournoi complet';
  end if;

  if exists (
    select 1 from public.tournament_participants
    where tournament_id = p_tournament_id and user_id = p_user_id and statut <> 'retire'
  ) then
    raise exception 'Ce joueur est déjà inscrit ou invité';
  end if;

  insert into public.tournament_invites (tournament_id, invited_by_id, channel, invited_user_id, statut)
    values (p_tournament_id, auth.uid(), 'joueur', p_user_id, 'en_attente')
  on conflict (tournament_id, invited_user_id) where channel = 'joueur' and invited_user_id is not null
    do update set statut = 'en_attente', responded_at = null;

  insert into public.tournament_participants (tournament_id, user_id, statut)
    values (p_tournament_id, p_user_id, 'invite')
  on conflict (tournament_id, user_id) do update set statut = 'invite';
end;
$$;

create or replace function public.remove_tournament_participant(p_tournament_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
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

create or replace function public.delete_tournament(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not public.est_appel_service_role()
     and (auth.uid() is null or auth.uid() <> v_tournament.organisateur_id) then
    raise exception 'Non autorisé';
  end if;

  -- 'annule' est autorisé directement par le trigger protege_transitions_match
  -- (seuls 'valide'/'valide_auto' et vainqueur_id sont verrouillés), pas de
  -- drapeau nécessaire ici.
  update public.matches
    set statut = 'annule'
    where tournament_id = p_tournament_id
      and statut not in ('valide', 'valide_auto', 'annule');

  delete from public.tournaments where id = p_tournament_id;
end;
$$;

-- ============================================================
-- H4/L1 — Bornes sur les fonctions de lecture publique
-- ============================================================
create or replace function public.get_public_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  pseudo text,
  prenom text,
  nom text,
  club text,
  classement_federal text,
  avatar_url text,
  sexe text,
  preference_mixite text,
  email text,
  telephone text,
  whatsapp text,
  facebook text,
  contact_prefere text,
  is_deleted boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    u.id, u.pseudo, u.prenom, u.nom, u.club, u.classement_federal,
    u.avatar_url, u.sexe, u.preference_mixite,
    case when auth.uid() is not null then u.email else null end,
    case when auth.uid() is not null then u.telephone else null end,
    case when auth.uid() is not null then u.whatsapp else null end,
    case when auth.uid() is not null then u.facebook else null end,
    case when auth.uid() is not null then u.contact_prefere else null end,
    u.is_deleted
  from public.users u
  -- Borne anti-scraping : un appelant ne peut demander qu'un lot raisonnable de
  -- profils à la fois (l'app en demande au plus ~50). Empêche le dump massif du
  -- répertoire de contacts en une requête.
  where u.id = any(p_user_ids[1:200]);
$$;

create or replace function public.get_classement_tennis(p_limit integer)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer
)
language sql
security definer
set search_path = public
stable
as $$
  select sp.id, sp.user_id, sp.elo_rating, sp.elo_k_factor, sp.nb_matchs_joues
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  where sp.sport = 'tennis' and u.is_deleted = false
  order by sp.elo_rating desc
  limit least(coalesce(p_limit, 50), 500);
$$;

-- ============================================================
-- L4 — tournament_invites UPDATE : rétablir le garde invited_user_id is null
-- ============================================================
drop policy if exists "L'organisateur ou l'invité met à jour le statut de l'invitation" on public.tournament_invites;
create policy "L'organisateur ou l'invité met à jour le statut de l'invitation"
  on public.tournament_invites for update
  using (
    auth.uid() = invited_user_id
    or exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
    or (
      channel = 'email' and invited_user_id is null
      and invited_email = (select u.email from public.users u where u.id = auth.uid())
    )
  )
  with check (
    auth.uid() = invited_user_id
    or exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
    or (
      channel = 'email' and invited_user_id is null
      and invited_email = (select u.email from public.users u where u.id = auth.uid())
    )
  );

-- ============================================================
-- M7 — handle_new_user : avatar_source contraint à la liste autorisée
-- ============================================================
-- Sans ce garde, un signup email/mot de passe fournissant avatar_url en
-- métadonnée posait v_avatar_source = 'email' (provider), violant le CHECK de
-- la colonne (google|facebook|twitter|upload) et faisant échouer tout le
-- trigger (donc l'inscription, en 500). On n'accepte l'avatar de métadonnée que
-- si le provider est reconnu ; sinon on ignore l'avatar plutôt que de planter.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo text;
  v_classement_federal text;
  v_elo_initial numeric;
  v_prenom text;
  v_nom text;
  v_telephone text;
  v_whatsapp text;
  v_facebook text;
  v_contact_prefere text;
  v_numero_licence text;
  v_avatar_url text;
  v_avatar_source text;
  v_sexe text;
  v_preference_mixite text;
begin
  if new.raw_user_meta_data->>'user_name' is not null then
    v_pseudo := new.raw_user_meta_data->>'user_name';
  else
    v_pseudo := split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 6);
  end if;

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

  v_prenom := nullif(new.raw_user_meta_data->>'prenom', '');
  v_nom := nullif(new.raw_user_meta_data->>'nom', '');
  v_telephone := nullif(new.raw_user_meta_data->>'telephone', '');
  v_whatsapp := case
    when (new.raw_user_meta_data->>'whatsapp_meme_numero')::boolean is true then v_telephone
    else null
  end;
  v_facebook := nullif(new.raw_user_meta_data->>'facebook', '');
  v_contact_prefere := nullif(new.raw_user_meta_data->>'contact_prefere', '');
  v_numero_licence := nullif(new.raw_user_meta_data->>'numero_licence', '');

  v_sexe := nullif(new.raw_user_meta_data->>'sexe', '');
  v_preference_mixite := coalesce(nullif(new.raw_user_meta_data->>'preference_mixite', ''), 'peu_importe');

  v_avatar_url := nullif(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'), '');
  if v_avatar_url is not null then
    v_avatar_source := new.raw_app_meta_data->>'provider';
    -- Ne conserver l'avatar que si le provider est reconnu (OAuth). Un signup
    -- email/mot de passe a provider='email', qui n'est pas dans le CHECK de la
    -- colonne : on ignore alors l'avatar de métadonnée plutôt que de planter.
    if v_avatar_source is null or v_avatar_source not in ('google', 'facebook', 'twitter') then
      v_avatar_url := null;
      v_avatar_source := null;
    end if;
  end if;

  if v_contact_prefere = 'telephone' and v_telephone is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'whatsapp' and v_whatsapp is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'facebook' and v_facebook is null then
    v_contact_prefere := null;
  end if;

  insert into public.users (
    id, pseudo, email, prenom, nom, telephone, whatsapp, facebook, contact_prefere,
    numero_licence, classement_federal, avatar_url, avatar_source, sexe, preference_mixite
  )
  values (
    new.id, v_pseudo, new.email, v_prenom, v_nom, v_telephone, v_whatsapp, v_facebook,
    v_contact_prefere, v_numero_licence, v_classement_federal, v_avatar_url, v_avatar_source,
    v_sexe, v_preference_mixite
  )
  on conflict (id) do nothing;

  select elo_initial into v_elo_initial
  from public.federal_ranking_elo_mapping
  where classement_federal = v_classement_federal;

  insert into public.sport_profiles (user_id, sport, elo_rating)
  values (new.id, 'tennis', coalesce(v_elo_initial, 1100))
  on conflict (user_id, sport) do nothing;

  return new;
end;
$$;

-- ============================================================
-- C1/M6 — Verrouillage des privilèges d'exécution
-- ============================================================
-- Retire l'exécution sur toutes les fonctions d'écriture, puis l'accorde
-- explicitement à authenticated + service_role. IMPORTANT : on révoque de
-- `anon` ET de `public` — Supabase accorde EXECUTE à `anon` explicitement (via
-- alter default privileges), pas seulement via PUBLIC, donc `revoke from public`
-- seul laisse le grant anon en place (le trou C1 resterait ouvert). Les
-- fonctions de lecture publique (get_public_profiles, get_classement_tennis,
-- count_active_players, pseudo_disponible) restent volontairement ouvertes à
-- anon (navigation publique + signup pré-connexion).
revoke execute on function public.apply_elo_update(uuid, uuid, numeric, integer) from anon, public;
revoke execute on function public.close_match_with_result(uuid, uuid, text) from anon, public;
revoke execute on function public.invite_existing_player(uuid, uuid) from anon, public;
revoke execute on function public.remove_tournament_participant(uuid, uuid) from anon, public;
revoke execute on function public.delete_tournament(uuid) from anon, public;
revoke execute on function public.generate_tournament_matches(uuid, jsonb, jsonb) from anon, public;
revoke execute on function public.advance_tournament_bracket(uuid) from anon, public;
revoke execute on function public.check_and_award_trophies(uuid) from anon, public;
revoke execute on function public.join_via_lien(uuid, text) from anon, public;

grant execute on function public.apply_elo_update(uuid, uuid, numeric, integer) to authenticated, service_role;
grant execute on function public.close_match_with_result(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.invite_existing_player(uuid, uuid) to authenticated, service_role;
grant execute on function public.remove_tournament_participant(uuid, uuid) to authenticated, service_role;
grant execute on function public.delete_tournament(uuid) to authenticated, service_role;
grant execute on function public.generate_tournament_matches(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.advance_tournament_bracket(uuid) to authenticated, service_role;
grant execute on function public.check_and_award_trophies(uuid) to authenticated, service_role;
grant execute on function public.join_via_lien(uuid, text) to authenticated, service_role;

-- handle_new_user est une fonction de TRIGGER, jamais destinée à être
-- appelée en RPC (le linter Supabase la signalait comme exécutable par
-- anon/authenticated). Le trigger continue de fonctionner (il tourne avec les
-- droits du propriétaire de la table), on retire juste l'accès RPC.
revoke execute on function public.handle_new_user() from anon, authenticated, public;
