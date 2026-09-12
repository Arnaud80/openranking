-- Openranking — Migration incrémentale : format de jeu des matchs d'un
-- tournoi.
--
-- Jusqu'ici, un seul format de score existait : 2 sets gagnants classiques
-- (best of 3, cf. src/lib/score.ts). Un second format est ajouté — 2 sets
-- gagnants avec un 3e set joué en super tie-break (10 points, 2 points
-- d'écart minimum) — sélectionnable à la création d'un tournoi
-- (`format_jeu`, aux côtés de `format` qui décrit lui le format du tableau
-- — poule/élimination directe, une notion différente et déjà existante).
--
-- Le format par défaut reste le classique (`FORMAT_JEU_PAR_DEFAUT` dans
-- score.ts) : un match né d'un défi ou déclaré directement (hors tournoi)
-- n'a pas de sélecteur et utilise toujours ce défaut. `not null default
-- 'deux_sets_gagnants'` rattrape aussi tous les tournois déjà créés en
-- préprod et en production, sans backfill séparé à écrire — même mécanique
-- que `tournaments.mixite` (migration 018) : la colonne se retro-remplit
-- d'elle-même sur les lignes existantes dans le même ADD COLUMN.
--
-- Fixé à la création, jamais modifiable ensuite (même posture que
-- `mixite` — cf. CLAUDE.md) : aucun contrôle d'édition n'est ajouté côté
-- panneau d'édition du tournoi. Non compétitif/sensible (contrairement à
-- l'ELO ou au statut d'un match) : pas de trigger de protection nécessaire,
-- la policy UPDATE existante sur `tournaments` (organisateur uniquement)
-- suffit tant que l'application elle-même n'expose aucun moyen de le
-- modifier après coup.

begin;

alter table public.tournaments
  add column if not exists format_jeu text not null default 'deux_sets_gagnants'
    check (format_jeu in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break'));

comment on column public.tournaments.format_jeu is
  'Format de score des matchs du tournoi (2 sets gagnants classiques, ou avec super tie-break en 10 points au 3e set) — fixé à la création, non modifiable ensuite.';

commit;
