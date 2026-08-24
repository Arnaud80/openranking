-- Openranking — Migration incrémentale : photo de profil, genre et
-- préférence de mixité (défis + tournois).
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase (préprod d'abord,
-- puis prod une fois validé) — même convention que les migrations précédentes.
--
-- Rejouable sans risque sur les deux projets : les UPDATE de rattrapage
-- ci-dessous portent sur des UUID qui n'existent que sur préprod (le seed de
-- démonstration) ; sur prod ils ne matchent simplement rien.

begin;

-- ============================================================
-- 1. COLONNES
-- ============================================================

alter table public.users
  add column if not exists avatar_url text,
  add column if not exists avatar_source text
    check (avatar_source is null or avatar_source in ('google', 'facebook', 'twitter', 'upload')),
  add column if not exists sexe text check (sexe is null or sexe in ('F', 'M')),
  add column if not exists preference_mixite text not null default 'peu_importe'
    check (preference_mixite in ('peu_importe', 'non_mixte'));

-- `sexe` reste volontairement NULLABLE en base : handle_new_user() insère la
-- ligne public.users à la connexion OAuth sans formulaire intermédiaire, donc
-- rien ne garantit une valeur à ce moment-là pour ce chemin de création de
-- compte. Le caractère "obligatoire" demandé par le produit est appliqué côté
-- application, au moment où ça compte (créer/accepter un défi, s'inscrire à
-- un tournoi — cf. verifierCompatibiliteDefi/verifierCompatibiliteTournoi
-- dans src/lib/matching-preferences.ts), pas par une contrainte NOT NULL qui
-- casserait toute inscription OAuth.

-- `mixite` avec NOT NULL + DEFAULT sur un ADD COLUMN rétro-remplit déjà tous
-- les tournois existants à 'mixte' en une seule instruction — c'est
-- exactement le rattrapage demandé, pas besoin d'UPDATE séparé.
alter table public.tournaments
  add column if not exists mixite text not null default 'mixte'
    check (mixite in ('mixte', 'masculin', 'feminin'));

-- ============================================================
-- 2. RATTRAPAGE DU GENRE DES COMPTES EXISTANTS
-- ============================================================
-- Prod : tous les comptes réels actuels sont masculins (confirmé par
-- l'utilisateur). Préprod : les comptes réels de test sont également
-- masculins ; les 18 faux joueurs de supabase/seed_preprod.sql sont déduits
-- de leur prénom.

update public.users set sexe = 'M' where sexe is null;

update public.users set sexe = 'F' where id in (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', -- Camille Moreau
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003', -- Léa Fontaine
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0005', -- Julie Roy
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0007', -- Sarah Dubois
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0009', -- Manon Blanc
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0011', -- Clara Morel
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0013', -- Emma Lambert
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0015', -- Chloé Mercier
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0017'  -- Laura Roussel
);

-- ============================================================
-- 3. STOCKAGE DES PHOTOS DE PROFIL
-- ============================================================
-- Bucket public en lecture (les photos sont visibles partout où un joueur
-- apparaît, comme pseudo/ELO) ; limite de taille/type au niveau du bucket
-- comme filet de sécurité — le client redimensionne déjà l'image à 512×512
-- avant l'envoi (src/components/avatar-upload-card.tsx).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Lecture publique des avatars" on storage.objects;
create policy "Lecture publique des avatars" on storage.objects
  for select using (bucket_id = 'avatars');

-- Chemin de stockage : avatars/{user_id}/avatar.jpg — chaque utilisateur ne
-- peut écrire que dans son propre dossier (premier segment du chemin =
-- auth.uid()).
drop policy if exists "Chacun gère son propre avatar" on storage.objects;
create policy "Chacun gère son propre avatar" on storage.objects
  for all using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);

-- ============================================================
-- 4. handle_new_user() — capture la photo + le genre/préférence à l'inscription
-- ============================================================
-- Étend le trigger existant (cf. schema.sql) : lit désormais aussi la photo
-- de profil fournie par le fournisseur OAuth (avatar_url/picture selon le
-- provider, aucune des deux n'est jamais fournie par l'inscription
-- email/mot de passe) ainsi que sexe/preference_mixite saisis dès /signup
-- (jamais fournis par OAuth).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo text;
  v_classement_federal text;
  v_elo_initial numeric;
  v_prenom text;
  v_nom text;
  v_telephone text;
  v_whatsapp text;
  v_facebook text;
  v_contact_prefere text;
  v_numero_licence text;
  v_avatar_url text;
  v_avatar_source text;
  v_sexe text;
  v_preference_mixite text;
begin
  if new.raw_user_meta_data->>'user_name' is not null then
    v_pseudo := new.raw_user_meta_data->>'user_name';
  else
    v_pseudo := split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 6);
  end if;

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

  v_prenom := nullif(new.raw_user_meta_data->>'prenom', '');
  v_nom := nullif(new.raw_user_meta_data->>'nom', '');
  v_telephone := nullif(new.raw_user_meta_data->>'telephone', '');
  v_whatsapp := case
    when (new.raw_user_meta_data->>'whatsapp_meme_numero')::boolean is true then v_telephone
    else null
  end;
  v_facebook := nullif(new.raw_user_meta_data->>'facebook', '');
  v_contact_prefere := nullif(new.raw_user_meta_data->>'contact_prefere', '');
  v_numero_licence := nullif(new.raw_user_meta_data->>'numero_licence', '');

  v_sexe := nullif(new.raw_user_meta_data->>'sexe', '');
  v_preference_mixite := coalesce(nullif(new.raw_user_meta_data->>'preference_mixite', ''), 'peu_importe');

  -- Photo de profil : jamais fournie par /signup (email/mot de passe), donc
  -- ces clés ne sont présentes que pour un compte créé via OAuth.
  v_avatar_url := nullif(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'), '');
  if v_avatar_url is not null then
    v_avatar_source := new.raw_app_meta_data->>'provider';
  end if;

  if v_contact_prefere = 'telephone' and v_telephone is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'whatsapp' and v_whatsapp is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'facebook' and v_facebook is null then
    v_contact_prefere := null;
  end if;

  insert into public.users (
    id, pseudo, email, prenom, nom, telephone, whatsapp, facebook, contact_prefere,
    numero_licence, classement_federal, avatar_url, avatar_source, sexe, preference_mixite
  )
  values (
    new.id, v_pseudo, new.email, v_prenom, v_nom, v_telephone, v_whatsapp, v_facebook,
    v_contact_prefere, v_numero_licence, v_classement_federal, v_avatar_url, v_avatar_source,
    v_sexe, v_preference_mixite
  )
  on conflict (id) do nothing;

  select elo_initial into v_elo_initial
  from public.federal_ranking_elo_mapping
  where classement_federal = v_classement_federal;

  insert into public.sport_profiles (user_id, sport, elo_rating)
  values (new.id, 'tennis', coalesce(v_elo_initial, 1100))
  on conflict (user_id, sport) do nothing;

  return new;
end;
$$;

-- ============================================================
-- 5. get_public_profiles() — expose avatar_url / sexe / preference_mixite
-- ============================================================
-- avatar_url et sexe rejoignent les colonnes déjà publiques (pseudo, prénom,
-- nom, club, classement_federal) : nécessaires pour afficher photo et genre
-- partout où un joueur apparaît publiquement. preference_mixite est publique
-- pour la même raison qu'un adversaire potentiel doit pouvoir comprendre
-- pourquoi un défi est refusé/grisé — contrairement aux champs de contact
-- (email/téléphone/whatsapp/facebook), qui restent gatés sur auth.uid().
drop function if exists public.get_public_profiles(uuid[]);

create function public.get_public_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  pseudo text,
  prenom text,
  nom text,
  club text,
  classement_federal text,
  avatar_url text,
  sexe text,
  preference_mixite text,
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
    u.avatar_url, u.sexe, u.preference_mixite,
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
