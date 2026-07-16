-- Openranking — Migration incrémentale : login par email/mot de passe
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (préprod, puis prod une fois validé) — contrairement à supabase/schema.sql
-- qui ne s'applique qu'à un projet neuf, ce script complète une base
-- existante sans recréer les tables. Ré-exécutable sans erreur.
--
-- L'inscription par email/mot de passe passe par supabase.auth.signUp(), qui
-- déclenche le même trigger handle_new_user() que l'OAuth (aucune migration
-- nécessaire de ce côté). En revanche, le pseudo choisi par l'utilisateur est
-- transmis en métadonnée (user_name) et inséré tel quel dans public.users,
-- dont la colonne pseudo est unique — une collision ferait échouer tout le
-- trigger (et donc l'inscription entière) avec une erreur Postgres peu
-- claire côté client. public.users n'étant pas lisible publiquement (RLS :
-- seul auth.uid() = id), le client ne peut pas vérifier la disponibilité du
-- pseudo par une simple lecture ; on expose donc une RPC dédiée, minimale,
-- sur le modèle de apply_elo_update (security definer pour un accès
-- cross-utilisateur contrôlé, sans rien exposer d'autre que le booléen).

begin;

create or replace function public.pseudo_disponible(p_pseudo text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select not exists (select 1 from public.users where pseudo = p_pseudo);
$$;

-- handle_new_user() suffixait systématiquement le pseudo d'un fragment de
-- l'id (ex: "qa_openranking_test_286c86"), y compris quand user_name était
-- fourni explicitement — pensé à l'origine uniquement pour le repli OAuth
-- sans nom d'utilisateur. Avec l'inscription par email/mot de passe, où le
-- pseudo est un choix délibéré vérifié par pseudo_disponible ci-dessus, ce
-- suffixe automatique cassait l'attente (le pseudo stocké ne correspondait
-- jamais à celui saisi). Le suffixe ne s'applique donc plus qu'au repli
-- (aucun user_name fourni) ; comportement OAuth existant inchangé dans ce cas.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo text;
begin
  if new.raw_user_meta_data->>'user_name' is not null then
    v_pseudo := new.raw_user_meta_data->>'user_name';
  else
    v_pseudo := split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 6);
  end if;

  insert into public.users (id, pseudo, email)
  values (new.id, v_pseudo, new.email)
  on conflict (id) do nothing;

  return new;
end;
$$;

commit;
