-- Connexion X (OAuth 2.0). GoTrue enregistre le provider `x`.
-- `twitter` reste accepté : c'était l'identifiant OAuth 1.0a.
-- La liste élargie ne rejette aucune valeur déjà stockée.

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_attribute att
      on att.attrelid = con.conrelid
     and att.attnum = any (con.conkey)
    where con.conrelid = 'public.users'::regclass
      and con.contype = 'c'
      and att.attname = 'avatar_source'
  loop
    execute format('alter table public.users drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.users
  add constraint users_avatar_source_check
  check (avatar_source is null or avatar_source in ('google', 'facebook', 'twitter', 'x', 'upload'));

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
  v_complet text;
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
  -- Identifiant technique unique. Jamais affiché : l'identité publique est
  -- le prénom et le nom. On ignore user_name, qu'un client pourrait encore envoyer.
  v_pseudo := 'j_' || replace(new.id::text, '-', '');

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

  -- Prénom et nom : formulaire d'inscription, sinon métadonnées Google.
  v_prenom := nullif(btrim(new.raw_user_meta_data->>'prenom'), '');
  v_nom := nullif(btrim(new.raw_user_meta_data->>'nom'), '');
  if v_prenom is null then
    v_prenom := nullif(btrim(new.raw_user_meta_data->>'given_name'), '');
  end if;
  if v_nom is null then
    v_nom := nullif(btrim(new.raw_user_meta_data->>'family_name'), '');
  end if;
  if v_prenom is null or v_nom is null then
    v_complet := nullif(btrim(coalesce(
      new.raw_user_meta_data->>'name',
      new.raw_user_meta_data->>'full_name'
    )), '');
    if v_complet is not null and position(' ' in v_complet) > 1 then
      if v_prenom is null then
        v_prenom := split_part(v_complet, ' ', 1);
      end if;
      if v_nom is null then
        v_nom := nullif(btrim(substr(v_complet, length(split_part(v_complet, ' ', 1)) + 2)), '');
      end if;
    end if;
  end if;
  v_telephone := nullif(new.raw_user_meta_data->>'telephone', '');
  v_whatsapp := case
    when (new.raw_user_meta_data->>'whatsapp_meme_numero')::boolean is true then v_telephone
    else null
  end;
  v_facebook := nullif(new.raw_user_meta_data->>'facebook', '');
  v_contact_prefere := nullif(new.raw_user_meta_data->>'contact_prefere', '');
  v_numero_licence := nullif(new.raw_user_meta_data->>'numero_licence', '');

  -- Genre + préférence de mixité : saisis dès /signup (jamais fournis par
  -- OAuth). "Obligatoire" côté produit est appliqué côté app, pas par une
  -- contrainte NOT NULL ici — cf. la caveat dans AGENTS.md sur ce choix.
  v_sexe := nullif(new.raw_user_meta_data->>'sexe', '');
  v_preference_mixite := coalesce(nullif(new.raw_user_meta_data->>'preference_mixite', ''), 'peu_importe');

  -- Photo de profil : jamais fournie par /signup (email/mot de passe), donc
  -- ces clés ne sont présentes que pour un compte créé via OAuth. Le nom de
  -- la clé varie selon le fournisseur (avatar_url la plupart du temps,
  -- picture pour certains) — on prend la première présente.
  v_avatar_url := nullif(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'), '');
  if v_avatar_url is not null then
    v_avatar_source := new.raw_app_meta_data->>'provider';
    -- Faille M7 : ne conserver l'avatar de métadonnée que si le provider est
    -- reconnu (OAuth). Un signup email/mot de passe a provider='email', hors du
    -- CHECK de la colonne avatar_source — on ignore alors l'avatar plutôt que
    -- de faire échouer tout le trigger (donc l'inscription) en 500.
    -- `twitter` = ancien OAuth 1.0a ; `x` = OAuth 2.0 actuel.
    if v_avatar_source is null or v_avatar_source not in ('google', 'facebook', 'twitter', 'x') then
      v_avatar_url := null;
      v_avatar_source := null;
    end if;
  end if;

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

revoke execute on function public.handle_new_user() from anon, authenticated, public;
