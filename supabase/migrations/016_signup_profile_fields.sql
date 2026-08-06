-- Openranking — Migration incrémentale : le formulaire /signup récupère
-- désormais les mêmes informations que la page /profile (prénom, nom,
-- téléphone, WhatsApp, Facebook, moyen de contact préféré, numéro de
-- licence), en plus du pseudo/email/mot de passe/classement fédéral déjà
-- collectés. Toutes les colonnes visées existent déjà sur public.users
-- (cf. schema.sql / migration 012) — rien à ALTER ici, uniquement
-- l'extension de handle_new_user() pour lire ces nouvelles clés depuis
-- raw_user_meta_data à la création du compte.
--
-- OAuth ne fournit jamais ces clés, elles restent alors null comme avant
-- cette extension et se saisissent depuis /profile.

begin;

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
begin
  if new.raw_user_meta_data->>'user_name' is not null then
    v_pseudo := new.raw_user_meta_data->>'user_name';
  else
    v_pseudo := split_part(new.email, '@', 1) || '_' || substr(new.id::text, 1, 6);
  end if;

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

  -- Champs de profil facultatifs saisis dès /signup (cf. src/components/signup-form.tsx) —
  -- OAuth ne les fournit jamais, ils restent alors null comme avant cette
  -- extension et se saisissent depuis /profile.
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

  -- Même garde-fou de cohérence que modifierCoordonnees côté /profile : le
  -- moyen de contact préféré doit pointer vers un champ effectivement
  -- renseigné (email l'est toujours à l'inscription).
  if v_contact_prefere = 'telephone' and v_telephone is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'whatsapp' and v_whatsapp is null then
    v_contact_prefere := null;
  elsif v_contact_prefere = 'facebook' and v_facebook is null then
    v_contact_prefere := null;
  end if;

  insert into public.users (
    id, pseudo, email, prenom, nom, telephone, whatsapp, facebook, contact_prefere,
    numero_licence, classement_federal
  )
  values (
    new.id, v_pseudo, new.email, v_prenom, v_nom, v_telephone, v_whatsapp, v_facebook,
    v_contact_prefere, v_numero_licence, v_classement_federal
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

commit;
