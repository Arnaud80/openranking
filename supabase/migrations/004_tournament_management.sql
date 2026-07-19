-- Openranking — Migration incrémentale : gestion des tournois (invitations,
-- poules, tableau à élimination directe)
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé) — contrairement
-- à supabase/schema.sql qui ne s'applique qu'à un projet neuf, ce script
-- complète une base existante sans recréer les tables.
--
-- ATTENTION avant d'exécuter le bloc 3 (nouveau statut 'invite') : vérifier le
-- nom réel de la contrainte de vérification sur tournament_participants.statut
-- avec la requête ci-dessous. Le nom `tournament_participants_statut_check`
-- est celui que Postgres assigne automatiquement à une contrainte `check`
-- posée en ligne dans un `create table` (cf. supabase/schema.sql) — à ajuster
-- ici si le résultat de la requête diffère.
--   select conname from pg_constraint where conrelid = 'public.tournament_participants'::regclass;

begin;

-- ============================================================
-- 1. INVITATIONS DE TOURNOI
-- ============================================================
-- Trois canaux : sélection d'un joueur déjà inscrit sur openRanking, email
-- (joueur non encore inscrit — invitation envoyée via l'API admin Supabase
-- Auth, cf. src/lib/tournaments.ts), ou lien d'inscription partageable
-- (cf. bloc 2, pas de ligne créée à l'avance pour ce canal — rien à cibler
-- tant que personne n'a utilisé le lien).
create table if not exists public.tournament_invites (
  id uuid primary key default uuid_generate_v4(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  invited_by_id uuid not null references public.users(id) on delete cascade,
  channel text not null check (channel in ('joueur', 'email', 'lien')),
  invited_user_id uuid references public.users(id) on delete cascade,
  invited_email text,
  statut text not null default 'en_attente'
    check (statut in ('en_attente', 'acceptee', 'refusee', 'annulee', 'expiree')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint invite_target_by_channel check (
    (channel = 'joueur' and invited_user_id is not null and invited_email is null) or
    (channel = 'email' and invited_email is not null) or
    (channel = 'lien')
  )
);

create unique index if not exists tournament_invites_unique_user on public.tournament_invites
  (tournament_id, invited_user_id) where channel = 'joueur' and invited_user_id is not null;
create unique index if not exists tournament_invites_unique_email on public.tournament_invites
  (tournament_id, invited_email) where channel = 'email';

-- ============================================================
-- 2. LIEN D'INSCRIPTION PARTAGEABLE
-- ============================================================
-- tournaments.lien_invitation existe déjà depuis le schéma MVP (colonne
-- unique, auto-générée) mais n'était jamais lue/écrite par l'application —
-- on la réutilise telle quelle comme token unique par tournoi plutôt que
-- d'ajouter une colonne : rien à modifier ici, la route
-- /tournaments/join/[token] (cf. src/app) la résout directement par lecture.

-- ============================================================
-- 3. STATUT 'invite' SUR tournament_participants
-- ============================================================
-- Un participant invité (canal 'joueur' ou 'lien' sur un tournoi privé)
-- occupe immédiatement une place ('invite') sans être encore confirmé —
-- "valider mon inscription" (src/lib/tournaments.ts, confirmRegistration)
-- fait passer 'invite' -> 'inscrit' via un simple update, déjà couvert par
-- la policy self-service existante (auth.uid() = user_id).
alter table public.tournament_participants drop constraint if exists tournament_participants_statut_check;
alter table public.tournament_participants
  add constraint tournament_participants_statut_check
  check (statut in ('invite', 'inscrit', 'retire'));

-- ============================================================
-- 4. POULES ET TABLEAU À ÉLIMINATION DIRECTE
-- ============================================================
create table if not exists public.tournament_pools (
  id uuid primary key default uuid_generate_v4(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  nom text not null,
  ordre integer not null default 0
);

alter table public.tournament_participants add column if not exists pool_id uuid
  references public.tournament_pools(id) on delete set null;
alter table public.tournament_participants add column if not exists bracket_position integer;
alter table public.tournament_participants add column if not exists tete_de_serie boolean not null default false;

-- round : null pour un match de poule (ou hors tournoi) ; 1, 2, 3... pour un
-- tour du tableau à élimination directe. bracket_position : position du
-- match au sein de son tour (0-indexé), voir generate_tournament_matches /
-- advance_tournament_bracket ci-dessous pour la convention de numérotation.
alter table public.matches add column if not exists pool_id uuid
  references public.tournament_pools(id) on delete set null;
alter table public.matches add column if not exists round integer;
alter table public.matches add column if not exists bracket_position integer;

alter table public.tournaments add column if not exists pool_size integer
  check (pool_size is null or pool_size between 3 and 5);

-- ============================================================
-- 5. RLS
-- ============================================================
alter table public.tournament_invites enable row level security;

-- Un invité par email n'a pas encore invited_user_id renseigné tant qu'il n'a
-- pas de compte openRanking (cf. confirmRegistration dans
-- src/lib/tournaments.ts, qui doit pouvoir LIRE puis RÉCLAMER cette ligne dès
-- sa première connexion) — d'où la clause supplémentaire de correspondance
-- par email, qui ne s'applique qu'aux invitations non encore réclamées.
drop policy if exists "L'organisateur et l'invité voient l'invitation" on public.tournament_invites;
create policy "L'organisateur et l'invité voient l'invitation"
  on public.tournament_invites for select
  using (
    auth.uid() = invited_by_id
    or auth.uid() = invited_user_id
    or exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
    or (
      channel = 'email' and invited_user_id is null
      and invited_email = (select u.email from public.users u where u.id = auth.uid())
    )
  );

drop policy if exists "L'organisateur crée des invitations pour son tournoi" on public.tournament_invites;
create policy "L'organisateur crée des invitations pour son tournoi"
  on public.tournament_invites for insert
  with check (
    exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
  );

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
      channel = 'email'
      and invited_email = (select u.email from public.users u where u.id = auth.uid())
    )
  );

drop policy if exists "L'organisateur supprime une invitation de son tournoi" on public.tournament_invites;
create policy "L'organisateur supprime une invitation de son tournoi"
  on public.tournament_invites for delete
  using (
    exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
  );

alter table public.tournament_pools enable row level security;
drop policy if exists "Poules lisibles publiquement" on public.tournament_pools;
create policy "Poules lisibles publiquement"
  on public.tournament_pools for select using (true);
-- Pas de policy insert/update/delete : l'écriture ne se fait que via la
-- fonction security definer generate_tournament_matches ci-dessous (même
-- logique que elo_history/trophies — écriture réservée au backend).

-- ============================================================
-- 6. RPC — invite_existing_player
-- ============================================================
-- L'organisateur invite un joueur déjà inscrit sur openRanking. security
-- definer car la policy self-service de tournament_participants
-- (auth.uid() = user_id) empêche l'organisateur d'insérer une ligne pour un
-- tiers — même motif que apply_elo_update dans supabase/schema.sql.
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
  if auth.uid() <> v_tournament.organisateur_id then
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

-- ============================================================
-- 7. RPC — remove_tournament_participant
-- ============================================================
-- Retrait par l'organisateur (invité ou déjà inscrit). Verrou total dès que
-- des matchs existent pour ce tournoi : un tableau/des poules publiés ne se
-- modifient pas (cf. méthode FFT — un retrait après tirage est un forfait,
-- hors scope de cette itération), garanti ici et pas seulement côté UI.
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
  if auth.uid() <> v_tournament.organisateur_id then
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

-- ============================================================
-- 8. RPC — generate_tournament_matches
-- ============================================================
-- Persiste en une fois le tirage calculé côté client (seedPools / seedBracket
-- dans src/lib/tournaments.ts — calcul pur, non security-sensitive, refait
-- confiance aux données envoyées mais revérifie que chaque joueur cité est
-- bien inscrit/invité à CE tournoi avant d'écrire quoi que ce soit).
-- Idempotente au sens strict : refuse si des matchs existent déjà (appelée
-- une seule fois, au moment où l'organisateur verrouille les inscriptions).
--
-- p_pools (format 'poule') : [{ "nom": text, "ordre": int?, "participant_user_ids": uuid[] }, ...]
-- p_bracket (format 'elimination_directe') : {
--   "entries": [{ "userId": uuid, "bracketPosition": int, "teteDeSerie": bool }, ...],
--   "matches": [{ "round": int, "bracketPosition": int, "joueur1UserId": uuid, "joueur2UserId": uuid }, ...]
-- }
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
  if auth.uid() <> v_tournament.organisateur_id then
    raise exception 'Non autorisé';
  end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament_id) then
    raise exception 'Les matchs ont déjà été générés pour ce tournoi';
  end if;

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
-- 9. RPC — advance_tournament_bracket
-- ============================================================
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
  select * into v_match from public.matches where id = p_match_id;
  if v_match is null or v_match.tournament_id is null or v_match.round is null then
    return; -- pas un match de tableau à élimination directe : rien à faire
  end if;
  if v_match.statut not in ('valide', 'valide_auto') or v_match.vainqueur_id is null then
    return;
  end if;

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
    values (v_match.tournament_id, v_next_round, v_next_position, v_match.vainqueur_id, v_partner_id, 'en_attente');
end;
$$;

commit;
