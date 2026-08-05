-- Openranking — Migration incrémentale : expose les moyens de contact et
-- is_deleted via get_public_profiles, réservés aux utilisateurs CONNECTÉS.
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Contrairement à 005/006/008, cette extension ajoute délibérément des
-- colonnes jusqu'ici exclues (email, telephone) — décision produit : ces
-- champs (+ whatsapp/facebook/contact_prefere) doivent être visibles par
-- "tous les joueurs connectés", pas seulement affichés publiquement comme
-- pseudo/prénom/nom/club/classement_federal.
--
-- ATTENTION : get_public_profiles n'a aucun grant/revoke explicite dans
-- schema.sql, et pseudo_disponible() est volontairement appelable avant
-- connexion (signup) — preuve que les fonctions de ce schéma sont
-- exécutables par le rôle anon par défaut. /classement et /tournaments
-- appellent get_public_profiles SANS vérifier l'authentification (navigation
-- publique volontaire). Sans garde-fou, les nouvelles colonnes seraient donc
-- lisibles par n'importe quel visiteur anonyme via la clé anon — on renvoie
-- donc NULL pour les colonnes de contact quand auth.uid() est null, plutôt
-- que de restreindre l'appel de la fonction entière (qui doit rester
-- appelable anonymement pour pseudo/prénom/nom/club/classement_federal).
--
-- numero_licence reste volontairement exclu (aucun besoin produit de
-- l'exposer, y compris aux utilisateurs connectés).
--
-- `create or replace function` ne peut pas changer le type de retour d'une
-- fonction existante (RETURNS TABLE avec des colonnes en plus) : on la
-- supprime puis on la recrée.

begin;

drop function if exists public.get_public_profiles(uuid[]);

create function public.get_public_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  pseudo text,
  prenom text,
  nom text,
  club text,
  classement_federal text,
  email text,
  telephone text,
  whatsapp text,
  facebook text,
  contact_prefere text,
  is_deleted boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    u.id, u.pseudo, u.prenom, u.nom, u.club, u.classement_federal,
    case when auth.uid() is not null then u.email else null end,
    case when auth.uid() is not null then u.telephone else null end,
    case when auth.uid() is not null then u.whatsapp else null end,
    case when auth.uid() is not null then u.facebook else null end,
    case when auth.uid() is not null then u.contact_prefere else null end,
    u.is_deleted
  from public.users u
  where u.id = any(p_user_ids);
$$;

commit;
