-- Openranking — Migration incrémentale : ajoute club à get_public_profiles
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Le classement public (src/lib/classement.ts) affiche aussi le club du
-- joueur, déjà public par construction (colonne affichée sans restriction
-- particulière dans le classement) — get_public_profiles (005) ne renvoyait
-- que pseudo/prénom/nom, insuffisant pour corriger le classement qui montrait
-- "Joueur" pour tout le monde comme les pages tournois avant elles.
--
-- `create or replace function` ne peut pas changer le type de retour d'une
-- fonction existante (RETURNS TABLE avec une colonne en plus) : on la
-- supprime puis on la recrée.

begin;

drop function if exists public.get_public_profiles(uuid[]);

create function public.get_public_profiles(p_user_ids uuid[])
returns table (id uuid, pseudo text, prenom text, nom text, club text)
language sql
security definer
set search_path = public
stable
as $$
  select u.id, u.pseudo, u.prenom, u.nom, u.club
  from public.users u
  where u.id = any(p_user_ids);
$$;

commit;
