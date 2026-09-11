-- Openranking — Migration incrémentale : date réelle du match + message
-- personnel facultatif, saisis avec le score.
--
-- Jusqu'ici, aucune date de rencontre n'était enregistrée : les quelques
-- écrans qui affichaient "une" date pour un match (ex. "Derniers matchs" sur
-- /players/[id]) n'avaient que matches.updated_at à montrer, qui reflète le
-- moment où le score a été *validé*, pas celui où le match a réellement eu
-- lieu — un écart de plusieurs jours n'est pas rare (score saisi en retard,
-- validation automatique après 72h...). date_jouee comble ce manque : saisie
-- par celui qui entre le score (proposerScore/contreProposer/
-- saisirScoreOrganisateur, cf. ScoreEntryForm), toujours modifiable par la
-- saisie suivante sur le même match (contre-proposition), jamais dans le
-- futur (contrôle applicatif, cf. src/lib/match-date.ts).
--
-- message_score reprend le même principe que challenges.message (migration
-- 021) : un petit mot personnel facultatif joint à la saisie du score,
-- repris dans l'email de notification à l'adversaire et affiché sur "Score à
-- valider". Plafonné à 300 caractères (plus court que les 500 du message de
-- défi — "petit message" côté produit).
--
-- Les deux colonnes sont nullables : tout match déjà saisi avant cette
-- migration reste NULL sur les deux, aucun backfill n'est tenté (rien ne
-- permet de deviner la date réelle ou un message pour ces matchs passés).
-- Pas de trigger de protection : ni l'une ni l'autre n'est une donnée
-- compétitive (ELO, statut, vainqueur) — les deux appartiennent aux joueurs
-- du match (ou à l'organisateur du tournoi), qui ont déjà le droit d'écrire
-- leur propre ligne via la policy UPDATE existante sur matches.

begin;

alter table public.matches
  add column if not exists date_jouee date,
  add column if not exists message_score text
    check (message_score is null or char_length(message_score) <= 300);

comment on column public.matches.date_jouee is
  'Date réelle de la rencontre, saisie avec le score — distincte de updated_at (date de validation).';
comment on column public.matches.message_score is
  'Petit mot personnel facultatif joint à la saisie du score, repris dans l''email de notification.';

commit;
