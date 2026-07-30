-- Openranking — Migration incrémentale : abandon en cours de match
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Un match peut se terminer par l'abandon d'un des deux joueurs avant la fin
-- normale (score incomplet, ex. "6-2 2-0"). Dans ce cas le vainqueur est
-- l'autre joueur, quel que soit le score déjà joué — cf. proposerScore/
-- contreProposer/validerScore/saisirScoreOrganisateur/relancerOuValiderAuto
-- dans src/lib/matches.ts, qui court-circuitent la détermination normale du
-- vainqueur (vainqueurScore) dès que cette colonne est renseignée, au profit
-- de vainqueurAbandon (src/lib/score.ts).

alter table public.matches
  add column if not exists abandon_par_id uuid references public.users(id);

comment on column public.matches.abandon_par_id is
  'Renseigné si le match s''est terminé par l''abandon d''un joueur avant la fin normale : identifiant du joueur qui a abandonné (l''autre est déclaré vainqueur, quel que soit score_propose).';
