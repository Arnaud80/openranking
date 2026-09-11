-- Openranking — Migration incrémentale : expiration automatique des matchs de
-- défi jamais joués
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Un match né d'un défi accepté mais jamais joué (score_propose toujours
-- null) n'avait jusqu'ici aucune échéance : contrairement à un défi encore
-- "pending" (72h, delai_reponse_defi_heures) ou à un score déjà proposé (72h,
-- delai_validation_score_heures), rien ne le faisait jamais expirer — il
-- bloquait donc indéfiniment tout nouveau défi entre les deux mêmes joueurs
-- (règle anti-double-engagement de createChallenge/getDefiPossibilite, cf.
-- CLAUDE.md) sans être visible nulle part comme "en attente".
--
-- Cf. relancerOuAnnulerMatchsNonJoues dans src/lib/matches.ts : relance les
-- deux joueurs à J+7/14/21/28/29/30 (comptés depuis matches.created_at,
-- date d'acceptation du défi), puis annule le match (statut -> 'annule',
-- jamais un DELETE — même convention que tournaments.ts/account.ts) une fois
-- delai_premier_score_heures dépassé sans score saisi.

insert into public.admin_settings (cle, valeur, description) values
  ('delai_premier_score_heures', '720'::jsonb, 'Délai (en heures) après acceptation d''un défi sans qu''aucun score ne soit saisi, avant annulation automatique du match')
on conflict (cle) do nothing;
