-- Openranking — Schéma MVP (tennis uniquement)
-- À exécuter dans l'éditeur SQL de Supabase (ou via `supabase db push`)

-- ============================================================
-- EXTENSIONS
-- ============================================================
create extension if not exists "uuid-ossp";

-- ============================================================
-- USERS (profil applicatif, lié à auth.users de Supabase Auth)
-- ============================================================
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  pseudo text unique not null,
  nom text,
  prenom text,
  email text,
  telephone text,
  club text,
  numero_licence text,
  classement_federal text, -- ex: "15/1", "NC" pour la FFT
  visibilite jsonb not null default '{"nom": "amis", "telephone": "prive", "email": "prive"}'::jsonb,
  is_blocked boolean not null default false,
  blocked_message text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- SPORT PROFILES — un par sport pratiqué (MVP = tennis uniquement)
-- ============================================================
create table public.sport_profiles (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.users(id) on delete cascade,
  sport text not null default 'tennis' check (sport in ('tennis', 'badminton', 'ping_pong')),
  elo_rating numeric not null default 1200,
  elo_k_factor numeric not null default 32, -- transparent, affiché publiquement
  nb_matchs_joues integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, sport)
);

-- Historique ELO pour le graphique de progression
create table public.elo_history (
  id uuid primary key default uuid_generate_v4(),
  sport_profile_id uuid not null references public.sport_profiles(id) on delete cascade,
  elo_rating numeric not null,
  match_id uuid, -- référence logique vers matches.id (pas de FK stricte pour permettre litige/annulation)
  recorded_at timestamptz not null default now()
);

-- Table de correspondance classement fédéral (tennis FFT) -> ELO initial
-- Barème indicatif à ajuster ; sert de référence lors de la création du sport_profile.
create table public.federal_ranking_elo_mapping (
  classement_federal text primary key,
  elo_initial numeric not null
);

insert into public.federal_ranking_elo_mapping (classement_federal, elo_initial) values
  ('NC', 900),
  ('40', 1000),
  ('30/5', 1050),
  ('30/4', 1100),
  ('30/3', 1150),
  ('30/2', 1200),
  ('30/1', 1250),
  ('15/5', 1300),
  ('15/4', 1350),
  ('15/3', 1400),
  ('15/2', 1450),
  ('15/1', 1500),
  ('15', 1550),
  ('5/6', 1600),
  ('4/6', 1650),
  ('3/6', 1700),
  ('2/6', 1750),
  ('1/6', 1800),
  ('0', 1900),
  ('-2/6', 2000),
  ('-4/6', 2100),
  ('-6', 2200);

-- ============================================================
-- CHALLENGES (défis directs)
-- ============================================================
create table public.challenges (
  id uuid primary key default uuid_generate_v4(),
  challenger_id uuid not null references public.users(id) on delete cascade,
  opponent_id uuid not null references public.users(id) on delete cascade,
  sport text not null default 'tennis',
  statut text not null default 'pending' check (statut in ('pending', 'accepted', 'refused', 'expired', 'cancelled')),
  distance_km numeric,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '72 hours'),
  match_id uuid -- rempli une fois le défi accepté et le match créé
);

-- Un joueur ne peut avoir plus de 3 défis "pending" envoyés simultanément (contrainte applicative,
-- vérifiée côté backend/RLS function ci-dessous plutôt qu'en contrainte SQL pure).

-- ============================================================
-- TOURNAMENTS
-- ============================================================
create table public.tournaments (
  id uuid primary key default uuid_generate_v4(),
  nom text not null,
  organisateur_id uuid not null references public.users(id) on delete cascade,
  sport text not null default 'tennis',
  type text not null default 'prive' check (type in ('prive', 'ouvert')),
  format text not null default 'poule' check (format in ('poule', 'elimination_directe')),
  date_debut date,
  date_fin date,
  max_participants integer,
  lien_invitation text unique default uuid_generate_v4()::text,
  inscriptions_ouvertes boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.tournament_participants (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  statut text not null default 'inscrit' check (statut in ('inscrit', 'retire')),
  joined_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- ============================================================
-- MATCHES (défis directs et matchs de tournoi)
-- ============================================================
create table public.matches (
  id uuid primary key default uuid_generate_v4(),
  tournament_id uuid references public.tournaments(id) on delete set null,
  challenge_id uuid references public.challenges(id) on delete set null,
  joueur1_id uuid not null references public.users(id) on delete cascade,
  joueur2_id uuid not null references public.users(id) on delete cascade,
  score_propose text, -- ex: "6-4 3-6 10-7"
  propose_par_id uuid references public.users(id),
  vainqueur_id uuid references public.users(id), -- rempli à la validation du score, sert au calcul des trophées "victoire"
  statut text not null default 'en_attente' check (
    statut in ('en_attente', 'valide_auto', 'valide', 'contre_proposition', 'litige', 'annule')
  ),
  nb_rappels_envoyes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- TROPHÉES
-- ============================================================
create table public.trophies (
  id uuid primary key default uuid_generate_v4(),
  categorie text not null check (categorie in ('defi', 'victoire', 'creation_tournoi', 'participation_tournoi', 'distance')),
  seuil numeric not null, -- ex: 1, 5, 10, 20, 50, 100 ou km pour la catégorie distance
  libelle text not null
);

create table public.user_trophies (
  user_id uuid not null references public.users(id) on delete cascade,
  trophy_id uuid not null references public.trophies(id) on delete cascade,
  obtenu_le timestamptz not null default now(),
  primary key (user_id, trophy_id)
);

-- Un seul trophée par (catégorie, seuil) — sert de cible pour les ON CONFLICT
-- ci-dessous et empêche les doublons si ce script est ré-exécuté.
create unique index if not exists trophies_categorie_seuil_idx on public.trophies (categorie, seuil);

insert into public.trophies (categorie, seuil, libelle) values
  ('defi', 1, 'Premier défi'),
  ('defi', 5, '5 défis relevés'),
  ('defi', 10, '10 défis relevés'),
  ('defi', 20, '20 défis relevés'),
  ('defi', 50, '50 défis relevés'),
  ('defi', 100, '100 défis relevés'),
  ('victoire', 1, 'Première victoire'),
  ('victoire', 5, '5 victoires'),
  ('victoire', 10, '10 victoires'),
  ('victoire', 20, '20 victoires'),
  ('victoire', 50, '50 victoires'),
  ('victoire', 100, '100 victoires'),
  ('creation_tournoi', 1, 'Premier tournoi créé'),
  ('creation_tournoi', 5, '5 tournois créés'),
  ('creation_tournoi', 10, '10 tournois créés'),
  ('creation_tournoi', 20, '20 tournois créés'),
  ('creation_tournoi', 50, '50 tournois créés'),
  ('creation_tournoi', 100, '100 tournois créés'),
  ('participation_tournoi', 1, 'Première participation à un tournoi'),
  ('participation_tournoi', 5, '5 participations à un tournoi'),
  ('participation_tournoi', 10, '10 participations à un tournoi'),
  ('participation_tournoi', 20, '20 participations à un tournoi'),
  ('participation_tournoi', 50, '50 participations à un tournoi'),
  ('participation_tournoi', 100, '100 participations à un tournoi'),
  ('distance', 5, 'Défi longue distance — 5 km'),
  ('distance', 10, 'Défi longue distance — 10 km'),
  ('distance', 50, 'Défi longue distance — 50 km'),
  ('distance', 100, 'Défi longue distance — 100 km'),
  ('distance', 200, 'Défi longue distance — 200 km'),
  ('distance', 500, 'Défi longue distance — 500 km'),
  ('distance', 1000, 'Défi longue distance — 1000 km')
on conflict (categorie, seuil) do nothing;

-- ============================================================
-- ADMINISTRATION
-- ============================================================
create table public.admin_settings (
  cle text primary key,
  valeur jsonb not null,
  description text
);

insert into public.admin_settings (cle, valeur, description) values
  ('max_defis_simultanes_tennis', '3'::jsonb, 'Nombre de défis en attente simultanés autorisés par joueur pour le tennis'),
  ('delai_reponse_defi_heures', '72'::jsonb, 'Délai avant refus automatique d''un défi'),
  ('nb_rappels_avant_validation_auto', '3'::jsonb, 'Nombre de rappels avant validation automatique d''un score non contesté');

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
alter table public.users enable row level security;
alter table public.sport_profiles enable row level security;
alter table public.challenges enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_participants enable row level security;
alter table public.matches enable row level security;
alter table public.user_trophies enable row level security;

-- Lecture publique du classement (pseudo + elo uniquement, via une vue dédiée — cf. iteration 2)
create policy "Les utilisateurs peuvent lire leur propre profil complet"
  on public.users for select
  using (auth.uid() = id);

create policy "Un utilisateur peut modifier son propre profil"
  on public.users for update
  using (auth.uid() = id);

create policy "Sport profiles lisibles publiquement (classement public)"
  on public.sport_profiles for select
  using (true);

create policy "Un utilisateur gère ses propres défis (envoyés ou reçus)"
  on public.challenges for select
  using (auth.uid() = challenger_id or auth.uid() = opponent_id);

create policy "Un utilisateur peut créer un défi en tant que challenger"
  on public.challenges for insert
  with check (auth.uid() = challenger_id);

create policy "Un utilisateur gère le statut de ses propres défis"
  on public.challenges for update
  using (auth.uid() = challenger_id or auth.uid() = opponent_id)
  with check (auth.uid() = challenger_id or auth.uid() = opponent_id);

create policy "Tournois lisibles publiquement"
  on public.tournaments for select
  using (true);

create policy "Un utilisateur crée un tournoi en tant qu'organisateur"
  on public.tournaments for insert
  with check (auth.uid() = organisateur_id);

create policy "L'organisateur modifie son tournoi"
  on public.tournaments for update
  using (auth.uid() = organisateur_id)
  with check (auth.uid() = organisateur_id);

create policy "Inscriptions aux tournois lisibles publiquement"
  on public.tournament_participants for select
  using (true);

create policy "Un utilisateur s'inscrit lui-même à un tournoi"
  on public.tournament_participants for insert
  with check (auth.uid() = user_id);

create policy "Un utilisateur modifie sa propre inscription"
  on public.tournament_participants for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Rencontres lisibles publiquement"
  on public.matches for select
  using (true);

create policy "Les deux joueurs d'un match peuvent le créer"
  on public.matches for insert
  with check (auth.uid() = joueur1_id or auth.uid() = joueur2_id);

create policy "Les deux joueurs d'un match gèrent le score et le statut"
  on public.matches for update
  using (auth.uid() = joueur1_id or auth.uid() = joueur2_id)
  with check (auth.uid() = joueur1_id or auth.uid() = joueur2_id);

create policy "Un utilisateur crée son propre profil sportif"
  on public.sport_profiles for insert
  with check (auth.uid() = user_id);

create policy "Un utilisateur modifie son propre profil sportif"
  on public.sport_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
  -- Note : la mise à jour de l'ELO après un match se fait via la fonction
  -- apply_elo_update() (security definer, cf. plus bas), car un match modifie
  -- le profil sportif des DEUX joueurs alors qu'une seule session est active.

create policy "Trophées débloqués lisibles publiquement"
  on public.user_trophies for select
  using (true);

-- Historique ELO, catalogue de trophées, réglages admin et barème fédéral :
-- lecture publique/authentifiée, écriture réservée au backend (RPC security
-- definer ou back-office à venir) — pas de policy insert/update/delete ici.
alter table public.elo_history enable row level security;
alter table public.trophies enable row level security;
alter table public.admin_settings enable row level security;
alter table public.federal_ranking_elo_mapping enable row level security;

create policy "Historique ELO lisible publiquement"
  on public.elo_history for select
  using (true);

create policy "Catalogue de trophées lisible publiquement"
  on public.trophies for select
  using (true);

create policy "Réglages admin lisibles par les utilisateurs connectés"
  on public.admin_settings for select
  to authenticated
  using (true);

create policy "Barème fédéral lisible publiquement"
  on public.federal_ranking_elo_mapping for select
  using (true);

-- ============================================================
-- CRÉATION AUTOMATIQUE DU PROFIL UTILISATEUR (public.users) À L'INSCRIPTION
-- ============================================================
-- Sans ce trigger, aucune ligne n'est jamais créée dans public.users après
-- l'authentification OAuth (Google/Facebook/X), ce qui bloque tout le reste
-- de l'application (profil, défis, tournois dépendent tous de public.users).
-- Le suffixe (fragment de l'id) ne s'applique qu'au repli (aucun user_name
-- fourni, ex: OAuth sans nom d'utilisateur) — quand un pseudo est choisi
-- explicitement (email/mot de passe, vérifié par pseudo_disponible ; ou OAuth
-- avec user_name), il est stocké tel quel.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo text;
begin
  if new.raw_user_meta_data->>'user_name' is not null then
    v_pseudo := new.raw_user_meta_data->>'user_name';
  else
    v_pseudo := split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 6);
  end if;

  insert into public.users (id, pseudo, email)
  values (new.id, v_pseudo, new.email)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- MISE À JOUR SÉCURISÉE DE L'ELO APRÈS UN MATCH
-- ============================================================
-- Appelée deux fois (une par joueur) par applyEloAndClose() dans
-- src/lib/matches.ts. security definer car la session active n'est que celle
-- d'UN des deux joueurs, alors que les DEUX profils sportifs doivent être mis
-- à jour ; la fonction vérifie elle-même que l'appelant fait bien partie du
-- match et que le profil sportif ciblé appartient à l'un des deux joueurs.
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

  if auth.uid() <> v_match.joueur1_id and auth.uid() <> v_match.joueur2_id then
    raise exception 'Non autorisé';
  end if;

  select * into v_profile from public.sport_profiles where id = p_sport_profile_id;
  if v_profile is null or (v_profile.user_id <> v_match.joueur1_id and v_profile.user_id <> v_match.joueur2_id) then
    raise exception 'Profil sportif hors de ce match';
  end if;

  update public.sport_profiles
    set elo_rating = p_new_elo, nb_matchs_joues = p_nb_matchs_joues
    where id = p_sport_profile_id;

  insert into public.elo_history (sport_profile_id, elo_rating, match_id)
    values (p_sport_profile_id, p_new_elo, p_match_id);
end;
$$;

-- ============================================================
-- DISPONIBILITÉ D'UN PSEUDO (inscription par email/mot de passe)
-- ============================================================
-- L'inscription par email/mot de passe (supabase.auth.signUp()) déclenche le
-- même trigger handle_new_user() que l'OAuth, avec le pseudo choisi par
-- l'utilisateur transmis en métadonnée (user_name) et inséré tel quel dans
-- public.users, dont la colonne pseudo est unique — une collision ferait
-- échouer tout le trigger avec une erreur Postgres peu claire côté client.
-- public.users n'étant pas lisible publiquement (RLS : seul auth.uid() = id),
-- le client ne peut pas vérifier la disponibilité par une simple lecture ;
-- security definer ici pour le même motif que apply_elo_update ci-dessus
-- (accès cross-utilisateur contrôlé), sans rien exposer d'autre qu'un booléen.
create or replace function public.pseudo_disponible(p_pseudo text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select not exists (select 1 from public.users where pseudo = p_pseudo);
$$;

-- ============================================================
-- GAMIFICATION — CALCUL ET ATTRIBUTION DES TROPHÉES
-- ============================================================
-- Recalcule les compteurs d'un joueur (défis relevés, victoires, tournois
-- créés, participations, distance max d'un défi complété) et lui attribue
-- tout trophée dont le seuil est désormais atteint. Idempotent : ré-appeler
-- cette fonction n'accorde jamais deux fois le même trophée (ON CONFLICT).
-- security definer car un match/tournoi implique deux joueurs alors que la
-- session active n'est que celle de l'un des deux (même contrainte que pour
-- apply_elo_update ci-dessus). Pas de vérification auth.uid() ici : contrairement
-- à apply_elo_update qui modifie un classement compétitif, cette fonction ne fait
-- que recalculer des compteurs à partir des données réelles et n'attribue jamais
-- un trophée non mérité — elle est donc sans risque à appeler pour n'importe quel
-- utilisateur (y compris depuis le SQL Editor, sans session, pour un backfill).
create or replace function public.check_and_award_trophies(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nb_defis integer;
  v_nb_victoires integer;
  v_nb_tournois_crees integer;
  v_nb_participations integer;
  v_distance_max numeric;
begin
  select count(*) into v_nb_defis
    from public.matches m
    where m.challenge_id is not null
      and m.statut in ('valide', 'valide_auto')
      and (m.joueur1_id = p_user_id or m.joueur2_id = p_user_id);

  select count(*) into v_nb_victoires
    from public.matches m
    where m.vainqueur_id = p_user_id
      and m.statut in ('valide', 'valide_auto');

  select count(*) into v_nb_tournois_crees
    from public.tournaments t
    where t.organisateur_id = p_user_id;

  select count(*) into v_nb_participations
    from public.tournament_participants tp
    where tp.user_id = p_user_id;

  select max(c.distance_km) into v_distance_max
    from public.challenges c
    join public.matches m on m.challenge_id = c.id
    where m.statut in ('valide', 'valide_auto')
      and (c.challenger_id = p_user_id or c.opponent_id = p_user_id);

  insert into public.user_trophies (user_id, trophy_id)
    select p_user_id, tr.id
    from public.trophies tr
    where (tr.categorie = 'defi' and tr.seuil <= coalesce(v_nb_defis, 0))
       or (tr.categorie = 'victoire' and tr.seuil <= coalesce(v_nb_victoires, 0))
       or (tr.categorie = 'creation_tournoi' and tr.seuil <= coalesce(v_nb_tournois_crees, 0))
       or (tr.categorie = 'participation_tournoi' and tr.seuil <= coalesce(v_nb_participations, 0))
       or (tr.categorie = 'distance' and tr.seuil <= coalesce(v_distance_max, 0))
  on conflict (user_id, trophy_id) do nothing;
end;
$$;
