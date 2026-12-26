-- Openranking — Jeu de données de démonstration pour l'environnement PRÉPROD
--
-- À exécuter UNE FOIS dans le SQL Editor du projet Supabase préprod (jamais en
-- production). Le script est ré-exécutable sans erreur (ON CONFLICT DO NOTHING
-- partout où c'est pertinent) au cas où tu voudrais relancer après un ajustement.
--
-- Contenu : 18 faux joueurs (profils ELO variés, du "NC" au haut niveau),
-- 3 tournois (un passé avec résultats, deux à venir), et une dizaine de défis
-- directs à différents statuts (en attente, acceptés, refusés, expirés, en
-- litige). De quoi voir un classement, des tournois et des défis qui ont l'air
-- vivants sur l'UI.
--
-- Ces comptes utilisateurs sont insérés directement dans auth.users avec un
-- mot de passe factice : ils ne sont PAS utilisables pour se connecter (pas de
-- vrai OAuth derrière), ils servent uniquement à peupler les données lisibles
-- publiquement (classement, tournois). Pour voir les pages "Mes défis" /
-- "Profil" peuplées avec TON compte, connecte-toi une fois sur la préprod puis
-- demande-moi un petit script de complément qui ajoute des défis impliquant
-- ton user_id réel.

begin;
-- Script de provisioning privilégié, même posture que les batchs service-role.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

create extension if not exists pgcrypto;

-- ============================================================
-- 1. FAUX JOUEURS (auth.users → déclenche public.users via le trigger existant)
-- ============================================================
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, reauthentication_token
) values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', 'authenticated', 'authenticated', 'camille.moreau@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'authenticated', 'authenticated', 'thomas.girard@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003', 'authenticated', 'authenticated', 'lea.fontaine@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0004', 'authenticated', 'authenticated', 'karim.benali@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', 'authenticated', 'authenticated', 'julie.roy@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006', 'authenticated', 'authenticated', 'nicolas.petit@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007', 'authenticated', 'authenticated', 'sarah.dubois@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'authenticated', 'authenticated', 'antoine.leroy@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0009', 'authenticated', 'authenticated', 'manon.blanc@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0010', 'authenticated', 'authenticated', 'hugo.simon@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', 'authenticated', 'authenticated', 'clara.morel@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0012', 'authenticated', 'authenticated', 'mathieu.faure@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0013', 'authenticated', 'authenticated', 'emma.lambert@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'authenticated', 'authenticated', 'lucas.bonnet@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0015', 'authenticated', 'authenticated', 'chloe.mercier@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0016', 'authenticated', 'authenticated', 'paul.dumont@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', 'authenticated', 'authenticated', 'laura.roussel@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0018', 'authenticated', 'authenticated', 'victor.giraud@openranking-preprod.test', crypt('preprod-seed-not-usable', gen_salt('bf')), now(), '{"provider":"seed","providers":["seed"]}', '{}', now(), now(), '', '', '', '', '', '')
on conflict (id) do nothing;

-- Le trigger on_auth_user_created a créé une ligne public.users avec un pseudo
-- générique (email + suffixe d'id). On la complète avec des données réalistes.
update public.users set pseudo = v.pseudo, nom = v.nom, prenom = v.prenom, club = v.club, classement_federal = v.classement_federal
from (values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001'::uuid, 'camille_m',     'Moreau',  'Camille', 'TC Lyon 8',              '15/1'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002'::uuid, 'tom_girard',    'Girard',  'Thomas',  'US Métro',               '15/3'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003'::uuid, 'lea_smash',     'Fontaine','Léa',     'TC Annecy',              '5/6'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0004'::uuid, 'karim_topspin', 'Benali',  'Karim',   'AS Marseille Tennis',    '30/1'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005'::uuid, 'juju_ace',      'Roy',     'Julie',   'TC Bordeaux',            '4/6'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006'::uuid, 'nico_petit',    'Petit',   'Nicolas', 'TC Lille',               '0'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007'::uuid, 'sarah_d',       'Dubois',  'Sarah',   'TC Nantes',              '30/3'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008'::uuid, 'toine_le_roi',  'Leroy',   'Antoine', 'US Métro',               '15'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0009'::uuid, 'manon_b',       'Blanc',   'Manon',   'TC Rennes',              'NC'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0010'::uuid, 'hugo_serve',    'Simon',   'Hugo',    'TC Toulouse',            '-2/6'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011'::uuid, 'clara_m',       'Morel',   'Clara',   'TC Lyon 8',              '15/2'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0012'::uuid, 'matt_faure',    'Faure',   'Mathieu', 'AS Marseille Tennis',    '5/6'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0013'::uuid, 'emma_l',        'Lambert', 'Emma',    'TC Bordeaux',            '30/5'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014'::uuid, 'lucas_smash',   'Bonnet',  'Lucas',   'TC Nantes',              '3/6'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0015'::uuid, 'chloe_m',       'Mercier', 'Chloé',   'TC Annecy',              '15/4'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0016'::uuid, 'paul_d',        'Dumont',  'Paul',    'TC Lille',               '30/2'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017'::uuid, 'laura_r',       'Roussel', 'Laura',   'US Métro',               '1/6'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0018'::uuid, 'victor_g',      'Giraud',  'Victor',  'TC Rennes',              '40')
) as v(id, pseudo, nom, prenom, club, classement_federal)
where public.users.id = v.id;

-- ============================================================
-- 2. PROFILS SPORTIFS (tennis) — ELO étalé de "NC" débutant à joueur classé
-- ============================================================
insert into public.sport_profiles (user_id, sport, elo_rating, elo_k_factor, nb_matchs_joues) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', 'tennis', 1620, 16, 34),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'tennis', 1480, 16, 22),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003', 'tennis', 1340, 32, 15),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0004', 'tennis', 1260, 32, 9),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', 'tennis', 1710, 16, 41),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006', 'tennis', 1890, 16, 55),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007', 'tennis', 1180, 32, 6),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'tennis', 1560, 16, 27),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0009', 'tennis', 950,  32, 2),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0010', 'tennis', 2010, 16, 78),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', 'tennis', 1440, 32, 19),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0012', 'tennis', 1350, 32, 16),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0013', 'tennis', 1080, 32, 4),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'tennis', 1770, 16, 47),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0015', 'tennis', 1400, 32, 17),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0016', 'tennis', 1230, 32, 8),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', 'tennis', 1830, 16, 51),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0018', 'tennis', 1020, 32, 3)
on conflict (user_id, sport) do nothing;

-- ============================================================
-- 3. TOURNOIS
-- ============================================================
insert into public.tournaments (id, nom, organisateur_id, sport, type, format, date_debut, date_fin, max_participants, inscriptions_ouvertes) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'Tournoi d''été TC Lyon 8', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', 'tennis', 'ouvert', 'poule', '2026-08-01', '2026-08-15', 8, true),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', 'Coupe des Métros',         'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'tennis', 'prive',  'poule', '2026-06-01', '2026-06-10', 4, false),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0003', 'Défi inter-clubs Bordeaux/Nantes', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', 'tennis', 'ouvert', 'poule', '2026-09-01', '2026-09-20', 10, true)
on conflict (id) do nothing;

insert into public.tournament_participants (tournament_id, user_id, statut) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0012', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0015', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0016', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0013', 'inscrit'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0009', 'inscrit')
on conflict (tournament_id, user_id) do nothing;

-- ============================================================
-- 4. DÉFIS DIRECTS (statuts variés : en attente, acceptés, refusé, expiré)
-- ============================================================
insert into public.challenges (id, challenger_id, opponent_id, sport, statut, distance_km, expires_at) values
  ('dddddddd-dddd-dddd-dddd-dddddddd0001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', 'tennis', 'pending',  8,   now() + interval '2 days'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0004', 'tennis', 'pending',  15,  now() + interval '3 days'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0013', 'tennis', 'pending',  4,   now() + interval '1 day'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0010', 'tennis', 'accepted', 12.5, now() - interval '5 days'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', 'tennis', 'accepted', 6,   now() - interval '2 days'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0009', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0016', 'tennis', 'refused',  null, now() - interval '1 day'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0007', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0012', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0015', 'tennis', 'expired',  null, now() - interval '4 days'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0008', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0018', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007', 'tennis', 'pending',  null, now() + interval '2 days'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0009', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'tennis', 'accepted', 340, now() - interval '1 day'),
  ('dddddddd-dddd-dddd-dddd-dddddddd0010', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'tennis', 'accepted', 3,   now() - interval '3 days')
on conflict (id) do nothing;

-- ============================================================
-- 5. MATCHS — 4 matchs de la Coupe des Métros (tournoi passé) + 4 défis directs
-- ============================================================
insert into public.matches (id, tournament_id, challenge_id, joueur1_id, joueur2_id, score_propose, propose_par_id, vainqueur_id, statut, nb_rappels_envoyes) values
  ('cccccccc-cccc-cccc-cccc-cccccccc0001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', null, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', '6-3 6-2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'valide', 0),
  ('cccccccc-cccc-cccc-cccc-cccccccc0002', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', null, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', '4-6 6-4 10-7', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', 'valide', 0),
  ('cccccccc-cccc-cccc-cccc-cccccccc0003', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', null, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0008', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', null, null, null, 'en_attente', 1),
  ('cccccccc-cccc-cccc-cccc-cccccccc0004', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbb0002', null, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', '6-7 6-2 4-6', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', null, 'litige', 2),
  ('cccccccc-cccc-cccc-cccc-cccccccc0005', null, 'dddddddd-dddd-dddd-dddd-dddddddd0004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0010', '6-4 6-3', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0006', 'valide', 0),
  ('cccccccc-cccc-cccc-cccc-cccccccc0006', null, 'dddddddd-dddd-dddd-dddd-dddddddd0005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017', '7-6 4-6 10-8', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', 'valide', 0),
  ('cccccccc-cccc-cccc-cccc-cccccccc0007', null, 'dddddddd-dddd-dddd-dddd-dddddddd0009', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0014', null, null, null, 'en_attente', 0),
  ('cccccccc-cccc-cccc-cccc-cccccccc0008', null, 'dddddddd-dddd-dddd-dddd-dddddddd0010', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', '6-2 3-6 5-7', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', null, 'litige', 1)
on conflict (id) do nothing;

-- Relie les défis acceptés à leur match
update public.challenges set match_id = m.id
from (values
  ('dddddddd-dddd-dddd-dddd-dddddddd0004'::uuid, 'cccccccc-cccc-cccc-cccc-cccccccc0005'::uuid),
  ('dddddddd-dddd-dddd-dddd-dddddddd0005'::uuid, 'cccccccc-cccc-cccc-cccc-cccccccc0006'::uuid),
  ('dddddddd-dddd-dddd-dddd-dddddddd0009'::uuid, 'cccccccc-cccc-cccc-cccc-cccccccc0007'::uuid),
  ('dddddddd-dddd-dddd-dddd-dddddddd0010'::uuid, 'cccccccc-cccc-cccc-cccc-cccccccc0008'::uuid)
) as m(challenge_id, id)
where public.challenges.id = m.challenge_id;

commit;
