-- Openranking — Migration incrémentale : date limite d'inscription
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Ajoute la colonne permettant à l'organisateur de fixer une date limite
-- d'inscription. Passé cette date (jour inclus), la page tournoi tente de
-- générer automatiquement le tirage (poules/tableau) et les premiers matchs
-- à la prochaine visite de l'organisateur — cf. autoGenerateIfDeadlinePassed
-- dans src/lib/tournaments.ts. Aucun changement RLS/RPC nécessaire : la
-- génération réutilise generate_tournament_matches (004) telle quelle, qui
-- exige déjà auth.uid() = organisateur_id.

alter table public.tournaments
  add column if not exists date_limite_inscription date;

comment on column public.tournaments.date_limite_inscription is
  'Dernier jour où les inscriptions sont prises en compte (inclus). Passé cette date, generate_tournament_matches est appelée automatiquement (cf. autoGenerateIfDeadlinePassed).';
