-- Openranking — Migration incrémentale : ajoute classement_federal à get_public_profiles
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Besoin : afficher le classement fédéral déclaré (ex: "15/1", "NC") en
-- info-bulle sur l'ELO de chaque participant d'un tournoi. Comme pseudo/nom/
-- club (005, 006), cette colonne vit sur public.users qui n'est pas lisible
-- publiquement (RLS : auth.uid() = id) — get_public_profiles est le seul
-- moyen de la lire pour un tiers.
--
-- `create or replace function` ne peut pas changer le type de retour d'une
-- fonction existante (RETURNS TABLE avec une colonne en plus) : on la
-- supprime puis on la recrée.

begin;

drop function if exists public.get_public_profiles(uuid[]);

create function public.get_public_profiles(p_user_ids uuid[])
returns table (id uuid, pseudo text, prenom text, nom text, club text, classement_federal text)
language sql
security definer
set search_path = public
stable
as $$
  select u.id, u.pseudo, u.prenom, u.nom, u.club, u.classement_federal
  from public.users u
  where u.id = any(p_user_ids);
$$;

commit;
