-- Identité publique = prénom + nom. Le pseudo devient technique (j_ + uuid)
-- et n'est plus modifiable par le joueur. Les comptes Google déjà créés
-- récupèrent given_name / family_name (ou la découpe de name) sans écraser
-- une valeur déjà saisie. Le lieu obligatoire est appliqué dans l'application,
-- pas par une contrainte NOT NULL : le géocodage ne peut pas tourner ici.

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
  v_pseudo := 'j_' || replace(new.id::text, '-', '');

  v_classement_federal := nullif(new.raw_user_meta_data->>'classement_federal', '');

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

  v_sexe := nullif(new.raw_user_meta_data->>'sexe', '');
  v_preference_mixite := coalesce(nullif(new.raw_user_meta_data->>'preference_mixite', ''), 'peu_importe');

  v_avatar_url := nullif(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'), '');
  if v_avatar_url is not null then
    v_avatar_source := new.raw_app_meta_data->>'provider';
    if v_avatar_source is null or v_avatar_source not in ('google', 'facebook', 'twitter') then
      v_avatar_url := null;
      v_avatar_source := null;
    end if;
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

revoke execute on function public.handle_new_user() from anon, authenticated, public;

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

revoke execute on function public.protege_colonnes_sensibles_user() from anon, authenticated, public;

-- Reprise Google : ne remplit que les colonnes encore vides. Une valeur
-- déjà saisie (y compris un prénom seul) n'est pas écrasée.
update public.users u
set
  prenom = case
    when nullif(btrim(u.prenom), '') is not null then u.prenom
    else coalesce(
      nullif(btrim(a.raw_user_meta_data->>'given_name'), ''),
      case
        when position(' ' in btrim(coalesce(a.raw_user_meta_data->>'name', a.raw_user_meta_data->>'full_name', ''))) > 1
        then split_part(btrim(coalesce(a.raw_user_meta_data->>'name', a.raw_user_meta_data->>'full_name')), ' ', 1)
        else null
      end
    )
  end,
  nom = case
    when nullif(btrim(u.nom), '') is not null then u.nom
    else coalesce(
      nullif(btrim(a.raw_user_meta_data->>'family_name'), ''),
      case
        when position(' ' in btrim(coalesce(a.raw_user_meta_data->>'name', a.raw_user_meta_data->>'full_name', ''))) > 1
        then nullif(btrim(substr(
          btrim(coalesce(a.raw_user_meta_data->>'name', a.raw_user_meta_data->>'full_name')),
          length(split_part(btrim(coalesce(a.raw_user_meta_data->>'name', a.raw_user_meta_data->>'full_name')), ' ', 1)) + 2
        )), '')
        else null
      end
    )
  end
from auth.users a
where a.id = u.id
  and u.is_deleted = false
  and (
    nullif(btrim(u.prenom), '') is null
    or nullif(btrim(u.nom), '') is null
  );
