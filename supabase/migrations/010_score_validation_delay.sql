-- Openranking — Migration incrémentale : validation auto du score par délai
-- écoulé plutôt que par nombre de rappels
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Remplace la règle "3 rappels sans réaction" par une règle "72h sans
-- réaction" pour la validation automatique d'un score non contesté — cf.
-- relancerOuValiderAuto dans src/lib/matches.ts, qui compare désormais le
-- temps écoulé depuis matches.updated_at (dernière proposition ou
-- contre-proposition) à ce délai plutôt que matches.nb_rappels_envoyes à un
-- seuil de rappels. La colonne nb_rappels_envoyes est conservée telle
-- quelle (purement informative désormais, incrémentée à chaque relance).

delete from public.admin_settings where cle = 'nb_rappels_avant_validation_auto';

insert into public.admin_settings (cle, valeur, description) values
  ('delai_validation_score_heures', '72'::jsonb, 'Délai (en heures) sans réaction avant validation automatique d''un score non contesté')
on conflict (cle) do nothing;
