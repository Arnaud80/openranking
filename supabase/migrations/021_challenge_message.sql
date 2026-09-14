-- Openranking — Migration incrémentale : message personnel attaché à un défi.
--
-- Lors de la création d'un défi, le challenger peut joindre un mot à son
-- invitation ("Dispo samedi matin au club ?"). Ce message est repris dans
-- l'email de notification envoyé à l'adversaire et affiché partout où le
-- défi apparaît (accueil, /challenges, côté challenger comme adversaire).
--
-- Colonne nullable : tous les défis existants (et tout défi envoyé sans
-- message, ce qui reste le cas par défaut) valent NULL. La longueur est
-- bornée côté base en plus de la validation applicative — la contrainte est
-- le seul garde-fou contre une écriture directe via l'API PostgREST, la RLS
-- ne faisant pas de granularité colonne (cf. AGENTS.md, checklist sécurité).
-- Pas de trigger de protection ici, contrairement aux colonnes compétitives
-- (ELO, statut de match) : le message appartient au challenger, qui a déjà
-- le droit d'écrire sa propre ligne de défi.

begin;

alter table public.challenges
  add column if not exists message text
  check (message is null or char_length(message) <= 500);

comment on column public.challenges.message is
  'Message personnel facultatif écrit par le challenger, repris dans l''email de notification et affiché avec le défi.';

commit;
