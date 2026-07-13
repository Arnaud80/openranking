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
-- ROW LEVEL SECURITY (activation — policies détaillées à affiner en itération suivante)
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
