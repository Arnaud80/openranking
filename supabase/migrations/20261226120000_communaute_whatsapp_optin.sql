-- Issue #285 (phase 1) : opt-in à la communauté WhatsApp Openranking.
-- Le joueur consent explicitement (case décochée par défaut, à /signup et sur
-- /profile) ; l'invitation part par email via le code applicatif (Resend),
-- sans aucune API Meta. Le joueur rejoint la communauté en cliquant sur le
-- lien. Le tampon d'envoi est réservé au serveur, comme
-- classement_sortie_notifiee_at (trg_protege_user).

alter table public.users add column optin_whatsapp_communaute boolean not null default false;
alter table public.users add column optin_whatsapp_invite_envoye_at timestamptz;

-- Lien d'invitation de la communauté, modifiable sans redéployer :
-- update public.admin_settings set valeur = '"https://chat.whatsapp.com/XXXX"'::jsonb
-- where cle = 'lien_communaute_whatsapp';
-- (lien résiliable côté WhatsApp : « Réinitialiser le lien » dans les réglages
-- du groupe communauté, puis mettre à jour cette valeur.)
insert into public.admin_settings (cle, valeur, description) values
  ('lien_communaute_whatsapp', '"https://chat.whatsapp.com/C2FQ8LgLpvZ5IzuBVwQqH9"'::jsonb,
   'Lien d''invitation à la communauté WhatsApp Openranking (issue #285). Envoyé par email à l''activation de l''opt-in et affiché sur /profile aux seuls joueurs ayant consenti.')
on conflict (cle) do nothing;

-- handle_new_user : lire le consentement éventuel saisi sur /signup (jamais
-- fourni par OAuth). Comparaison de texte, jamais un cast ::boolean : une
-- métadonnée forgée invalide ne doit pas faire échouer l'inscription.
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
  v_optin_communaute boolean;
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

  -- Consentement à la communauté WhatsApp (issue #285) : case de /signup,
  -- décochée par défaut. Une comparaison de texte ne lève jamais d'erreur,
  -- contrairement à un cast direct sur une métadonnée forgée.
  v_optin_communaute := coalesce(new.raw_user_meta_data->>'optin_whatsapp_communaute' = 'true', false);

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
    numero_licence, classement_federal, avatar_url, avatar_source, sexe, preference_mixite,
    optin_whatsapp_communaute
  )
  values (
    new.id, v_pseudo, new.email, v_prenom, v_nom, v_telephone, v_whatsapp, v_facebook,
    v_contact_prefere, v_numero_licence, v_classement_federal, v_avatar_url, v_avatar_source,
    v_sexe, v_preference_mixite, v_optin_communaute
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

-- trg_protege_user : le tampon d'envoi de l'invitation est géré par le
-- serveur (client admin), jamais par le navigateur.
create or replace function public.protege_colonnes_sensibles_user()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception 'id non modifiable';
  end if;
  if new.is_deleted is distinct from old.is_deleted
     or new.deleted_at is distinct from old.deleted_at then
    raise exception 'Le statut de suppression du compte est géré par le serveur';
  end if;
  if new.is_blocked is distinct from old.is_blocked
     or new.blocked_message is distinct from old.blocked_message then
    raise exception 'Le statut de blocage est réservé à la modération';
  end if;
  if new.classement_sortie_notifiee_at is distinct from old.classement_sortie_notifiee_at then
    raise exception 'La notification de sortie du classement est gérée par le serveur';
  end if;
  if new.optin_whatsapp_invite_envoye_at is distinct from old.optin_whatsapp_invite_envoye_at then
    raise exception 'Le tampon d''invitation à la communauté WhatsApp est géré par le serveur';
  end if;
  if new.latitude is distinct from old.latitude
     or new.longitude is distinct from old.longitude then
    raise exception 'Les coordonnées sont calculées par le serveur';
  end if;
  if new.ancre_geo is distinct from old.ancre_geo
     or new.code_postal is distinct from old.code_postal
     or new.commune is distinct from old.commune
     or new.club is distinct from old.club
     or new.club_id is distinct from old.club_id then
    raise exception 'Le lieu de jeu est enregistré par le serveur';
  end if;
  if new.pseudo is distinct from old.pseudo then
    raise exception 'Le pseudo technique n''est pas modifiable';
  end if;
  return new;
end;
$$;

-- Fonctions de trigger : jamais exécutables en RPC (checklist sécurité).
revoke execute on function public.handle_new_user() from anon, authenticated, public;
revoke execute on function public.protege_colonnes_sensibles_user() from anon, authenticated, public;
