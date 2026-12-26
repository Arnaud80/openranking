-- Openranking — Schéma MVP (tennis uniquement)
-- À exécuter dans l'éditeur SQL de Supabase (ou via `supabase db push`)

-- ============================================================
-- EXTENSIONS
-- ============================================================
create extension if not exists "uuid-ossp";

-- ============================================================
-- CLUBS — catalogue interne, rempli par les joueurs (migration 034).
-- Pas de répertoire externe. Une fiche survit à la suppression du compte
-- qui l'a créée (users.club_id on delete set null). Coordonnées = centroïde
-- de commune, service-role seulement. Aucune policy : la recherche passe
-- par une Server Action.
-- ============================================================
create table public.clubs (
  id uuid primary key default uuid_generate_v4(),
  nom text not null,
  nom_normalise text not null,
  code_postal text,
  commune text not null,
  code_commune text,
  latitude double precision not null,
  longitude double precision not null,
  created_at timestamptz not null default now(),
  constraint clubs_nom_non_vide check (char_length(btrim(nom)) between 1 and 80),
  constraint clubs_nom_normalise_non_vide check (
    char_length(nom_normalise) between 1 and 80
    and nom_normalise = lower(nom_normalise)
    and nom_normalise = btrim(nom_normalise)
  ),
  constraint clubs_code_postal check (code_postal ~ '^[0-9]{5}$'),
  constraint clubs_commune_non_vide check (char_length(btrim(commune)) between 1 and 120),
  constraint clubs_code_commune check (
    code_commune is null or code_commune ~ '^[0-9][0-9ABab][0-9]{3}$'
  ),
  constraint clubs_coordonnees check (
    latitude between -25 and 52
    and longitude between -65 and 56
    and not (latitude = 0 and longitude = 0)
  ),
  constraint clubs_identite unique (nom_normalise, code_postal, commune)
);

create unique index clubs_identite_sans_cp on public.clubs
  (nom_normalise, (coalesce(code_commune, commune))) where code_postal is null;

-- ============================================================
-- COMMUNES — copie locale du référentiel public (migration 047).
-- Remplie par scripts/importer-communes-geo.mjs, pas à l'inscription.
-- communes_geo_etat.prete passe à vrai seulement quand l'import est fini :
-- tant que c'est faux, la saisie d'un code postal appelle geo.api.gouv.fr.
-- Aucune policy : lecture et écriture réservées au service-role.
-- ============================================================
create or replace function public.codes_postaux_valides(codes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select codes is not null
    and cardinality(codes) >= 1
    and not exists (
      select 1
      from unnest(codes) as cp
      where cp !~ '^[0-9]{5}$'
    );
$$;

revoke all on function public.codes_postaux_valides(text[]) from public, anon, authenticated;
grant execute on function public.codes_postaux_valides(text[]) to service_role;

create table public.communes_geo (
  code text primary key,
  nom text not null,
  codes_postaux text[] not null,
  latitude double precision not null,
  longitude double precision not null,
  constraint communes_geo_code check (code ~ '^[0-9][0-9ABab][0-9]{3}$'),
  constraint communes_geo_nom check (char_length(btrim(nom)) between 1 and 200),
  constraint communes_geo_codes_postaux check (public.codes_postaux_valides(codes_postaux)),
  constraint communes_geo_coordonnees check (
    latitude between -25 and 52
    and longitude between -65 and 56
    and not (latitude = 0 and longitude = 0)
  )
);

create index communes_geo_codes_postaux_idx on public.communes_geo using gin (codes_postaux);

create table public.communes_geo_etat (
  id integer primary key check (id = 1),
  prete boolean not null default false
);

insert into public.communes_geo_etat (id, prete) values (1, false);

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
  whatsapp text,
  facebook text,
  contact_prefere text
    check (contact_prefere is null or contact_prefere in ('email', 'telephone', 'whatsapp', 'facebook')),
  club text, -- nom public du club (copie du catalogue, ou texte hérité sans ancre)
  -- Lieu de jeu (migrations 033 et 034). Facultatif. ancre_geo null = pas de distance.
  -- club_id : fiche du catalogue ; null pour un domicile ou un texte hérité.
  -- 'domicile' : code postal du domicile, club et club_id null, seule la commune est publique.
  -- latitude/longitude : centroïde de la commune (copie locale de geo.api.gouv.fr), réservées
  -- au service-role par trg_protege_user. Jamais renvoyées par une RPC publique.
  club_id uuid references public.clubs(id) on delete set null,
  ancre_geo text check (ancre_geo is null or ancre_geo in ('club', 'domicile')),
  code_postal text,
  commune text,
  latitude double precision,
  longitude double precision,
  numero_licence text,
  classement_federal text, -- ex: "15/1", "NC" pour la FFT
  avatar_url text, -- URL externe (OAuth) ou du bucket Storage "avatars" (upload) — cf. AGENTS.md
  avatar_source text check (avatar_source is null or avatar_source in ('google', 'facebook', 'twitter', 'x', 'upload')),
  sexe text check (sexe is null or sexe in ('F', 'M')), -- nullable en base, "obligatoire" appliqué côté app, cf. AGENTS.md
  preference_mixite text not null default 'peu_importe' check (preference_mixite in ('peu_importe', 'non_mixte')),
  visibilite jsonb not null default '{"nom": "amis", "telephone": "prive", "email": "prive"}'::jsonb, -- scaffold non utilisé côté code, cf. AGENTS.md
  is_blocked boolean not null default false,
  blocked_message text,
  is_deleted boolean not null default false, -- suppression de compte = anonymisation en place, jamais un DELETE (cf. src/lib/account.ts)
  deleted_at timestamptz,
  -- Email « plus dans le classement » déjà envoyé. Null = pas encore notifié.
  -- Le retour au classement se fait tout seul dès qu'un match est validé.
  classement_sortie_notifiee_at timestamptz,
  -- Consentement à la communauté WhatsApp (issue #285) : case décochée par
  -- défaut, modifiable par le joueur. Le tampon d'envoi est réservé au
  -- service-role par trg_protege_user, comme classement_sortie_notifiee_at.
  optin_whatsapp_communaute boolean not null default false,
  optin_whatsapp_invite_envoye_at timestamptz,
  created_at timestamptz not null default now(),
  constraint users_ancre_geo_coherente check (
    (
      ancre_geo is null
      and code_postal is null
      and commune is null
      and latitude is null
      and longitude is null
      and club_id is null
    )
    or (
      ancre_geo = 'club'
      and club is not null
      and btrim(club) <> ''
      and club_id is not null
      and (code_postal is null or code_postal ~ '^[0-9]{5}$')
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
    )
    or (
      ancre_geo = 'domicile'
      and club is null
      and club_id is null
      and code_postal ~ '^[0-9]{5}$'
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
    )
  )
);

create index users_club_id_idx on public.users (club_id);

-- ============================================================
-- SPORT PROFILES — un par sport pratiqué (MVP = tennis uniquement)
-- ============================================================
create table public.sport_profiles (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.users(id) on delete cascade,
  sport text not null default 'tennis' check (sport in ('tennis', 'badminton', 'ping_pong')),
  elo_rating numeric not null default 1100, -- classement fédéral non déclaré/reconnu ≈ "30/4" (cf. handle_new_user)
  elo_k_factor numeric not null default 32, -- transparent, affiché publiquement
  nb_matchs_joues integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, sport)
);

-- Tri du classement public (elo desc, user_id) pour le sport tennis.
create index sport_profiles_tennis_classement_idx
  on public.sport_profiles (elo_rating desc, user_id)
  where sport = 'tennis';

-- Historique ELO pour le graphique de progression
create table public.elo_history (
  id uuid primary key default uuid_generate_v4(),
  sport_profile_id uuid not null references public.sport_profiles(id) on delete cascade,
  elo_rating numeric not null,
  -- Cote du profil juste avant ce match. Posée par apply_elo_update pour que
  -- le delta du classement existe dès le premier match validé (migration 029).
  elo_avant numeric,
  match_id uuid, -- référence logique vers matches.id (pas de FK stricte pour permettre litige/annulation)
  recorded_at timestamptz not null default now()
);

-- Derniers points d'un profil (delta du classement, courbe d'accueil).
create index elo_history_profile_recorded_idx
  on public.elo_history (sport_profile_id, recorded_at desc, id desc);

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
  opponent_id uuid references public.users(id) on delete cascade, -- null tant qu'un non-inscrit n'a pas réclamé le jeton (cf. invitations + claim_invitation)
  sport text not null default 'tennis',
  statut text not null default 'pending' check (statut in ('pending', 'accepted', 'refused', 'expired', 'cancelled')),
  distance_km numeric,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '72 hours'),
  match_id uuid, -- rempli une fois le défi accepté et le match créé
  -- Message personnel facultatif du challenger, repris dans l'email de
  -- notification et affiché avec le défi (cf. migration 021). Longueur
  -- bornée en base : la RLS ne fait pas de granularité colonne, c'est le
  -- seul garde-fou contre une écriture directe via PostgREST.
  message text check (message is null or char_length(message) <= 500),
  -- Email saisi pour inviter un non-inscrit (null pour un défi classique ou un lien sans email).
  invited_email text,
  constraint challenges_opponent_or_pending check (
    opponent_id is not null
    or statut in ('pending', 'cancelled', 'expired')
  )
);

create unique index challenges_unique_pending_email on public.challenges (challenger_id, invited_email)
  where statut = 'pending' and invited_email is not null;

-- Dernière demande de défi (classement des comptes sans match) : égalité sur
-- l'acteur, puis borne sur la date. Couvre aussi les clés étrangères.
create index challenges_challenger_created_idx on public.challenges (challenger_id, created_at);
create index challenges_opponent_created_idx on public.challenges (opponent_id, created_at);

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
  date_limite_inscription date, -- dernier jour où les inscriptions sont prises en compte (inclus) ; passé cette date, le tirage (poules/tableau) est généré automatiquement, cf. autoGenerateIfDeadlinePassed dans src/lib/tournaments.ts
  max_participants integer,
  pool_size integer check (pool_size is null or pool_size between 3 and 5), -- taille de poule choisie (format 'poule' uniquement)
  mixite text not null default 'mixte' check (mixite in ('mixte', 'masculin', 'feminin')), -- fixé à la création, non modifiable ensuite — cf. AGENTS.md
  format_jeu text not null default 'deux_sets_gagnants' check (format_jeu in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break')), -- format de score des matchs du tournoi (2 sets gagnants classiques, ou avec super tie-break en 10 points au 3e set) ; fixé à la création, non modifiable ensuite — même posture que mixite, cf. AGENTS.md et src/lib/score.ts
  phase_finale boolean not null default true, -- tournoi en poules : tableau à élimination directe après les poules ; défaut à la création, modifiable tant que les poules ne sont pas terminées (migrations 040 et 042)
  lien_invitation text unique default uuid_generate_v4()::text, -- token du lien d'inscription partageable (/tournaments/join/[token])
  inscriptions_ouvertes boolean not null default true,
  -- Lieu de rattachement (migration 035). Public : club ou ville, pas un domicile.
  -- Pas de latitude : la table est lisible par tous, on ne publie pas de point.
  -- Écrit uniquement par le service-role (trg_protege_lieu_tournoi).
  lieu_ancre text check (lieu_ancre is null or lieu_ancre in ('club', 'commune')),
  club_id uuid references public.clubs(id),
  lieu_club text,
  commune text,
  code_postal text,
  created_at timestamptz not null default now(),
  constraint tournaments_lieu_coherent check (
    (
      lieu_ancre is null
      and club_id is null
      and lieu_club is null
      and commune is null
      and code_postal is null
    )
    or (
      lieu_ancre = 'club'
      and club_id is not null
      and lieu_club is not null
      and btrim(lieu_club) <> ''
      and commune is not null
      and btrim(commune) <> ''
      and (code_postal is null or code_postal ~ '^[0-9]{5}$')
    )
    or (
      lieu_ancre = 'commune'
      and club_id is null
      and lieu_club is null
      and commune is not null
      and btrim(commune) <> ''
      and code_postal ~ '^[0-9]{5}$'
    )
  ),
  constraint tournaments_phase_finale_poule check (phase_finale = false or format = 'poule')
);

create index tournaments_club_id_idx on public.tournaments (club_id) where club_id is not null;
create index tournaments_organisateur_id_idx on public.tournaments (organisateur_id);

-- Poules d'un tournoi au format 'poule' — une ligne par poule, référencée par
-- tournament_participants.pool_id et matches.pool_id.
create table public.tournament_pools (
  id uuid primary key default uuid_generate_v4(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  nom text not null,
  ordre integer not null default 0
);

create index tournament_pools_tournament_id_idx on public.tournament_pools (tournament_id);

create table public.tournament_participants (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  statut text not null default 'inscrit' check (statut in ('invite', 'inscrit', 'retire')),
  pool_id uuid references public.tournament_pools(id) on delete set null,
  bracket_position integer, -- position dans le tableau à élimination directe (0-indexée, échelle de la dimension du tableau)
  tete_de_serie boolean not null default false,
  classement_poule integer, -- rang final dans la poule (1 = vainqueur), écrit une seule fois par cloturer_poule_si_terminee quand tous les matchs de la poule sont terminés ; null tant que la poule est en cours
  joined_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- La clé primaire commence par tournament_id. Les « mes tournois » filtrent
-- par user_id seul.
create index tournament_participants_user_id_idx on public.tournament_participants (user_id);

-- Invitations à un tournoi privé : par sélection d'un joueur déjà inscrit sur
-- openRanking, par email (joueur non encore inscrit, invité via l'API admin
-- Supabase Auth), ou par lien partageable (tournaments.lien_invitation — pas
-- de ligne créée à l'avance pour ce canal, rien à cibler tant que personne ne
-- l'a utilisé).
create table public.tournament_invites (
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

create unique index tournament_invites_unique_user on public.tournament_invites
  (tournament_id, invited_user_id) where channel = 'joueur' and invited_user_id is not null;
create unique index tournament_invites_unique_email on public.tournament_invites
  (tournament_id, invited_email) where channel = 'email';
create index tournament_invites_tournament_id_idx on public.tournament_invites (tournament_id);

-- Invitations d'un non-inscrit (défi, email de tournoi, ou proposition de
-- score d'un match déjà joué) : jeton opaque, landing /i/[token]. Le lien
-- réutilisable de tournoi reste tournaments.lien_invitation — pas de ligne
-- ici pour ce canal.
create table public.invitations (
  id uuid primary key default uuid_generate_v4(),
  token text unique not null default uuid_generate_v4()::text,
  kind text not null check (kind in ('challenge', 'tournament', 'match')),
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

create unique index invitations_unique_pending_challenge
  on public.invitations (resource_id)
  where kind = 'challenge' and statut = 'en_attente';
create unique index invitations_unique_pending_tournament_email
  on public.invitations (resource_id, invited_email)
  where kind = 'tournament' and statut = 'en_attente' and invited_email is not null;
create unique index invitations_unique_pending_match
  on public.invitations (resource_id)
  where kind = 'match' and statut = 'en_attente';
create index invitations_auteur_kind_pending_idx
  on public.invitations (created_by_id, kind)
  where statut = 'en_attente';

-- Navigateurs abonnés aux notifications du téléphone (migration 032).
-- Une ligne par appareil. Écriture applicative via le client service-role.
create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_https check (
    endpoint like 'https://%' and char_length(endpoint) <= 2000
  ),
  constraint push_subscriptions_p256dh_longueur check (char_length(p256dh) between 16 and 200),
  constraint push_subscriptions_auth_longueur check (char_length(auth) between 8 and 200)
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- ============================================================
-- MATCHES (défis directs et matchs de tournoi)
-- ============================================================
create table public.matches (
  id uuid primary key default uuid_generate_v4(),
  tournament_id uuid references public.tournaments(id) on delete set null,
  challenge_id uuid references public.challenges(id) on delete set null,
  pool_id uuid references public.tournament_pools(id) on delete set null,
  round integer, -- tour du tableau à élimination directe (1, 2, 3...) ; null pour un match de poule ou hors tournoi
  bracket_position integer, -- position du match au sein de son tour (0-indexée)
  joueur1_id uuid not null references public.users(id) on delete cascade,
  joueur2_id uuid not null references public.users(id) on delete cascade,
  score_propose text, -- ex: "6-4 3-6 10-7"
  propose_par_id uuid references public.users(id),
  vainqueur_id uuid references public.users(id), -- rempli à la validation du score, sert au calcul des trophées "victoire"
  statut text not null default 'en_attente' check (
    statut in ('en_attente', 'valide_auto', 'valide', 'contre_proposition', 'litige', 'annule')
  ),
  nb_rappels_envoyes integer not null default 0,
  abandon_par_id uuid references public.users(id), -- renseigné si le match s'est terminé par abandon : l'autre joueur est vainqueur quel que soit score_propose
  date_jouee date, -- date réelle de la rencontre, saisie avec le score (cf. migration 023) ; distincte de updated_at, qui reflète la date de validation, pas celle du match
  message_score text check (message_score is null or char_length(message_score) <= 300), -- petit mot personnel facultatif joint à la saisie du score, repris dans l'email de notification (cf. migration 023)
  format_jeu text check (format_jeu is null or format_jeu in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break')), -- hors tournoi : choisi à la 1ère saisie. Tournoi : null = format du tournoi ; super tie-break = 3e set joué ainsi sur un tournoi classique — cf. migrations 025 et 043
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- « Mes matchs » filtre par joueur (OR sur les deux colonnes) : deux index,
-- Postgres les combine. Les clés de tournoi et de défi ne sont posées que
-- quand elles existent.
create index matches_joueur1_id_idx on public.matches (joueur1_id);
create index matches_joueur2_id_idx on public.matches (joueur2_id);
create index matches_tournament_id_idx on public.matches (tournament_id) where tournament_id is not null;
create index matches_challenge_id_idx on public.matches (challenge_id) where challenge_id is not null;
create index matches_vainqueur_id_idx on public.matches (vainqueur_id) where vainqueur_id is not null;

-- Proposition de score envoyée à un non-inscrit (invitations.kind=match).
-- Pas de ligne matches tant que B n'a pas réclamé le jeton : joueur2_id
-- reste NOT NULL sur matches.
create table public.match_proposals (
  id uuid primary key default uuid_generate_v4(),
  auteur_id uuid not null references public.users(id) on delete cascade,
  invited_email text not null,
  score_propose text not null, -- ordre de stockage A = joueur1, comme matches.score_propose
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

create unique index match_proposals_unique_pending_email
  on public.match_proposals (auteur_id, invited_email)
  where statut = 'en_attente';
create index match_proposals_auteur_id_idx on public.match_proposals (auteur_id);
create index match_proposals_match_id_idx on public.match_proposals (match_id);
create index match_proposals_expires_pending_idx
  on public.match_proposals (expires_at)
  where statut = 'en_attente';

-- ============================================================
-- TROPHÉES
-- ============================================================
create table public.trophies (
  id uuid primary key default uuid_generate_v4(),
  categorie text not null check (categorie in ('defi', 'victoire', 'creation_tournoi', 'participation_tournoi', 'distance',
                                               'victoire_poule', 'podium_poule')),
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
  ('distance', 1000, 'Défi longue distance — 1000 km'),
  ('victoire_poule', 1, 'Première victoire de poule'),
  ('victoire_poule', 5, '5 victoires de poule'),
  ('victoire_poule', 10, '10 victoires de poule'),
  ('victoire_poule', 20, '20 victoires de poule'),
  ('victoire_poule', 50, '50 victoires de poule'),
  ('victoire_poule', 100, '100 victoires de poule'),
  ('podium_poule', 1, 'Premier podium de poule'),
  ('podium_poule', 5, '5 podiums de poule'),
  ('podium_poule', 10, '10 podiums de poule'),
  ('podium_poule', 20, '20 podiums de poule'),
  ('podium_poule', 50, '50 podiums de poule'),
  ('podium_poule', 100, '100 podiums de poule')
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
  ('delai_reponse_defi_non_inscrit_heures', '168'::jsonb, 'Délai (en heures) avant expiration d''un défi envoyé à un joueur non encore inscrit (email ou lien). 168 h = 7 jours.'),
  ('delai_validation_score_heures', '72'::jsonb, 'Délai (en heures) sans réaction avant validation automatique d''un score non contesté'),
  ('delai_premier_score_heures', '720'::jsonb, 'Délai (en heures) après acceptation d''un défi sans qu''aucun score ne soit saisi, avant annulation automatique du match'),
  ('delai_sans_match_mois', '3'::jsonb, 'Mois sans match validé et sans demande de défi (envoyée ou reçue) avant de sortir du classement public, et mois après la date de fin d''un tournoi sans match joué avant sa suppression.'),
  ('lien_communaute_whatsapp', '"https://chat.whatsapp.com/C2FQ8LgLpvZ5IzuBVwQqH9"'::jsonb, 'Lien d''invitation à la communauté WhatsApp Openranking (issue #285). Envoyé par email à l''activation de l''opt-in et affiché sur /profile aux seuls joueurs ayant consenti.');

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
alter table public.users enable row level security;
alter table public.sport_profiles enable row level security;
alter table public.challenges enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_participants enable row level security;
alter table public.tournament_pools enable row level security;
alter table public.tournament_invites enable row level security;
alter table public.invitations enable row level security;

revoke all on table public.invitations from anon, public;
grant select, insert, update on table public.invitations to authenticated;
grant all on table public.invitations to service_role;
alter table public.match_proposals enable row level security;
revoke all on table public.match_proposals from anon, public;
grant select, insert, update on table public.match_proposals to authenticated;
grant all on table public.match_proposals to service_role;
alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;
revoke all on table public.push_subscriptions from anon, public;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
grant all on table public.push_subscriptions to service_role;
grant usage, select on sequence public.push_subscriptions_id_seq to authenticated, service_role;
alter table public.clubs enable row level security;
alter table public.clubs force row level security;
revoke all on table public.clubs from anon, authenticated, public;
grant all on table public.clubs to service_role;
alter table public.communes_geo enable row level security;
alter table public.communes_geo force row level security;
revoke all on table public.communes_geo from anon, authenticated, public;
grant all on table public.communes_geo to service_role;
alter table public.communes_geo_etat enable row level security;
alter table public.communes_geo_etat force row level security;
revoke all on table public.communes_geo_etat from anon, authenticated, public;
grant all on table public.communes_geo_etat to service_role;
alter table public.matches enable row level security;
alter table public.user_trophies enable row level security;

-- Lecture publique du classement (pseudo + elo uniquement, via une vue dédiée — cf. iteration 2)
create policy "Un joueur gère ses abonnements de notification"
  on public.push_subscriptions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Les utilisateurs peuvent lire leur propre profil complet"
  on public.users for select
  using (auth.uid() = id);

create policy "Un utilisateur peut modifier son propre profil"
  on public.users for update
  using (auth.uid() = id)
  with check (auth.uid() = id);
  -- Colonnes sensibles (id, is_deleted/deleted_at, is_blocked/blocked_message,
  -- classement_sortie_notifiee_at, lieu de jeu) protégées en plus par le trigger
  -- trg_protege_user (cf. plus bas).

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

create policy "L'auteur et le réclamant lisent l'invitation"
  on public.invitations for select
  to authenticated
  using (auth.uid() = created_by_id or auth.uid() = claimed_by_id);

create policy "L'auteur crée son invitation"
  on public.invitations for insert
  to authenticated
  with check (auth.uid() = created_by_id);

create policy "L'auteur annule son invitation en attente"
  on public.invitations for update
  to authenticated
  using (auth.uid() = created_by_id and statut = 'en_attente')
  with check (auth.uid() = created_by_id and statut = 'annulee' and claimed_by_id is null);

create policy "L'auteur lit ses propositions de match"
  on public.match_proposals for select
  to authenticated
  using (auth.uid() = auteur_id);

create policy "L'auteur crée sa proposition de match"
  on public.match_proposals for insert
  to authenticated
  with check (auth.uid() = auteur_id);

create policy "L'auteur annule sa proposition en attente"
  on public.match_proposals for update
  to authenticated
  using (auth.uid() = auteur_id and statut = 'en_attente')
  with check (auth.uid() = auteur_id and statut = 'annulee' and match_id is null);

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

-- INSERT encadré (cf. migration 019, failles H3/H7) : uniquement pour soi, et
-- seulement si le tournoi est ouvert et accepte encore les inscriptions, OU si
-- on en est l'organisateur, OU si on y est réellement invité (ligne
-- tournament_invites par user_id ou par email). Le canal "lien partageable"
-- passe par join_via_lien (security definer, cf. plus bas).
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

create policy "Un utilisateur modifie sa propre inscription"
  on public.tournament_participants for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
  -- Note : inviter un tiers, le retirer, ou générer les poules/le tableau
  -- passe par des fonctions security definer (cf. plus bas) — la policy
  -- self-service ci-dessus ne permet d'agir que sur sa propre ligne. Le tirage
  -- (pool_id/bracket_position/tete_de_serie) est en plus protégé par le trigger
  -- trg_protege_seeding_participant (cf. plus bas).

create policy "Poules lisibles publiquement"
  on public.tournament_pools for select using (true);
  -- Pas de policy insert/update/delete : écriture réservée à
  -- generate_tournament_matches() (security definer, cf. plus bas), même
  -- logique que elo_history/trophies.

-- Un invité par email n'a pas encore invited_user_id renseigné tant qu'il n'a
-- pas de compte openRanking (cf. confirmRegistration dans
-- src/lib/tournaments.ts, qui doit pouvoir LIRE puis RÉCLAMER cette ligne dès
-- sa première connexion) — d'où la clause supplémentaire de correspondance
-- par email, qui ne s'applique qu'aux invitations non encore réclamées.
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

create policy "L'organisateur crée des invitations pour son tournoi"
  on public.tournament_invites for insert
  with check (
    exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
  );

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

create policy "L'organisateur supprime une invitation de son tournoi"
  on public.tournament_invites for delete
  using (
    exists (select 1 from public.tournaments t where t.id = tournament_id and t.organisateur_id = auth.uid())
  );

create policy "Rencontres lisibles publiquement"
  on public.matches for select
  using (true);

create policy "Les deux joueurs d'un match peuvent le créer"
  on public.matches for insert
  with check (auth.uid() = joueur1_id or auth.uid() = joueur2_id);

create policy "Les deux joueurs ou l'organisateur du tournoi gèrent le score et le statut"
  on public.matches for update
  using (
    auth.uid() = joueur1_id or auth.uid() = joueur2_id
    or exists (select 1 from public.tournaments t where t.id = matches.tournament_id and t.organisateur_id = auth.uid())
  )
  with check (
    auth.uid() = joueur1_id or auth.uid() = joueur2_id
    or exists (select 1 from public.tournaments t where t.id = matches.tournament_id and t.organisateur_id = auth.uid())
  );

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

-- Derniers points de chaque profil (delta = 2, courbe d'accueil = 24 matchs).
-- security invoker : elo_history est déjà lisible par tous, la fonction ne
-- fait que borner le volume. Plafond 500 profils / 24 points.
create or replace function public.derniers_points_elo(p_profile_ids uuid[], p_limite integer default 2)
returns table (
  sport_profile_id uuid,
  elo_rating numeric,
  elo_avant numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  select h.sport_profile_id, h.elo_rating, h.elo_avant
  from (
    select
      eh.sport_profile_id,
      eh.elo_rating,
      eh.elo_avant,
      row_number() over (
        partition by eh.sport_profile_id
        order by eh.recorded_at desc, eh.id desc
      ) as n
    from public.elo_history eh
    where cardinality(p_profile_ids) <= 500
      and eh.sport_profile_id = any (p_profile_ids)
  ) h
  where h.n <= least(greatest(coalesce(p_limite, 2), 1), 24)
  order by h.sport_profile_id, h.n desc;
$$;

revoke all on function public.derniers_points_elo(uuid[], integer) from public;
grant execute on function public.derniers_points_elo(uuid[], integer) to anon, authenticated, service_role;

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
-- Le pseudo est technique (`j_` + uuid sans tirets), unique, jamais choisi
-- ni affiché. L'identité publique est le prénom et le nom : saisis à
-- l'inscription email, ou repris de Google (`given_name` / `family_name`,
-- sinon découpe de `name` / `full_name` au premier espace).
--
-- Crée aussi le sport_profiles (tennis) dès l'inscription, quel que soit le
-- moyen utilisé — auparavant seul un passage par /profile (édition du
-- classement fédéral) créait cette ligne, laissant les comptes OAuth qui n'y
-- allaient jamais sans ELO ("non initialisé" côté UI, et applyEloAndClose
-- plantait avec "Profils sportifs introuvables" au premier match). L'ELO de
-- départ est dérivé de `classement_federal` si fourni dans raw_user_meta_data
-- (cf. le sélecteur de classement fédéral de /signup, src/lib/elo.ts), sinon
-- 1100 (≈ "30/4") : la valeur par défaut quand le classement fédéral n'est
-- pas communiqué, à tenir synchronisée avec ELO_INITIAL_PAR_DEFAUT côté app.
--
-- Récupère aussi les autres champs de profil saisis dès /signup
-- (prénom, nom, téléphone, WhatsApp, Facebook, moyen de contact préféré,
-- numéro de licence). Le prénom et le nom sont obligatoires sur le formulaire
-- email. Google les fournit via given_name / family_name. Le lieu de jeu
-- n'est pas géocodable ici : il se saisit ensuite depuis /profile.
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
  v_complet text;
  v_telephone text;
  v_whatsapp text;
  v_facebook text;
  v_contact_prefere text;
  v_numero_licence text;
  v_avatar_url text;
  v_avatar_source text;
  v_sexe text;
  v_preference_mixite text;
  v_optin_communaute boolean;
begin
  -- Identifiant technique unique. Jamais affiché : l'identité publique est
  -- le prénom et le nom. On ignore user_name, qu'un client pourrait encore envoyer.
  v_pseudo := 'j_' || replace(new.id::text, '-', '');

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

  -- Prénom et nom : formulaire d'inscription, sinon métadonnées Google.
  v_prenom := nullif(btrim(new.raw_user_meta_data->>'prenom'), '');
  v_nom := nullif(btrim(new.raw_user_meta_data->>'nom'), '');
  if v_prenom is null then
    v_prenom := nullif(btrim(new.raw_user_meta_data->>'given_name'), '');
  end if;
  if v_nom is null then
    v_nom := nullif(btrim(new.raw_user_meta_data->>'family_name'), '');
  end if;
  if v_prenom is null or v_nom is null then
    v_complet := nullif(btrim(coalesce(
      new.raw_user_meta_data->>'name',
      new.raw_user_meta_data->>'full_name'
    )), '');
    if v_complet is not null and position(' ' in v_complet) > 1 then
      if v_prenom is null then
        v_prenom := split_part(v_complet, ' ', 1);
      end if;
      if v_nom is null then
        v_nom := nullif(btrim(substr(v_complet, length(split_part(v_complet, ' ', 1)) + 2)), '');
      end if;
    end if;
  end if;
  v_telephone := nullif(new.raw_user_meta_data->>'telephone', '');
  v_whatsapp := case
    when (new.raw_user_meta_data->>'whatsapp_meme_numero')::boolean is true then v_telephone
    else null
  end;
  v_facebook := nullif(new.raw_user_meta_data->>'facebook', '');
  v_contact_prefere := nullif(new.raw_user_meta_data->>'contact_prefere', '');
  v_numero_licence := nullif(new.raw_user_meta_data->>'numero_licence', '');

  -- Genre + préférence de mixité : saisis dès /signup (jamais fournis par
  -- OAuth). "Obligatoire" côté produit est appliqué côté app, pas par une
  -- contrainte NOT NULL ici — cf. la caveat dans AGENTS.md sur ce choix.
  v_sexe := nullif(new.raw_user_meta_data->>'sexe', '');
  v_preference_mixite := coalesce(nullif(new.raw_user_meta_data->>'preference_mixite', ''), 'peu_importe');

  -- Consentement à la communauté WhatsApp (issue #285) : case de /signup,
  -- décochée par défaut. Une comparaison de texte ne lève jamais d'erreur,
  -- contrairement à un cast direct sur une métadonnée forgée.
  v_optin_communaute := coalesce(new.raw_user_meta_data->>'optin_whatsapp_communaute' = 'true', false);

  -- Photo de profil : jamais fournie par /signup (email/mot de passe), donc
  -- ces clés ne sont présentes que pour un compte créé via OAuth. Le nom de
  -- la clé varie selon le fournisseur (avatar_url la plupart du temps,
  -- picture pour certains) — on prend la première présente.
  v_avatar_url := nullif(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'), '');
  if v_avatar_url is not null then
    v_avatar_source := new.raw_app_meta_data->>'provider';
    -- Faille M7 : ne conserver l'avatar de métadonnée que si le provider est
    -- reconnu (OAuth). Un signup email/mot de passe a provider='email', hors du
    -- CHECK de la colonne avatar_source — on ignore alors l'avatar plutôt que
    -- de faire échouer tout le trigger (donc l'inscription) en 500.
    -- `twitter` = ancien OAuth 1.0a ; `x` = OAuth 2.0 actuel.
    if v_avatar_source is null or v_avatar_source not in ('google', 'facebook', 'twitter', 'x') then
      v_avatar_url := null;
      v_avatar_source := null;
    end if;
  end if;

  -- Même garde-fou de cohérence que modifierCoordonnees côté /profile : le
  -- moyen de contact préféré doit pointer vers un champ effectivement
  -- renseigné (email l'est toujours à l'inscription).
  if v_contact_prefere = 'telephone' and v_telephone is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'whatsapp' and v_whatsapp is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'facebook' and v_facebook is null then
    v_contact_prefere := null;
  end if;

  insert into public.users (
    id, pseudo, email, prenom, nom, telephone, whatsapp, facebook, contact_prefere,
    numero_licence, classement_federal, avatar_url, avatar_source, sexe, preference_mixite,
    optin_whatsapp_communaute
  )
  values (
    new.id, v_pseudo, new.email, v_prenom, v_nom, v_telephone, v_whatsapp, v_facebook,
    v_contact_prefere, v_numero_licence, v_classement_federal, v_avatar_url, v_avatar_source,
    v_sexe, v_preference_mixite, v_optin_communaute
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- MISE À JOUR SÉCURISÉE DE L'ELO APRÈS UN MATCH
-- ============================================================
-- Appelée deux fois (une par joueur) par applyEloAndClose() dans
-- src/lib/matches.ts. security definer car la session active n'est que celle
-- d'UN des deux joueurs (ou de l'organisateur du tournoi, cf. saisirScoreOrganisateur
-- — aucun des deux joueurs), alors que les DEUX profils sportifs doivent être
-- mis à jour ; la fonction vérifie elle-même que l'appelant fait bien partie
-- du match (ou est l'organisateur du tournoi auquel il appartient) et que le
-- profil sportif ciblé appartient à l'un des deux joueurs.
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

  -- Garde explicite (cf. migration 019, faille C1) : le batch service-role est
  -- distingué du rôle anon par est_appel_service_role(), plus par le hasard du
  -- NULL. `is distinct from` traite auth.uid() NULL comme "différent".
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

  -- Bornes (faille H1) : défense en profondeur contre un client compromis.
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

  -- Autorise le trigger protege_colonnes_competitives_sport_profile (faille C2).
  perform set_config('app.autoriser_ecriture_elo', 'on', true);

  update public.sport_profiles
    set elo_rating = p_new_elo, nb_matchs_joues = p_nb_matchs_joues
    where id = p_sport_profile_id;

  -- elo_avant est la cote encore en place avant cet update : le delta affiché
  -- (dernier elo_rating − elo_avant) existe dès le premier match.
  insert into public.elo_history (sport_profile_id, elo_rating, elo_avant, match_id)
    values (p_sport_profile_id, p_new_elo, v_profile.elo_rating, p_match_id);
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
-- LECTURE PUBLIQUE DU PSEUDO/NOM (classement, tournois, défis, matchs...)
-- ============================================================
-- Même contrainte que ci-dessus : public.users n'est lisible que par son
-- propriétaire, donc toute jointure imbriquée `users(pseudo, prenom, nom)`
-- sur un AUTRE utilisateur renvoie null (organisateur/participants d'un
-- tournoi vus par un tiers, classement public, adversaires de défis/matchs...).
-- Plutôt que d'ouvrir toute la table en lecture publique (ce qui exposerait
-- numéro de licence, RLS étant le seul rempart réel côté client), cette RPC
-- ne retourne que les colonnes déjà affichées quelque part dans l'app.
-- email/telephone/whatsapp/facebook/contact_prefere sont volontairement
-- gated par auth.uid() : la fonction reste exécutable par le rôle anon
-- (comme pseudo_disponible, appelée avant connexion) car /classement et
-- /tournaments l'appellent sans vérifier l'authentification (navigation
-- publique volontaire) — sans ce garde-fou, les coordonnées de contact
-- seraient scrapables anonymement. is_deleted pilote l'affichage
-- "Joueur supprimé" (voir nomAffiche() dans src/lib/format.ts).
-- Un compte email/mot de passe existe dès l'envoi du formulaire, avant le
-- clic de confirmation. Il reste en base, mais n'est pas lisible publiquement
-- tant que auth.users.email_confirmed_at est vide. Réservé aux fonctions
-- security definer : auth.users n'est pas lisible autrement.
create or replace function public.email_confirme(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from auth.users a
    where a.id = p_user_id
      and a.email_confirmed_at is not null
  );
$$;

revoke all on function public.email_confirme(uuid) from public, anon, authenticated;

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
  is_deleted boolean,
  commune text,
  ancre_geo text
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
    u.is_deleted,
    u.commune,
    u.ancre_geo
  from public.users u
  -- Borne anti-scraping (faille H4) : au plus 200 profils par appel.
  -- commune et ancre_geo sont publics. code_postal, latitude et longitude
  -- ne figurent pas ici (migration 033).
  where u.id = any(p_user_ids[1:200])
    and public.email_confirme(u.id);
$$;

revoke all on function public.get_public_profiles(uuid[]) from public;
grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated, service_role;

-- Distance à vol d'oiseau (km entiers). Même formule que src/lib/geo.ts.
-- Pas exposée aux rôles applicatifs : seules les RPC ci-dessous l'appellent.
create or replace function public.distance_km(
  p_lat1 double precision,
  p_lon1 double precision,
  p_lat2 double precision,
  p_lon2 double precision
)
returns integer
language sql
immutable
strict
set search_path = public
as $$
  select round((
    6371.0 * 2.0 * asin(least(1.0, sqrt(
      power(sin(radians(p_lat2 - p_lat1) / 2.0), 2)
      + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lon2 - p_lon1) / 2.0), 2)
    )))
  )::numeric)::integer;
$$;

revoke all on function public.distance_km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.distance_km(double precision, double precision, double precision, double precision) to service_role;

-- Distance du visiteur connecté vers une liste de joueurs. Pas de coordonnées.
create or replace function public.distances_joueurs(p_user_ids uuid[])
returns table (
  user_id uuid,
  distance_km integer,
  club text,
  commune text,
  ancre_geo text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    c.id,
    case
      when moi.latitude is null or c.latitude is null or c.id = auth.uid() then null
      else public.distance_km(moi.latitude, moi.longitude, c.latitude, c.longitude)
    end,
    c.club,
    c.commune,
    c.ancre_geo
  from public.users c
  left join public.users moi on moi.id = auth.uid()
  where auth.uid() is not null
    and c.is_deleted = false
    and c.id = any(p_user_ids[1:200]);
$$;

revoke all on function public.distances_joueurs(uuid[]) from public, anon;
grant execute on function public.distances_joueurs(uuid[]) to authenticated, service_role;

-- Pliage d'accents pour les filtres ville/club. Même alphabet que la
-- migration 034. Réservée au propriétaire : les RPC security definer
-- l'appellent, elle n'est pas une lecture publique.
create or replace function public.texte_sans_accent(p_texte text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select lower(translate(
    p_texte,
    'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝŸàáâãäåæçèéêëìíîïðñòóôõöøùúûüýÿ',
    'AAAAAAACEEEEIIIIDNOOOOOOUUUUYYaaaaaaaceeeeiiiidnoooooouuuuyy'
  ));
$$;

revoke all on function public.texte_sans_accent(text) from public, anon, authenticated;
grant execute on function public.texte_sans_accent(text) to service_role;

-- Joueurs du classement dans un rayon (10/25/50/100 km), joueur connecté
-- compris (distance 0). Même filtre d'inactivité que get_classement_tennis.
-- p_commune et p_club_id se cumulent au rayon. p_ordre 'classement' (accueil)
-- trie par le rang national. L'application renumérote ensuite dans le rayon.
-- 'distance' (défaut, « Lancer un défi ») reste du plus proche au plus loin.
-- Le visiteur sans coordonnées reçoit une erreur, pas la liste entière.
create or replace function public.joueurs_a_proximite(
  p_rayon_km integer,
  p_commune text default null,
  p_club_id uuid default null,
  p_ordre text default 'distance'
)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer,
  distance_km integer,
  club text,
  commune text,
  ancre_geo text,
  rang bigint
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_lat double precision;
  v_lon double precision;
  v_commune text;
  v_ordre text;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if p_rayon_km is null or p_rayon_km not in (10, 25, 50, 100) then
    raise exception 'Rayon invalide';
  end if;
  v_ordre := case when p_ordre = 'classement' then 'classement' else 'distance' end;
  v_commune := nullif(btrim(coalesce(p_commune, '')), '');
  if v_commune is not null and char_length(v_commune) > 120 then
    return;
  end if;
  select u.latitude, u.longitude into v_lat, v_lon
  from public.users u
  where u.id = auth.uid();
  if v_lat is null or v_lon is null then
    raise exception 'Renseignez votre lieu de jeu pour voir les joueurs autour de vous.';
  end if;

  return query
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  ),
  classes as (
    select
      sp.id as profile_id,
      sp.user_id,
      sp.elo_rating,
      sp.elo_k_factor::integer as elo_k_factor,
      sp.nb_matchs_joues,
      u.club,
      u.commune,
      u.ancre_geo,
      u.latitude,
      u.longitude,
      u.club_id,
      row_number() over (order by sp.elo_rating desc, sp.user_id asc) as rang
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and sp.nb_matchs_joues > 0
  ),
  proches as (
    select
      c.profile_id,
      c.user_id,
      c.elo_rating,
      c.elo_k_factor,
      c.nb_matchs_joues,
      public.distance_km(v_lat, v_lon, c.latitude, c.longitude) as distance_km,
      c.club,
      c.commune,
      c.ancre_geo,
      c.rang
    from classes c
    where c.latitude is not null
      and c.longitude is not null
      and (p_club_id is null or c.club_id = p_club_id)
      and (
        v_commune is null
        or public.texte_sans_accent(btrim(c.commune)) = public.texte_sans_accent(v_commune)
      )
  )
  select
    p.profile_id,
    p.user_id,
    p.elo_rating,
    p.elo_k_factor,
    p.nb_matchs_joues,
    p.distance_km,
    p.club,
    p.commune,
    p.ancre_geo,
    p.rang
  from proches p
  where p.distance_km <= p_rayon_km
  order by
    case when v_ordre = 'classement' then p.rang end asc,
    p.distance_km asc,
    p.elo_rating desc,
    p.user_id asc
  limit case when v_ordre = 'classement' then 200 else 100 end;
end;
$$;

revoke all on function public.joueurs_a_proximite(integer, text, uuid, text) from public, anon;
grant execute on function public.joueurs_a_proximite(integer, text, uuid, text) to authenticated, service_role;

-- ============================================================
-- DATES DE LA FICHE JOUEUR (inscription, dernière connexion)
-- ============================================================
-- public.users n'est pas lisible par un tiers, et auth.users non plus.
-- La fiche /players/[id] affiche ces deux dates à tout visiteur : même
-- posture de lecture publique que get_public_profiles. « Dernière
-- connexion » est la plus récente entre l'authentification
-- (auth.users.last_sign_in_at) et la dernière activité de session
-- (auth.sessions.updated_at) — une session encore ouverte compte, pas
-- seulement le jour où le mot de passe a été saisi. max() ignore les nulls,
-- là où la fonction greatest renverrait null dès qu'un argument manque.
-- Un compte supprimé ne renvoie
-- rien.
create or replace function public.get_joueur_activite(p_user_id uuid)
returns table (
  inscrit_le timestamptz,
  derniere_connexion timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    u.created_at,
    (
      select max(candidat)
      from unnest(array[
        a.last_sign_in_at,
        (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)
      ]) as candidat
    )
  from public.users u
  left join auth.users a on a.id = u.id
  where u.id = p_user_id
    and u.is_deleted = false
    and a.email_confirmed_at is not null;
$$;

-- Lecture publique (fiche sans compte). Pas une fonction d'écriture.
grant execute on function public.get_joueur_activite(uuid) to anon, authenticated, service_role;

-- ============================================================
-- CLASSEMENT PUBLIC ET COMPTEUR DE JOUEURS — EXCLUSION DES COMPTES SUPPRIMÉS
-- ============================================================
-- Un compte supprimé (is_deleted = true) doit disparaître du classement et
-- du total "Joueurs openranking" affiché en page d'accueil, mais son
-- sport_profiles reste intact (il alimente toujours l'ELO/l'historique des
-- adversaires qu'il a affrontés). Ce filtrage nécessite donc de rejoindre
-- public.users, illisible publiquement — même contrainte que
-- get_public_profiles ci-dessus, résolue de la même façon plutôt que par un
-- over-fetch + filtrage côté client, qui décalerait les pages dès qu'un
-- compte du classement est supprimé.
--
-- Un inscrit sans match validé n'y figure que pendant delai_sans_match_mois
-- (défaut 3, même valeur que DELAI_SANS_MATCH_MOIS_DEFAUT) après la plus
-- récente de ces deux dates : users.created_at, et la dernière ligne
-- challenges où il est challenger ou adversaire. Sans demande de défi, seule
-- l'inscription compte. Le compteur count_active_players, lui, continue de
-- compter tous les comptes non supprimés : sortir du classement n'efface
-- pas le joueur. Le délai est inliné (pas de helper) pour que l'appel anon
-- de cette fonction ne dépende pas des droits d'une autre fonction.
-- Pagination : p_offset (défaut 0) et colonne total. Tri stable
-- (elo desc, user_id) pour qu'une égalité ne fasse pas sauter une ligne
-- d'une page à l'autre. p_limit reste plafonné à 500 (faille L1).
-- p_user_id restreint la page à ce joueur s'il figure dans le classement.
-- Le numéro affiché (place nationale) est relu par l'application.
create or replace function public.get_classement_tennis(
  p_limit integer,
  p_offset integer default 0,
  p_commune text default null,
  p_club_id uuid default null,
  p_user_id uuid default null
)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer,
  total bigint
)
language sql
security definer
set search_path = public
stable
as $$
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select
    sp.id,
    sp.user_id,
    sp.elo_rating,
    sp.elo_k_factor,
    sp.nb_matchs_joues,
    count(*) over () as total
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  cross join delai d
  where sp.sport = 'tennis'
    and u.is_deleted = false
    and public.email_confirme(u.id)
    and (p_user_id is null or u.id = p_user_id)
    and (p_club_id is null or u.club_id = p_club_id)
    and (
      p_commune is null
      or btrim(p_commune) = ''
      or (
        char_length(btrim(p_commune)) <= 120
        and public.texte_sans_accent(btrim(u.commune)) = public.texte_sans_accent(btrim(p_commune))
      )
    )
    and sp.nb_matchs_joues > 0
  order by sp.elo_rating desc, sp.user_id asc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.get_classement_tennis(integer, integer, text, uuid, uuid) from public;
grant execute on function public.get_classement_tennis(integer, integer, text, uuid, uuid) to anon, authenticated, service_role;

-- Suggestions pour les champs du classement. commune et club alimentent
-- le champ « Ville ou club ». joueur alimente le champ « Joueur » :
-- prénom, nom, ou les deux à la suite, dans un sens comme dans l'autre.
-- Le texte peut être au milieu du nom (« cr » trouve « TC Croix »),
-- 24 lignes par type, même visibilité que le classement. Pas de code
-- postal, pas de coordonnées. L'affichage n'en garde que 8.
create or replace function public.suggerer_filtre_classement(p_kind text, p_prefix text)
returns table (
  id uuid,
  libelle text,
  detail text
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_prefix text;
begin
  if p_kind is null or p_kind not in ('commune', 'club', 'joueur') then
    return;
  end if;
  v_prefix := public.texte_sans_accent(
    regexp_replace(btrim(coalesce(p_prefix, '')), '[%_\\]', '', 'g')
  );
  if v_prefix is null or char_length(v_prefix) < 1 or char_length(v_prefix) > 60 then
    return;
  end if;

  if p_kind = 'commune' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    )
    select
      null::uuid,
      min(btrim(u.commune)),
      null::text
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and u.commune is not null
      and btrim(u.commune) <> ''
      and replace(public.texte_sans_accent(btrim(u.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'
      and sp.nb_matchs_joues > 0
    group by replace(public.texte_sans_accent(btrim(u.commune)),'-',' ')
    order by min(btrim(u.commune))
    limit 24;
    return;
  end if;

  if p_kind = 'joueur' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    ),
    candidats as (
      select
        u.id,
        (btrim(u.prenom) || ' ' || btrim(u.nom)) as libelle,
        case
          when u.ancre_geo = 'club' and nullif(btrim(u.club), '') is not null then btrim(u.club)
          else nullif(btrim(u.commune), '')
        end as detail,
        public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) as direct,
        public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) as inverse
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and nullif(btrim(u.prenom), '') is not null
        and nullif(btrim(u.nom), '') is not null
        and (
          public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) like '%' || v_prefix || '%'
          or public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) like '%' || v_prefix || '%'
        )
        and sp.nb_matchs_joues > 0
    )
    select c.id, c.libelle, c.detail
    from candidats c
    order by
      least(
        case
          when c.direct like v_prefix || '%' then 0
          when c.direct like '% ' || v_prefix || '%' or c.direct like '%-' || v_prefix || '%' then 1
          else 2
        end,
        case
          when c.inverse like v_prefix || '%' then 0
          when c.inverse like '% ' || v_prefix || '%' or c.inverse like '%-' || v_prefix || '%' then 1
          else 2
        end
      ),
      c.libelle,
      c.id
    limit 24;
    return;
  end if;

  return query
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select
    c.id,
    c.nom,
    c.commune
  from public.clubs c
  where (
      public.texte_sans_accent(c.nom) like '%' || v_prefix || '%'
      or replace(public.texte_sans_accent(btrim(c.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'
    )
    and exists (
      select 1
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where u.club_id = c.id
        and sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and sp.nb_matchs_joues > 0
    )
  order by c.nom, c.commune
  limit 24;
end;
$$;

revoke all on function public.suggerer_filtre_classement(text, text) from public;
grant execute on function public.suggerer_filtre_classement(text, text) to anon, authenticated, service_role;

-- Rang national, même filtre et même départage que get_classement_tennis.
-- Null si le joueur n'est pas dans le classement.
create or replace function public.rang_classement_tennis(p_user_id uuid)
returns integer
language sql
security definer
set search_path = public
stable
as $$
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  ),
  classe as (
    select sp.user_id, sp.elo_rating
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and sp.nb_matchs_joues > 0
  )
  select (
    select count(*)::integer + 1
    from classe autres
    where autres.user_id <> moi.user_id
      and (
        autres.elo_rating > moi.elo_rating
        or (autres.elo_rating = moi.elo_rating and autres.user_id < moi.user_id)
      )
  )
  from classe moi
  where moi.user_id = p_user_id;
$$;

grant execute on function public.rang_classement_tennis(uuid) to anon, authenticated, service_role;

-- Comptes à prévenir qu'ils ont quitté le classement : 0 match, inscription
-- et dernière demande de défi plus vieilles que le délai, email pas encore
-- envoyé. Réservé au batch (service_role) : la fonction renvoie des emails.
-- Un nouveau défi ou un match validé les réaffiche via get_classement_tennis,
-- sans passer par cette liste et sans effacer le tampon d'email.
create or replace function public.lister_joueurs_sortie_classement()
returns table (user_id uuid, email text)
language sql
security definer
set search_path = public
stable
as $$
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select u.id, u.email
  from public.users u
  join public.sport_profiles sp on sp.user_id = u.id and sp.sport = 'tennis'
  cross join delai d
  where u.is_deleted = false
    and public.email_confirme(u.id)
    and u.classement_sortie_notifiee_at is null
    and sp.nb_matchs_joues = 0
    and u.created_at <= now() - d.duree
    and not exists (
      select 1 from public.challenges c
      where c.challenger_id = u.id
        and c.created_at > now() - d.duree
    )
    and not exists (
      select 1 from public.challenges c
      where c.opponent_id = u.id
        and c.created_at > now() - d.duree
    );
$$;

-- Tournois ouverts ou privés dont la date de fin + N mois est passée et où
-- aucun match n'a été joué (score saisi, ou statut de résultat — même liste
-- que matchCompteCommeJoue). La suppression elle-même est faite par le batch,
-- qui peut ainsi simuler un dry-run.
create or replace function public.lister_tournois_vides_expires()
returns table (
  id uuid,
  nom text,
  date_fin date,
  organisateur_id uuid
)
language sql
security definer
set search_path = public
stable
as $$
  select t.id, t.nom, t.date_fin, t.organisateur_id
  from public.tournaments t
  where t.date_fin is not null
    and (t.date_fin + make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )))::date <= current_date
    and not exists (
      select 1
      from public.matches m
      where m.tournament_id = t.id
        and (
          m.score_propose is not null
          or m.statut in ('valide', 'valide_auto', 'litige', 'contre_proposition')
        )
    );
$$;

create or replace function public.count_active_players(p_sport text)
returns bigint
language sql
security definer
set search_path = public
stable
as $$
  select count(*)
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  where sp.sport = p_sport and u.is_deleted = false and public.email_confirme(u.id);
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
  v_nb_victoires_poule integer;
  v_nb_podiums_poule integer;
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

  -- Compteurs de poule : classement_poule est écrit une seule fois par
  -- cloturer_poule_si_terminee à la clôture de chaque poule terminée.
  select count(*) into v_nb_victoires_poule
    from public.tournament_participants tp
    where tp.user_id = p_user_id and tp.classement_poule = 1;

  select count(*) into v_nb_podiums_poule
    from public.tournament_participants tp
    where tp.user_id = p_user_id and tp.classement_poule between 1 and 3;

  insert into public.user_trophies (user_id, trophy_id)
    select p_user_id, tr.id
    from public.trophies tr
    where (tr.categorie = 'defi' and tr.seuil <= coalesce(v_nb_defis, 0))
       or (tr.categorie = 'victoire' and tr.seuil <= coalesce(v_nb_victoires, 0))
       or (tr.categorie = 'creation_tournoi' and tr.seuil <= coalesce(v_nb_tournois_crees, 0))
       or (tr.categorie = 'participation_tournoi' and tr.seuil <= coalesce(v_nb_participations, 0))
       or (tr.categorie = 'distance' and tr.seuil <= coalesce(v_distance_max, 0))
       or (tr.categorie = 'victoire_poule' and tr.seuil <= coalesce(v_nb_victoires_poule, 0))
       or (tr.categorie = 'podium_poule' and tr.seuil <= coalesce(v_nb_podiums_poule, 0))
  on conflict (user_id, trophy_id) do nothing;
end;
$$;

-- ============================================================
-- GESTION DES TOURNOIS — INVITATIONS, POULES, TABLEAU À ÉLIMINATION DIRECTE
-- ============================================================

-- L'organisateur invite un joueur déjà inscrit sur openRanking. security
-- definer car la policy self-service de tournament_participants
-- (auth.uid() = user_id) empêche l'organisateur d'insérer une ligne pour un
-- tiers — même motif que apply_elo_update ci-dessus.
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
  select * into v_tournament from public.tournaments where id = p_tournament_id;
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
  select * into v_pool from public.tournament_pools where id = p_pool_id;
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
create or replace function public.generer_phase_finale(
  p_tournament_id uuid,
  p_bracket jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
  v_attendus uuid[];
  v_fournis uuid[];
  v_nb_entrees integer;
  v_entry jsonb;
  v_match jsonb;
  v_maj integer;
begin
  if not public.est_appel_service_role() then
    raise exception 'Non autorisé';
  end if;

  select * into v_tournament
    from public.tournaments
    where id = p_tournament_id
    for update;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not v_tournament.phase_finale or v_tournament.format <> 'poule' then
    raise exception 'Ce tournoi n''a pas de phase finale';
  end if;
  if p_bracket is null or jsonb_typeof(p_bracket) <> 'object' then
    raise exception 'Tableau manquant';
  end if;

  if exists (
    select 1 from public.matches
    where tournament_id = p_tournament_id and round is not null
  ) then
    raise exception 'La phase finale a déjà été générée';
  end if;

  if not exists (
    select 1 from public.tournament_pools where tournament_id = p_tournament_id
  ) then
    raise exception 'Toutes les poules ne sont pas terminées';
  end if;

  if exists (
    select 1
    from public.tournament_pools tp
    where tp.tournament_id = p_tournament_id
      and (
        not exists (select 1 from public.matches m where m.pool_id = tp.id)
        or exists (
          select 1 from public.matches m
          where m.pool_id = tp.id
            and m.statut not in ('valide', 'valide_auto', 'annule')
        )
        or (
          exists (
            select 1 from public.matches m
            where m.pool_id = tp.id and m.statut in ('valide', 'valide_auto')
          )
          and not exists (
            select 1 from public.tournament_participants p
            where p.pool_id = tp.id and p.classement_poule is not null
          )
        )
      )
  ) then
    raise exception 'Toutes les poules ne sont pas terminées';
  end if;

  select coalesce(array_agg(q.user_id order by q.user_id), '{}')
    into v_attendus
  from (
    select tp.user_id
    from public.tournament_participants tp
    join (
      select pool_id, count(*) as effectif
      from public.tournament_participants
      where tournament_id = p_tournament_id
        and pool_id is not null
        and classement_poule is not null
      group by pool_id
    ) effectifs on effectifs.pool_id = tp.pool_id
    where tp.tournament_id = p_tournament_id
      and tp.classement_poule is not null
      and tp.classement_poule <= case when effectifs.effectif <= 3 then 1 else 2 end
  ) q;

  if coalesce(array_length(v_attendus, 1), 0) < 2 then
    raise exception 'Pas assez de qualifiés pour une phase finale';
  end if;

  select coalesce(array_agg(s.uid order by s.uid), '{}')
    into v_fournis
  from (
    select distinct (e->>'userId')::uuid as uid
    from jsonb_array_elements(coalesce(p_bracket->'entries', '[]'::jsonb)) e
  ) s;

  select count(*)::integer
    into v_nb_entrees
  from jsonb_array_elements(coalesce(p_bracket->'entries', '[]'::jsonb));

  if v_fournis is distinct from v_attendus or v_nb_entrees <> coalesce(array_length(v_attendus, 1), 0) then
    raise exception 'Le tableau ne correspond pas aux qualifiés';
  end if;

  if exists (
    select 1
    from (
      select (e->>'bracketPosition')::integer as pos
      from jsonb_array_elements(p_bracket->'entries') e
    ) positions
    group by pos
    having count(*) > 1 or pos is null
  ) then
    raise exception 'Le tableau ne correspond pas aux qualifiés';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_bracket->'matches', '[]'::jsonb)) m
    cross join lateral (
      values ((m->>'joueur1UserId')::uuid), ((m->>'joueur2UserId')::uuid)
    ) as j(uid)
    where j.uid is null
      or not (j.uid = any(v_attendus))
      or (m->>'joueur1UserId') = (m->>'joueur2UserId')
      or coalesce((m->>'round')::integer, 0) < 1
  ) then
    raise exception 'Le tableau ne correspond pas aux qualifiés';
  end if;

  if coalesce(array_length(v_attendus, 1), 0) > 2 and exists (
    select 1
    from jsonb_array_elements(coalesce(p_bracket->'matches', '[]'::jsonb)) m
    join public.tournament_participants a
      on a.tournament_id = p_tournament_id
     and a.user_id = (m->>'joueur1UserId')::uuid
    join public.tournament_participants b
      on b.tournament_id = p_tournament_id
     and b.user_id = (m->>'joueur2UserId')::uuid
    where coalesce((m->>'round')::integer, 0) = 1
      and a.pool_id is not null
      and a.pool_id = b.pool_id
  ) then
    raise exception 'Deux joueurs de la même poule ne peuvent pas se rencontrer au premier tour';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(coalesce(p_bracket->'matches', '[]'::jsonb))
  ) then
    raise exception 'Le tableau ne contient aucun match';
  end if;

  perform set_config('app.autoriser_seeding', 'on', true);

  for v_entry in select * from jsonb_array_elements(p_bracket->'entries')
  loop
    update public.tournament_participants
      set bracket_position = (v_entry->>'bracketPosition')::integer,
          tete_de_serie = coalesce((v_entry->>'teteDeSerie')::boolean, false)
      where tournament_id = p_tournament_id
        and user_id = (v_entry->>'userId')::uuid;
    get diagnostics v_maj = row_count;
    if v_maj <> 1 then
      raise exception 'Qualifié introuvable dans le tournoi';
    end if;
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
end;
$$;

-- ============================================================
-- STOCKAGE DES PHOTOS DE PROFIL
-- ============================================================
-- Bucket public en lecture (les photos sont visibles partout où un joueur
-- apparaît, comme pseudo/ELO) ; limite de taille/type au niveau du bucket
-- comme filet de sécurité — le client redimensionne déjà l'image à 512×512
-- avant l'envoi (src/components/avatar-upload-card.tsx). Chemin de stockage :
-- avatars/{user_id}/avatar.jpg — chaque utilisateur ne peut écrire que dans
-- son propre dossier (premier segment du chemin = auth.uid()).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Lecture publique des avatars" on storage.objects;
create policy "Lecture publique des avatars" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "Chacun gère son propre avatar" on storage.objects;
create policy "Chacun gère son propre avatar" on storage.objects
  for all using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);

-- ============================================================
-- DURCISSEMENT DE SÉCURITÉ (cf. supabase/migrations/019_security_hardening.sql)
-- ============================================================
-- Ces objets sont déclarés en fin de fichier mais référencés par des fonctions
-- définies plus haut (apply_elo_update, generate_tournament_matches...) : en
-- PL/pgSQL la résolution des appels de fonction est différée à l'exécution,
-- donc l'ordre de déclaration dans ce script d'installation complète n'a pas
-- d'importance. Toute modification ici doit être répliquée dans la migration.

-- L'appel courant provient-il du client service-role (batch planifié) ?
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

-- C2 — sport_profiles : colonnes compétitives (elo_rating/elo_k_factor/
-- nb_matchs_joues) non modifiables directement par un joueur ; seul
-- apply_elo_update (qui pose le drapeau) ou le batch service-role le peuvent.
-- elo_rating reste réglable AVANT le premier match (dérivation du classement
-- fédéral sur /profile), borné au barème.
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
  if new.nb_matchs_joues is distinct from old.nb_matchs_joues then
    raise exception 'nb_matchs_joues ne peut être modifié que via apply_elo_update';
  end if;
  if new.elo_k_factor is distinct from old.elo_k_factor then
    raise exception 'elo_k_factor ne peut être modifié que via apply_elo_update';
  end if;
  if new.elo_rating is distinct from old.elo_rating then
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

-- H8/M5 — matches : un joueur ne peut pas poser statut='valide'/'valide_auto'
-- ni vainqueur_id en écriture directe ; la validation passe par
-- close_match_with_result (qui pose le drapeau). Les autres transitions et
-- score_propose restent autorisées.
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
  if new.statut in ('valide', 'valide_auto') and old.statut is distinct from new.statut then
    raise exception 'La validation d''un score passe par close_match_with_result';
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

-- H5 — users : colonnes sensibles (id, suppression, blocage) réservées au
-- serveur (deleteAccount via service-role).
create or replace function public.protege_colonnes_sensibles_user()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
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
  if new.classement_sortie_notifiee_at is distinct from old.classement_sortie_notifiee_at then
    raise exception 'La notification de sortie du classement est gérée par le serveur';
  end if;
  if new.optin_whatsapp_invite_envoye_at is distinct from old.optin_whatsapp_invite_envoye_at then
    raise exception 'Le tampon d''invitation à la communauté WhatsApp est géré par le serveur';
  end if;
  if new.latitude is distinct from old.latitude
     or new.longitude is distinct from old.longitude then
    raise exception 'Les coordonnées sont calculées par le serveur';
  end if;
  if new.ancre_geo is distinct from old.ancre_geo
     or new.code_postal is distinct from old.code_postal
     or new.commune is distinct from old.commune
     or new.club is distinct from old.club
     or new.club_id is distinct from old.club_id then
    raise exception 'Le lieu de jeu est enregistré par le serveur';
  end if;
  if new.pseudo is distinct from old.pseudo then
    raise exception 'Le pseudo technique n''est pas modifiable';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_user on public.users;
create trigger trg_protege_user
  before update on public.users
  for each row execute function public.protege_colonnes_sensibles_user();

-- Lieu de tournoi : club ou ville calculés par le serveur. Un organisateur
-- qui insère ou modifie son tournoi ne peut pas poser ces colonnes lui-même
-- (la table est publique en lecture : pas de coordonnées, et pas de commune
-- inventée hors géocodage).
create or replace function public.protege_lieu_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.lieu_ancre is not null
       or new.club_id is not null
       or new.lieu_club is not null
       or new.commune is not null
       or new.code_postal is not null then
      raise exception 'Le lieu du tournoi est enregistré par le serveur';
    end if;
    return new;
  end if;
  if new.lieu_ancre is distinct from old.lieu_ancre
     or new.club_id is distinct from old.club_id
     or new.lieu_club is distinct from old.lieu_club
     or new.commune is distinct from old.commune
     or new.code_postal is distinct from old.code_postal then
    raise exception 'Le lieu du tournoi est enregistré par le serveur';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_lieu_tournoi on public.tournaments;
create trigger trg_protege_lieu_tournoi
  before insert or update on public.tournaments
  for each row execute function public.protege_lieu_tournoi();

-- Phase finale (migrations 040 et 042) : l'organisateur la choisit à la
-- création (élimination directe par défaut) et peut la changer tant que les
-- poules ne sont pas terminées — chaque poule a au moins un match, tous
-- terminaux — ou qu'un match de tableau existe. Le service-role passe.
-- Même règle que phaseFinaleModifiable (src/lib/phase-finale.ts).
create or replace function public.protege_phase_finale_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_poules_presentes boolean;
  v_poules_ouvertes boolean;
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.phase_finale is distinct from old.phase_finale then
    if auth.uid() is distinct from old.organisateur_id then
      raise exception 'Seul l''organisateur peut modifier la phase finale';
    end if;
    if old.format <> 'poule' then
      raise exception 'La phase finale ne concerne que les tournois en poules';
    end if;
    if exists (
      select 1 from public.matches m
      where m.tournament_id = old.id
        and m.round is not null
    ) then
      raise exception 'La phase finale a déjà commencé';
    end if;

    select exists (
      select 1 from public.tournament_pools p
      where p.tournament_id = old.id
    ) into v_poules_presentes;

    select exists (
      select 1
      from public.tournament_pools p
      where p.tournament_id = old.id
        and (
          not exists (
            select 1 from public.matches m
            where m.pool_id = p.id
          )
          or exists (
            select 1 from public.matches m
            where m.pool_id = p.id
              and m.statut not in ('valide', 'valide_auto', 'annule')
          )
        )
    ) into v_poules_ouvertes;

    if v_poules_presentes and not v_poules_ouvertes then
      raise exception 'Les poules sont terminées : la phase finale ne peut plus être modifiée';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_phase_finale_tournoi on public.tournaments;
create trigger trg_protege_phase_finale_tournoi
  before update on public.tournaments
  for each row execute function public.protege_phase_finale_tournoi();

-- H7 — tournament_participants : le tirage (poule/position/tête de série) n'est
-- modifiable que par generate_tournament_matches (qui pose le drapeau), et le
-- classement final de poule que par cloturer_poule_si_terminee (idem, drapeau
-- app.autoriser_classement_poule — migration 020) : un joueur ne peut pas
-- s'auto-déclarer vainqueur de poule via un update direct de sa propre ligne.
create or replace function public.protege_seeding_participant()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_seeding', true), '') = 'on'
     or coalesce(current_setting('app.autoriser_classement_poule', true), '') = 'on' then
    return new;
  end if;
  if new.pool_id is distinct from old.pool_id
     or new.bracket_position is distinct from old.bracket_position
     or new.tete_de_serie is distinct from old.tete_de_serie
     or new.classement_poule is distinct from old.classement_poule then
    raise exception 'Le tirage (poule/position/tête de série) et le classement de poule sont gérés par l''application';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_seeding_participant on public.tournament_participants;
create trigger trg_protege_seeding_participant
  before update on public.tournament_participants
  for each row execute function public.protege_seeding_participant();

-- H8/M5 — Clôture d'un match (statut terminal + vainqueur) via définisseur,
-- appelée par applyEloAndClose après calcul ELO.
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

-- H3 — Rejoindre un tournoi via son lien partageable (token validé côté serveur).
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

-- opponent_id d'un défi : une fois posé (ou encore null), seul claim_invitation
-- (drapeau app.autoriser_claim_invitation) ou le service-role peut le changer.
-- Sans ça, la policy UPDATE « challenger ou opponent » laisserait le challenger
-- d'un défi sans adversaire écrire n'importe quel uuid.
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

-- Landing public /i/[token] : aperçu sans PII (pas d'invited_email).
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

-- C1/M6 — Verrouillage des privilèges d'exécution : retire l'exécution de anon
-- ET de public sur les fonctions d'écriture, puis la ré-accorde à authenticated
-- + service_role. IMPORTANT : Supabase accorde EXECUTE à `anon` explicitement
-- (alter default privileges), donc `revoke from public` seul ne suffit pas — il
-- faut aussi `from anon`, sinon le trou C1 reste ouvert. Les fonctions de
-- lecture publique (get_public_profiles, get_classement_tennis,
-- rang_classement_tennis, count_active_players, pseudo_disponible) restent
-- volontairement ouvertes à anon.
revoke execute on function public.apply_elo_update(uuid, uuid, numeric, integer) from anon, public;
revoke execute on function public.close_match_with_result(uuid, uuid, text) from anon, public;
revoke execute on function public.invite_existing_player(uuid, uuid) from anon, public;
revoke execute on function public.remove_tournament_participant(uuid, uuid) from anon, public;
revoke execute on function public.delete_tournament(uuid) from anon, public;
revoke execute on function public.generate_tournament_matches(uuid, jsonb, jsonb) from anon, public;
revoke execute on function public.advance_tournament_bracket(uuid) from anon, public;
revoke execute on function public.check_and_award_trophies(uuid) from anon, public;
revoke execute on function public.join_via_lien(uuid, text) from anon, public;
revoke execute on function public.cloturer_poule_si_terminee(uuid) from anon, public;
revoke execute on function public.generer_phase_finale(uuid, jsonb) from anon, authenticated, public;
revoke execute on function public.claim_invitation(text) from anon, public;
revoke execute on function public.refuser_invitation_match(text) from public;

grant execute on function public.apply_elo_update(uuid, uuid, numeric, integer) to authenticated, service_role;
grant execute on function public.close_match_with_result(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.invite_existing_player(uuid, uuid) to authenticated, service_role;
grant execute on function public.remove_tournament_participant(uuid, uuid) to authenticated, service_role;
grant execute on function public.delete_tournament(uuid) to authenticated, service_role;
grant execute on function public.generate_tournament_matches(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.advance_tournament_bracket(uuid) to authenticated, service_role;
grant execute on function public.check_and_award_trophies(uuid) to authenticated, service_role;
grant execute on function public.join_via_lien(uuid, text) to authenticated, service_role;
grant execute on function public.cloturer_poule_si_terminee(uuid) to authenticated, service_role;
grant execute on function public.generer_phase_finale(uuid, jsonb) to service_role;
grant execute on function public.claim_invitation(text) to authenticated, service_role;
grant execute on function public.refuser_invitation_match(text) to anon, authenticated, service_role;

-- handle_new_user est une fonction de TRIGGER, jamais appelée en RPC : on
-- retire l'accès RPC (anon/authenticated) que Supabase accorde par défaut, le
-- trigger continue de tourner avec les droits du propriétaire de la table.
revoke execute on function public.handle_new_user() from anon, authenticated, public;
revoke execute on function public.protege_challenge_opponent() from anon, authenticated, public;
revoke execute on function public.protege_colonnes_sensibles_user() from anon, authenticated, public;
revoke execute on function public.protege_lieu_tournoi() from anon, authenticated, public;
revoke execute on function public.protege_phase_finale_tournoi() from anon, authenticated, public;
revoke execute on function public.lister_joueurs_sortie_classement() from anon, authenticated, public;
revoke execute on function public.lister_tournois_vides_expires() from anon, authenticated, public;

grant execute on function public.lister_joueurs_sortie_classement() to service_role;
grant execute on function public.lister_tournois_vides_expires() to service_role;

create or replace function public.adversaires_a_proximite(
  p_rayon_km integer,
  p_commune text default null,
  p_club_id uuid default null,
  p_ordre text default 'distance'
)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer,
  distance_km integer,
  club text,
  commune text,
  ancre_geo text,
  rang bigint
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_lat double precision;
  v_lon double precision;
  v_commune text;
  v_ordre text;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if p_rayon_km is null or p_rayon_km not in (10, 25, 50, 100) then
    raise exception 'Rayon invalide';
  end if;
  v_ordre := case when p_ordre = 'classement' then 'classement' else 'distance' end;
  v_commune := nullif(btrim(coalesce(p_commune, '')), '');
  if v_commune is not null and char_length(v_commune) > 120 then
    return;
  end if;
  select u.latitude, u.longitude into v_lat, v_lon
  from public.users u
  where u.id = auth.uid();
  if v_lat is null or v_lon is null then
    raise exception 'Renseignez votre lieu de jeu pour voir les joueurs autour de vous.';
  end if;

  return query
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  ),
  classes as (
    select
      sp.id as profile_id,
      sp.user_id,
      sp.elo_rating,
      sp.elo_k_factor::integer as elo_k_factor,
      sp.nb_matchs_joues,
      u.club,
      u.commune,
      u.ancre_geo,
      u.latitude,
      u.longitude,
      u.club_id,
      row_number() over (order by sp.elo_rating desc, sp.user_id asc) as rang
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)

  ),
  proches as (
    select
      c.profile_id,
      c.user_id,
      c.elo_rating,
      c.elo_k_factor,
      c.nb_matchs_joues,
      public.distance_km(v_lat, v_lon, c.latitude, c.longitude) as distance_km,
      c.club,
      c.commune,
      c.ancre_geo,
      c.rang
    from classes c
    where c.latitude is not null
      and c.longitude is not null
      and (p_club_id is null or c.club_id = p_club_id)
      and (
        v_commune is null
        or public.texte_sans_accent(btrim(c.commune)) = public.texte_sans_accent(v_commune)
      )
  )
  select
    p.profile_id,
    p.user_id,
    p.elo_rating,
    p.elo_k_factor,
    p.nb_matchs_joues,
    p.distance_km,
    p.club,
    p.commune,
    p.ancre_geo,
    p.rang
  from proches p
  where p.distance_km <= p_rayon_km
  order by
    case when v_ordre = 'classement' then p.rang end asc,
    p.distance_km asc,
    p.elo_rating desc,
    p.user_id asc
  limit case when v_ordre = 'classement' then 200 else 100 end;
end;
$$;
revoke all on function public.adversaires_a_proximite(integer, text, uuid, text) from public, anon;
grant execute on function public.adversaires_a_proximite(integer, text, uuid, text) to authenticated, service_role;

create or replace function public.get_adversaires_tennis(
  p_limit integer,
  p_offset integer default 0,
  p_commune text default null,
  p_club_id uuid default null,
  p_user_id uuid default null
)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer,
  total bigint
)
language sql
security definer
set search_path = public
stable
as $$
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select
    sp.id,
    sp.user_id,
    sp.elo_rating,
    sp.elo_k_factor,
    sp.nb_matchs_joues,
    count(*) over () as total
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  cross join delai d
  where sp.sport = 'tennis'
    and u.is_deleted = false
    and public.email_confirme(u.id)
    and (p_user_id is null or u.id = p_user_id)
    and (p_club_id is null or u.club_id = p_club_id)
    and (
      p_commune is null
      or btrim(p_commune) = ''
      or (
        char_length(btrim(p_commune)) <= 120
        and public.texte_sans_accent(btrim(u.commune)) = public.texte_sans_accent(btrim(p_commune))
      )
    )

  order by sp.elo_rating desc, sp.user_id asc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.get_adversaires_tennis(integer, integer, text, uuid, uuid) from public, anon;
grant execute on function public.get_adversaires_tennis(integer, integer, text, uuid, uuid) to authenticated, service_role;

create or replace function public.suggerer_filtre_adversaires(p_kind text, p_prefix text)
returns table (
  id uuid,
  libelle text,
  detail text
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_prefix text;
begin
  if p_kind is null or p_kind not in ('commune', 'club', 'joueur') then
    return;
  end if;
  v_prefix := public.texte_sans_accent(
    regexp_replace(btrim(coalesce(p_prefix, '')), '[%_\\]', '', 'g')
  );
  if v_prefix is null or char_length(v_prefix) < 1 or char_length(v_prefix) > 60 then
    return;
  end if;

  if p_kind = 'commune' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    )
    select
      null::uuid,
      min(btrim(u.commune)),
      null::text
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and u.commune is not null
      and btrim(u.commune) <> ''
      and replace(public.texte_sans_accent(btrim(u.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'

    group by replace(public.texte_sans_accent(btrim(u.commune)),'-',' ')
    order by min(btrim(u.commune))
    limit 24;
    return;
  end if;

  if p_kind = 'joueur' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    ),
    candidats as (
      select
        u.id,
        (btrim(u.prenom) || ' ' || btrim(u.nom)) as libelle,
        case
          when u.ancre_geo = 'club' and nullif(btrim(u.club), '') is not null then btrim(u.club)
          else nullif(btrim(u.commune), '')
        end as detail,
        public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) as direct,
        public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) as inverse
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and nullif(btrim(u.prenom), '') is not null
        and nullif(btrim(u.nom), '') is not null
        and (
          public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) like '%' || v_prefix || '%'
          or public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) like '%' || v_prefix || '%'
        )

    )
    select c.id, c.libelle, c.detail
    from candidats c
    order by
      least(
        case
          when c.direct like v_prefix || '%' then 0
          when c.direct like '% ' || v_prefix || '%' or c.direct like '%-' || v_prefix || '%' then 1
          else 2
        end,
        case
          when c.inverse like v_prefix || '%' then 0
          when c.inverse like '% ' || v_prefix || '%' or c.inverse like '%-' || v_prefix || '%' then 1
          else 2
        end
      ),
      c.libelle,
      c.id
    limit 24;
    return;
  end if;

  return query
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select
    c.id,
    c.nom,
    c.commune
  from public.clubs c
  where (
      public.texte_sans_accent(c.nom) like '%' || v_prefix || '%'
      or replace(public.texte_sans_accent(btrim(c.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'
    )
    and exists (
      select 1
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where u.club_id = c.id
        and sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)

    )
  order by c.nom, c.commune
  limit 24;
end;
$$;
revoke all on function public.suggerer_filtre_adversaires(text, text) from public, anon;
grant execute on function public.suggerer_filtre_adversaires(text, text) to authenticated, service_role;
-- Préférences privées sur la ligne du compte : RLS existante propriétaire uniquement.
alter table public.users add column notifications_email boolean not null default true;
alter table public.users add column notifications_push boolean not null default true;

-- Une date de lancement immuable ; elle ne sera pas réécrite au redéploiement.
create table public.player_reminder_state (
  user_id uuid primary key references public.users(id) on delete cascade,
  base_at timestamptz not null default now(),
  paused_at timestamptz,
  paused_duration interval not null default interval '0',
  stopped_at timestamptz,
  step integer not null default 0 check (step between 0 and 6),
  monthly_at timestamptz
);
alter table public.player_reminder_state enable row level security;
revoke all on public.player_reminder_state from public, anon, authenticated;
grant all on public.player_reminder_state to service_role;
insert into public.player_reminder_state(user_id) select id from public.users on conflict do nothing;

-- Journal par événement et par canal : reprise sans renvoyer le canal réussi.
create table public.player_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  event_key text not null,
  reference_at timestamptz not null,
  kind text not null check (kind in ('first', 'final', 'monthly')),
  email_done boolean not null default false,
  push_done boolean not null default false,
  lease_until timestamptz,
  lease_token uuid,
  created_at timestamptz not null default now(),
  unique(user_id, event_key)
);
alter table public.player_reminder_deliveries enable row level security;
revoke all on public.player_reminder_deliveries from public, anon, authenticated;
grant all on public.player_reminder_deliveries to service_role;
create index player_reminder_deliveries_user_idx on public.player_reminder_deliveries(user_id, created_at);

create or replace function public.sync_player_reminders(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pending boolean;
  v_state public.player_reminder_state%rowtype;
  v_challenge timestamptz;
begin
  if p_user_id is null then return; end if;
  insert into public.player_reminder_state(user_id) values (p_user_id) on conflict do nothing;
  select * into v_state from public.player_reminder_state where user_id = p_user_id for update;
  select max(created_at) into v_challenge from public.challenges
    where challenger_id = p_user_id or opponent_id = p_user_id;
  if v_state.stopped_at is null and v_challenge > v_state.base_at then
    update public.player_reminder_state set base_at = v_challenge, step = 0,
      paused_duration = interval '0', paused_at = case when paused_at is not null then greatest(paused_at, v_challenge) end
      where user_id = p_user_id;
    select * into v_state from public.player_reminder_state where user_id = p_user_id;
  end if;
  select exists(select 1 from public.matches where (joueur1_id = p_user_id or joueur2_id = p_user_id)
    and score_propose is not null and statut in ('en_attente', 'contre_proposition', 'litige'))
    or exists(select 1 from public.match_proposals where auteur_id = p_user_id and statut = 'en_attente') into v_pending;
  if v_pending and v_state.paused_at is null then
    update public.player_reminder_state set paused_at = now() where user_id = p_user_id;
  elsif not v_pending and v_state.paused_at is not null then
    update public.player_reminder_state set paused_duration = paused_duration + (now() - paused_at), paused_at = null
      where user_id = p_user_id;
  end if;
  if exists(select 1 from public.matches where (joueur1_id = p_user_id or joueur2_id = p_user_id)
    and statut in ('valide', 'valide_auto')) then
    update public.player_reminder_state set stopped_at = coalesce(stopped_at, now()) where user_id = p_user_id;
  end if;
end;
$$;
revoke all on function public.sync_player_reminders(uuid) from public, anon, authenticated;
grant execute on function public.sync_player_reminders(uuid) to service_role;

create or replace function public.trg_sync_player_reminders()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'users' then
    perform public.sync_player_reminders(new.id);
  elsif tg_table_name = 'challenges' then
    perform public.sync_player_reminders(least(new.challenger_id, new.opponent_id));
    perform public.sync_player_reminders(greatest(new.challenger_id, new.opponent_id));
  elsif tg_table_name = 'match_proposals' then
    perform public.sync_player_reminders(new.auteur_id);
  else
    -- Stable lock order, including the two players of a match.
    perform public.sync_player_reminders(least(new.joueur1_id, new.joueur2_id));
    perform public.sync_player_reminders(greatest(new.joueur1_id, new.joueur2_id));
  end if;
  return new;
end;
$$;
revoke all on function public.trg_sync_player_reminders() from public, anon, authenticated;
create trigger reminder_user after insert on public.users for each row execute function public.trg_sync_player_reminders();
create trigger reminder_challenge after insert or update on public.challenges for each row execute function public.trg_sync_player_reminders();
create trigger reminder_match after insert or update on public.matches for each row execute function public.trg_sync_player_reminders();
create trigger reminder_proposal after insert or update on public.match_proposals for each row execute function public.trg_sync_player_reminders();
-- Les scores déjà en attente au lancement sont mis en pause dès le lancement.
do $$ declare r record; begin
  for r in select user_id from public.player_reminder_state loop perform public.sync_player_reminders(r.user_id); end loop;
end $$;

-- Lecture paginée privée pour le batch. L'inscription = création du compte,
-- mais seuls les comptes confirmés reçoivent des relances.
create or replace function public.lister_etats_relances(p_offset integer default 0, p_limit integer default 500)
returns table(user_id uuid, base_at timestamptz, paused_at timestamptz, paused_ms double precision,
  stopped_at timestamptz, step integer, monthly_at timestamptz, nb_matchs integer, last_played timestamptz)
language sql security definer set search_path = public stable as $$
  select s.user_id, s.base_at, s.paused_at, extract(epoch from s.paused_duration)::double precision * 1000,
    s.stopped_at, s.step, s.monthly_at, sp.nb_matchs_joues,
    (select max(coalesce(m.date_jouee::timestamptz, m.updated_at)) from public.matches m
      where (m.joueur1_id = s.user_id or m.joueur2_id = s.user_id) and m.statut in ('valide','valide_auto'))
  from public.player_reminder_state s join public.users u on u.id = s.user_id
  join public.sport_profiles sp on sp.user_id = s.user_id and sp.sport = 'tennis'
  where not u.is_deleted and public.email_confirme(u.id)
  order by s.user_id limit least(greatest(p_limit,1),500) offset greatest(p_offset,0);
$$;
revoke all on function public.lister_etats_relances(integer, integer) from public, anon, authenticated;
grant execute on function public.lister_etats_relances(integer, integer) to service_role;

-- Réservation transactionnelle avant envoi, relecture des conditions et verrou
-- par joueur. Aucun droit client ; le jeton protège la fin d'une tentative.
create or replace function public.reserver_relance(p_user_id uuid, p_key text, p_kind text)
returns setof public.player_reminder_deliveries
language plpgsql security definer set search_path = public as $$
declare v public.player_reminder_state%rowtype; d public.player_reminder_deliveries%rowtype;
begin
  select * into v from public.player_reminder_state where user_id = p_user_id for update;
  if not found or v.paused_at is not null then return; end if;
  if not exists(select 1 from public.users u where u.id=p_user_id and not u.is_deleted and public.email_confirme(u.id)) then return; end if;
  if p_kind not in ('first','final','monthly') then raise exception 'Type invalide'; end if;
  if p_kind in ('first','final') and (v.stopped_at is not null or exists(select 1 from public.sport_profiles where user_id=p_user_id and sport='tennis' and nb_matchs_joues>0)) then return; end if;
  if p_kind='first' and split_part(p_key, ':', 2) <> (floor(extract(epoch from v.base_at)*1000)::bigint)::text then return; end if;
  if p_kind='final' and now() < v.base_at + interval '3 months' + v.paused_duration then return; end if;
  if p_kind='monthly' and (
    v.monthly_at > now() - interval '1 month'
    or exists(select 1 from public.matches where (joueur1_id=p_user_id or joueur2_id=p_user_id)
      and statut in ('valide','valide_auto') and date_jouee > current_date-30)
  ) then return; end if;
  if p_kind='monthly' and not exists(select 1 from public.sport_profiles where user_id=p_user_id and sport='tennis' and nb_matchs_joues>0) then return; end if;
  insert into public.player_reminder_deliveries(user_id,event_key,kind,reference_at) values(p_user_id,p_key,p_kind,v.base_at) on conflict do nothing;
  select * into d from public.player_reminder_deliveries where user_id=p_user_id and event_key=p_key for update;
  if (d.email_done and d.push_done) or d.lease_until > now() then return; end if;
  update public.player_reminder_deliveries set lease_until=now()+interval '10 minutes', lease_token=gen_random_uuid()
    where id=d.id returning * into d;
  return next d;
end;
$$;
revoke all on function public.reserver_relance(uuid,text,text) from public, anon, authenticated;
grant execute on function public.reserver_relance(uuid,text,text) to service_role;

create or replace function public.terminer_relance(p_id uuid,p_token uuid,p_email boolean,p_push boolean,p_step integer)
returns void language plpgsql security definer set search_path = public as $$
declare d public.player_reminder_deliveries%rowtype;
begin
  update public.player_reminder_deliveries set email_done=email_done or p_email,push_done=push_done or p_push,
    lease_until=null where id=p_id and lease_token=p_token returning * into d;
  if not found then raise exception 'Réservation expirée'; end if;
  if d.email_done and d.push_done then
    if d.kind='monthly' then
      update public.player_reminder_state set monthly_at=now() where user_id=d.user_id;
    elsif d.kind='final' then
      update public.player_reminder_state set stopped_at=coalesce(stopped_at,now()) where user_id=d.user_id and base_at=d.reference_at;
    else
      update public.player_reminder_state set step=greatest(step,p_step) where user_id=d.user_id
        and split_part(d.event_key, ':', 2) = (floor(extract(epoch from base_at)*1000)::bigint)::text;
    end if;
  end if;
end;
$$;
revoke all on function public.terminer_relance(uuid,uuid,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.terminer_relance(uuid,uuid,boolean,boolean,integer) to service_role;

create or replace function public.inscriptions_veille(p_now timestamptz default now())
returns table(jour date, inscriptions bigint)
language sql security definer set search_path = public stable as $$
  select (p_now at time zone 'Europe/Paris')::date - 1, count(*)
  from auth.users where created_at >= (((p_now at time zone 'Europe/Paris')::date - 1)::timestamp at time zone 'Europe/Paris')
    and created_at < (((p_now at time zone 'Europe/Paris')::date)::timestamp at time zone 'Europe/Paris');
$$;
revoke all on function public.inscriptions_veille(timestamptz) from public,anon,authenticated;
grant execute on function public.inscriptions_veille(timestamptz) to service_role;

create or replace function public.rang_adversaires_tennis(p_user_id uuid)
returns integer
language sql
security definer
set search_path = public
stable
as $$
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  ),
  classe as (
    select sp.user_id, sp.elo_rating
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)

  )
  select (
    select count(*)::integer + 1
    from classe autres
    where autres.user_id <> moi.user_id
      and (
        autres.elo_rating > moi.elo_rating
        or (autres.elo_rating = moi.elo_rating and autres.user_id < moi.user_id)
      )
  )
  from classe moi
  where moi.user_id = p_user_id;
$$;
revoke all on function public.rang_adversaires_tennis(uuid) from public,anon;
grant execute on function public.rang_adversaires_tennis(uuid) to authenticated,service_role;

-- Fiches collaboratives : les tables restent privées, exposées par le serveur.
grant execute on function public.email_confirme(uuid) to service_role;
alter table public.clubs
  add column adresse jsonb,
  add column informations jsonb not null default '{"terrains":[],"bureau":[]}'::jsonb,
  add column updated_at timestamptz not null default now(),
  add column updated_by uuid references public.users(id) on delete set null,
  add column revision integer not null default 0,
  add column archived boolean not null default false,
  add column edition_suspendue boolean not null default false,
  add constraint clubs_adresse_objet check (adresse is null or jsonb_typeof(adresse) = 'object'),
  add constraint clubs_informations_objet check (jsonb_typeof(informations) = 'object');

create table public.club_revisions (
  id uuid primary key default uuid_generate_v4(),
  club_id uuid not null references public.clubs(id),
  auteur_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  avant jsonb,
  apres jsonb not null,
  motif text not null default 'contribution'
);
create index club_revisions_club_date_idx on public.club_revisions(club_id, created_at desc);
create index club_revisions_date_idx on public.club_revisions(created_at);

-- Le compteur survit à la purge des révisions et sérialise les contributions.
create table public.club_quotas (
  user_id uuid not null references public.users(id) on delete cascade,
  jour date not null,
  nombre integer not null check (nombre between 0 and 10),
  primary key(user_id, jour)
);
create table public.club_restrictions (
  user_id uuid primary key references public.users(id) on delete cascade,
  motif text not null,
  created_at timestamptz not null default now()
);
create table public.club_signalements (
  id uuid primary key default uuid_generate_v4(),
  club_id uuid not null references public.clubs(id),
  auteur_id uuid references public.users(id) on delete set null,
  motif text not null check (char_length(btrim(motif)) between 10 and 2000),
  created_at timestamptz not null default now(),
  traite_at timestamptz,
  email_envoye_at timestamptz
);
create index club_signalements_auteur_date_idx on public.club_signalements(auteur_id, created_at);
create index club_signalements_a_traiter_idx on public.club_signalements(created_at) where traite_at is null;

alter table public.club_revisions enable row level security;
alter table public.club_quotas enable row level security;
alter table public.club_restrictions enable row level security;
alter table public.club_signalements enable row level security;
revoke all on public.club_revisions, public.club_quotas, public.club_restrictions, public.club_signalements from public, anon, authenticated;
grant all on public.club_revisions, public.club_quotas, public.club_restrictions, public.club_signalements to service_role;

-- SECURITY INVOKER, service-role uniquement. p_auteur est issu de getUser()
-- dans la Server Action, jamais d'un identifiant transmis par le navigateur.
create function public.enregistrer_fiche_club(p_auteur uuid, p_id uuid, p_revision integer, p_fiche jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_avant jsonb;
  v_apres jsonb;
  v_club public.clubs%rowtype;
  v_id uuid;
  v_jour date := (now() at time zone 'Europe/Paris')::date;
  v_nombre integer;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if not exists (
    select 1 from public.users u
    where u.id=p_auteur and not u.is_deleted and not u.is_blocked
      and nullif(btrim(u.prenom),'') is not null and nullif(btrim(u.nom),'') is not null
      and public.email_confirme(u.id)
  ) then raise exception 'Compte confirmé, prénom et nom requis'; end if;
  if exists(select 1 from public.club_restrictions where user_id=p_auteur) then
    raise exception 'Votre droit de contribution aux clubs est suspendu';
  end if;
  insert into public.club_quotas values(p_auteur,v_jour,0) on conflict do nothing;
  select nombre into v_nombre from public.club_quotas where user_id=p_auteur and jour=v_jour for update;
  if v_nombre >= 10 then raise exception 'Limite de 10 contributions par jour atteinte'; end if;
  if p_id is not null then
    select * into v_club from public.clubs where id=p_id for update;
    if not found or v_club.archived then raise exception 'Club introuvable'; end if;
    if v_club.edition_suspendue then raise exception 'Les modifications de cette fiche sont suspendues'; end if;
    if v_club.revision <> p_revision then raise exception 'La fiche a été modifiée. Rechargez-la avant de réessayer'; end if;
    v_avant := to_jsonb(v_club);
  end if;
  if p_fiche->'adresse' is null or jsonb_typeof(p_fiche->'adresse') <> 'object' then
    raise exception 'Sélectionnez une adresse';
  end if;
  if p_id is null then
    insert into public.clubs(nom,nom_normalise,code_postal,commune,code_commune,latitude,longitude,adresse,informations,updated_by,revision)
    values(p_fiche->>'nom',p_fiche->>'nom_normalise',p_fiche->>'code_postal',p_fiche->>'commune',p_fiche->>'code_commune',
      (p_fiche->>'latitude')::double precision,(p_fiche->>'longitude')::double precision,p_fiche->'adresse',p_fiche->'informations',p_auteur,1)
    returning id,to_jsonb(clubs.*) into v_id,v_apres;
  else
    update public.clubs set nom=p_fiche->>'nom',nom_normalise=p_fiche->>'nom_normalise',
      code_postal=p_fiche->>'code_postal',commune=p_fiche->>'commune',code_commune=p_fiche->>'code_commune',
      latitude=(p_fiche->>'latitude')::double precision,longitude=(p_fiche->>'longitude')::double precision,
      adresse=p_fiche->'adresse',informations=p_fiche->'informations',updated_by=p_auteur,updated_at=now(),revision=revision+1
    where id=p_id returning id,to_jsonb(clubs.*) into v_id,v_apres;
  end if;
  insert into public.club_revisions(club_id,auteur_id,avant,apres) values(v_id,p_auteur,v_avant,v_apres);
  update public.club_quotas set nombre=nombre+1 where user_id=p_auteur and jour=v_jour;
  return v_id;
end $$;
revoke all on function public.enregistrer_fiche_club(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.enregistrer_fiche_club(uuid,uuid,integer,jsonb) to service_role;

create function public.signaler_fiche_club(p_auteur uuid,p_club uuid,p_motif text)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  perform 1 from public.users u
    where u.id=p_auteur and not u.is_deleted and not u.is_blocked and public.email_confirme(u.id) for update of u;
  if not found then raise exception 'Connectez-vous avec un compte confirmé'; end if;
  if (select count(*) from public.club_signalements where auteur_id=p_auteur and created_at > now()-interval '24 hours') >= 5 then
    raise exception 'Limite de 5 signalements sur 24 heures atteinte';
  end if;
  if not exists(select 1 from public.clubs where id=p_club and not archived) then raise exception 'Club introuvable'; end if;
  insert into public.club_signalements(club_id,auteur_id,motif) values(p_club,p_auteur,btrim(p_motif)) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.signaler_fiche_club(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.signaler_fiche_club(uuid,uuid,text) to service_role;

-- Administration hors navigateur, réservée aux opérateurs possédant le secret serveur.
create function public.moderer_fiche_club(p_id uuid,p_action text,p_motif text,p_revision uuid default null)
returns void language plpgsql set search_path = '' as $$
declare v_club public.clubs%rowtype; v_source jsonb; v_apres jsonb;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if char_length(btrim(p_motif)) not between 3 and 1000 then raise exception 'Motif requis'; end if;
  select * into v_club from public.clubs where id=p_id for update;
  if not found then raise exception 'Club introuvable'; end if;
  if p_action='restaurer' then
    select apres into v_source from public.club_revisions where id=p_revision and club_id=p_id and created_at>=now()-interval '12 months';
    if v_source is null then raise exception 'Révision introuvable ou expirée'; end if;
    update public.clubs set nom=v_source->>'nom',nom_normalise=v_source->>'nom_normalise',code_postal=v_source->>'code_postal',
      commune=v_source->>'commune',code_commune=v_source->>'code_commune',latitude=(v_source->>'latitude')::double precision,
      longitude=(v_source->>'longitude')::double precision,adresse=v_source->'adresse',informations=v_source->'informations'
      where id=p_id;
  elsif p_action in ('archiver','reactiver','suspendre','reprendre') then
    update public.clubs set archived=case when p_action='archiver' then true when p_action='reactiver' then false else archived end,
      edition_suspendue=case when p_action='suspendre' then true when p_action='reprendre' then false else edition_suspendue end where id=p_id;
  else raise exception 'Action inconnue'; end if;
  update public.clubs set revision=revision+1,updated_at=now(),updated_by=null where id=p_id returning to_jsonb(clubs.*) into v_apres;
  insert into public.club_revisions(club_id,avant,apres,motif) values(p_id,to_jsonb(v_club),v_apres,p_action||' : '||p_motif);
end $$;
revoke all on function public.moderer_fiche_club(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.moderer_fiche_club(uuid,text,text,uuid) to service_role;

-- L'anonymisation d'un compte retire aussi les identités associées au bureau,
-- y compris des anciennes révisions qui pourraient être restaurées.
create function public.retirer_membre_club_json(p_document jsonb,p_user uuid)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p_document is null then null else jsonb_set(p_document,'{informations,bureau}',
    coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(p_document#>'{informations,bureau}','[]'::jsonb)) m
      where m->>'userId' is distinct from p_user::text),'[]'::jsonb),true) end
$$;
revoke all on function public.retirer_membre_club_json(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.retirer_membre_club_json(jsonb,uuid) to service_role;
create function public.anonymiser_membre_clubs()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_deleted and not old.is_deleted then
    update public.clubs set informations=public.retirer_membre_club_json(jsonb_build_object('informations',informations),new.id)->'informations'
      where informations->'bureau' @> jsonb_build_array(jsonb_build_object('userId',new.id::text));
    update public.club_revisions set avant=public.retirer_membre_club_json(avant,new.id),apres=public.retirer_membre_club_json(apres,new.id)
      where avant#>'{informations,bureau}' @> jsonb_build_array(jsonb_build_object('userId',new.id::text))
         or apres#>'{informations,bureau}' @> jsonb_build_array(jsonb_build_object('userId',new.id::text));
  end if;
  return new;
end $$;
revoke all on function public.anonymiser_membre_clubs() from public,anon,authenticated;
grant execute on function public.anonymiser_membre_clubs() to service_role;
create trigger trg_anonymiser_membre_clubs after update of is_deleted on public.users
  for each row execute function public.anonymiser_membre_clubs();

-- Les parcours historiques (inscription/profil/tournoi) créent encore un club
-- sans adresse de rue. Ils partagent le quota et la traçabilité, sans casser
-- ces parcours. Une modification depuis l'annuaire exigera l'adresse IGN.
create or replace function public.verifier_identite_club_commune()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.nom_normalise || '|' || public.texte_sans_accent(new.commune), 265));
  if exists(select 1 from public.clubs c where c.id <> new.id
    and c.nom_normalise = new.nom_normalise
    and public.texte_sans_accent(c.commune) = public.texte_sans_accent(new.commune)
    and (c.code_postal is null or new.code_postal is null)) then
    raise exception 'Un club de ce nom existe déjà dans cette ville. Sélectionnez sa fiche.';
  end if;
  return new;
end $$;
revoke all on function public.verifier_identite_club_commune() from public,anon,authenticated;
grant execute on function public.verifier_identite_club_commune() to service_role;
create trigger trg_identite_club_commune before insert or update of nom_normalise,commune,code_postal on public.clubs
  for each row execute function public.verifier_identite_club_commune();

create or replace function public.assurer_club_joueur(p_auteur uuid,p_fiche jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid; v_avant public.clubs%rowtype; v_apres jsonb; v_candidats integer;
  v_jour date := (now() at time zone 'Europe/Paris')::date; v_nombre integer;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  perform pg_advisory_xact_lock(hashtextextended((p_fiche->>'nom_normalise') || '|' || public.texte_sans_accent(p_fiche->>'commune'), 265));
  select count(*) into v_candidats from public.clubs c
    where c.nom_normalise=p_fiche->>'nom_normalise'
    and (c.code_commune=p_fiche->>'code_commune'
      or public.texte_sans_accent(c.commune)=public.texte_sans_accent(p_fiche->>'commune'));
  if v_candidats > 1 then raise exception 'Plusieurs clubs de ce nom existent dans cette ville. Sélectionnez le vôtre dans la recherche.'; end if;
  if v_candidats = 1 then
    select * into v_avant from public.clubs c where c.nom_normalise=p_fiche->>'nom_normalise'
      and (c.code_commune=p_fiche->>'code_commune'
        or public.texte_sans_accent(c.commune)=public.texte_sans_accent(p_fiche->>'commune'));
    if v_avant.archived then raise exception 'Ce club est archivé'; end if;
    return v_avant.id;
  end if;
  if not exists(select 1 from public.users u where u.id=p_auteur
    and not u.is_deleted and not u.is_blocked and public.email_confirme(u.id)
    and nullif(btrim(u.prenom),'') is not null and nullif(btrim(u.nom),'') is not null) then
    raise exception 'Compte confirmé, prénom et nom requis';
  end if;
  if exists(select 1 from public.club_restrictions where user_id=p_auteur) then raise exception 'Votre droit de contribution aux clubs est suspendu'; end if;
  insert into public.club_quotas values(p_auteur,v_jour,0) on conflict do nothing;
  select nombre into v_nombre from public.club_quotas where user_id=p_auteur and jour=v_jour for update;
  if v_nombre>=10 then raise exception 'Limite de 10 contributions par jour atteinte'; end if;
  insert into public.clubs(nom,nom_normalise,code_postal,commune,code_commune,latitude,longitude,updated_by,revision)
    values(p_fiche->>'nom',p_fiche->>'nom_normalise',nullif(p_fiche->>'code_postal',''),p_fiche->>'commune',p_fiche->>'code_commune',
      (p_fiche->>'latitude')::double precision,(p_fiche->>'longitude')::double precision,p_auteur,1)
    returning id,to_jsonb(clubs.*) into v_id,v_apres;
  insert into public.club_revisions(club_id,auteur_id,apres,motif) values(v_id,p_auteur,v_apres,'création depuis le lieu de jeu');
  update public.club_quotas set nombre=nombre+1 where user_id=p_auteur and jour=v_jour;
  return v_id;
end $$;
revoke all on function public.assurer_club_joueur(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.assurer_club_joueur(uuid,jsonb) to service_role;

-- Lectures bornées, service-role seulement ; aucune coordonnée du joueur.
-- Issue 265 : équivalence de recherche TC / T.C. / Tennis Club.
-- La graphie publique et la clé d'identité des clubs ne sont pas modifiées.
create or replace function public.cle_recherche_club(p_texte text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(
    btrim(regexp_replace(public.texte_sans_accent(p_texte),'[^[:alnum:]]+',' ','g')),
    '\mtennis +club\M|\mt +c\M','tc','g');
$$;
revoke all on function public.cle_recherche_club(text) from public,anon,authenticated;
grant execute on function public.cle_recherche_club(text) to service_role;

-- Issue 265 : une faute dans le nom du club n'élimine plus sa ville.
-- Le repli demande le nom complet de la commune, entre limites de mots,
-- pour ne pas assimiler « Eu » à « bleu », ni « Saint » à toutes les villes Saint-*.
create or replace function public.rechercher_clubs_lieu(p_texte text)
returns table(id uuid,nom text,commune text,code_postal text,code_commune text,rue text)
language sql stable set search_path = '' as $$
  with q as(select public.cle_recherche_club(p_texte) as texte),
  candidats as(select c.*,public.cle_recherche_club(c.nom) as cle_nom,
    public.cle_recherche_club(c.commune) as cle_commune from public.clubs c where not c.archived),
  pertinence as(select c.*,q.texte,
    not exists(select 1 from regexp_split_to_table(q.texte,' +') as mots(mot)
      where position(mots.mot in c.cle_nom || ' ' || c.cle_commune || ' ' || public.texte_sans_accent(c.nom || ' ' || c.commune))=0) as tous_les_mots,
    position(' ' || c.cle_commune || ' ' in ' ' || q.texte || ' ')>0 as ville_reconnue
    from candidats c cross join q
    where char_length(btrim(p_texte)) between 2 and 60 and char_length(q.texte)>=2)
  select c.id,c.nom,c.commune,c.code_postal,c.code_commune,c.adresse->>'rue' from pertinence c
  where c.tous_les_mots or c.ville_reconnue
  order by case when not c.tous_les_mots then 5
    when c.cle_nom=c.texte then 0
    when starts_with(c.cle_nom,c.texte) then 1
    when c.cle_commune=c.texte then 2
    when starts_with(c.cle_commune,c.texte) then 3 else 4 end,
    c.nom_normalise,c.commune,c.id limit 6;
$$;
revoke all on function public.rechercher_clubs_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_clubs_lieu(text) to service_role;

create or replace function public.rechercher_communes_lieu(p_texte text)
returns jsonb language sql stable set search_path = '' as $$
  with q as(select replace(public.texte_sans_accent(btrim(p_texte)),'-',' ') as texte),
  villes as(select c.code,c.nom,c.codes_postaux as "codesPostaux" from public.communes_geo c cross join q
    where char_length(q.texte) between 2 and 100 and starts_with(replace(public.texte_sans_accent(c.nom),'-',' '),q.texte)
    order by case when replace(public.texte_sans_accent(c.nom),'-',' ')=q.texte then 0 else 1 end,c.nom,c.code limit 6)
  select jsonb_build_object('prete',coalesce((select prete from public.communes_geo_etat where id=1),false),
    'villes',coalesce((select jsonb_agg(to_jsonb(villes)) from villes),'[]'::jsonb));
$$;
revoke all on function public.rechercher_communes_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_communes_lieu(text) to service_role;

-- Lecture privée appelée par le serveur : identité du visiteur issue de getUser().
-- Coordonnées jamais acceptées depuis les paramètres d'URL ni renvoyées au navigateur.
create function public.lister_fiches_clubs(
  p_recherche text default '', p_surface text default null, p_rayon integer default null,
  p_tri text default 'nom', p_visiteur uuid default null, p_page integer default 1
) returns jsonb language plpgsql stable set search_path = '' as $$
declare v_lat double precision; v_lon double precision; v_resultat jsonb;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if p_tri not in ('nom','nom_desc','distance','distance_desc') or p_tri is null then raise exception 'Tri invalide'; end if;
  if p_rayon is not null and p_rayon not in (10,25,50,100) then raise exception 'Rayon invalide'; end if;
  if p_visiteur is not null then
    select latitude,longitude into v_lat,v_lon from public.users
      where id=p_visiteur and not is_deleted and not is_blocked;
  end if;
  if (p_tri in ('distance','distance_desc') or p_rayon is not null) and (v_lat is null or v_lon is null) then
    raise exception 'Connectez-vous et indiquez votre lieu de jeu pour rechercher par distance';
  end if;
  with candidats as (
    select c.id,c.nom,c.nom_normalise,c.commune,c.code_postal,c.informations,c.latitude,c.longitude,c.edition_suspendue,
      case when v_lat is not null and v_lon is not null then public.distance_km(v_lat,v_lon,c.latitude,c.longitude) else null end as distance_km
    from public.clubs c where not c.archived
      and (coalesce(btrim(p_recherche),'')='' or position(public.texte_sans_accent(left(btrim(p_recherche),60)) in public.texte_sans_accent(concat_ws(' ',c.nom,c.commune,c.code_postal)))>0)
      and (p_surface is null or exists(select 1 from jsonb_array_elements(coalesce(c.informations->'terrains','[]'::jsonb)) t where t->>'surface'=p_surface))
  ), filtres as (
    select * from candidats where p_rayon is null or distance_km<=p_rayon
  ), page as (
    select * from filtres order by case when p_tri='distance' then distance_km end nulls last,
      case when p_tri='distance_desc' then distance_km end desc nulls last,
      case when p_tri='nom_desc' then nom_normalise end desc,nom_normalise,id
    limit 24 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*24
  )
  select jsonb_build_object('total',(select count(*) from filtres),'clubs',coalesce((select jsonb_agg(to_jsonb(page)-'nom_normalise') from page),'[]'::jsonb)) into v_resultat;
  return v_resultat;
end $$;
revoke all on function public.lister_fiches_clubs(text,text,integer,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.lister_fiches_clubs(text,text,integer,text,uuid,integer) to service_role;

-- Vérification avant signUp : éviter un compte bloqué sur des homonymes.
create or replace function public.verifier_club_lieu(p_nom text,p_code text,p_commune text)
returns text language sql stable set search_path = '' as $$
  select case when count(*)>1 then 'Plusieurs clubs de ce nom existent dans cette ville. Sélectionnez le vôtre dans la recherche.'
    when bool_or(c.archived) then 'Ce club est archivé.' else null end
  from public.clubs c where c.nom_normalise=p_nom and
    (c.code_commune=p_code or public.texte_sans_accent(c.commune)=public.texte_sans_accent(p_commune));
$$;
revoke all on function public.verifier_club_lieu(text,text,text) from public,anon,authenticated;
grant execute on function public.verifier_club_lieu(text,text,text) to service_role;

-- ============================================================
-- SNAPSHOT CONSOLIDÉ 1.13.2 — identique à la migration datée
-- ============================================================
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
