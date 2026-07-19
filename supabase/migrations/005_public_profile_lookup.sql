-- Openranking — Migration incrémentale : lecture publique du pseudo/nom des joueurs
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Contexte : public.users n'est lisible que par son propriétaire (policy
-- "auth.uid() = id"), un choix MVP jamais complété par la "vue dédiée"
-- annoncée en commentaire dans schema.sql ("cf. iteration 2"). Conséquence
-- concrète : toute jointure imbriquée `users(pseudo, prenom, nom)` sur un
-- AUTRE utilisateur que le viewer renvoie null côté PostgREST/RLS, et
-- nomAffiche() retombe sur le générique "Joueur" — observé sur l'organisateur
-- et les participants d'un tournoi vus par un tiers, mais le même problème
-- touche aussi le classement public, les adversaires de défis/matchs, etc.
--
-- Plutôt que d'ouvrir tout public.users en lecture publique (ce qui
-- exposerait email/téléphone/numéro de licence à n'importe qui, RLS étant le
-- seul rempart réel puisque la clé anon est côté client), on expose une RPC
-- security definer ne retournant QUE les colonnes déjà affichées partout
-- publiquement dans l'app (pseudo, prénom, nom) — même motif que
-- pseudo_disponible() : contourne RLS de façon contrôlée, sans rien exposer
-- de plus que ce qu'elle renvoie explicitement.

begin;

create or replace function public.get_public_profiles(p_user_ids uuid[])
returns table (id uuid, pseudo text, prenom text, nom text)
language sql
security definer
set search_path = public
stable
as $$
  select u.id, u.pseudo, u.prenom, u.nom
  from public.users u
  where u.id = any(p_user_ids);
$$;

commit;
