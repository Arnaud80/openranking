-- Issue #265 : un club peut être localisé à sa commune sans CP arbitraire.
alter table public.clubs alter column code_postal drop not null;
create unique index clubs_identite_sans_cp on public.clubs
  (nom_normalise, (coalesce(code_commune, commune))) where code_postal is null;

-- Les deux parcours d'écriture (fiche précise et lieu de jeu) partagent un
-- verrou transactionnel : impossible de créer deux fiches incomplètes en course.
-- Les clubs homonymes déjà précis ne sont pas fusionnés ou réindexés.
create or replace function public.verifier_identite_club_commune()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.nom_normalise || '|' || public.texte_sans_accent(new.commune), 265));
  if exists(select 1 from public.clubs c where c.id <> new.id
    and c.nom_normalise = new.nom_normalise
    and public.texte_sans_accent(c.commune) = public.texte_sans_accent(new.commune)
    and (c.code_postal is null or new.code_postal is null)) then
    raise exception 'Un club de ce nom existe déjà dans cette ville. Sélectionnez sa fiche.';
  end if;
  return new;
end $$;
revoke all on function public.verifier_identite_club_commune() from public,anon,authenticated;
grant execute on function public.verifier_identite_club_commune() to service_role;
create trigger trg_identite_club_commune before insert or update of nom_normalise,commune,code_postal on public.clubs
  for each row execute function public.verifier_identite_club_commune();

create or replace function public.assurer_club_joueur(p_auteur uuid,p_fiche jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid; v_avant public.clubs%rowtype; v_apres jsonb; v_candidats integer;
  v_jour date := (now() at time zone 'Europe/Paris')::date; v_nombre integer;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  perform pg_advisory_xact_lock(hashtextextended((p_fiche->>'nom_normalise') || '|' || public.texte_sans_accent(p_fiche->>'commune'), 265));
  select count(*) into v_candidats from public.clubs c
    where c.nom_normalise=p_fiche->>'nom_normalise'
    and (c.code_commune=p_fiche->>'code_commune'
      or public.texte_sans_accent(c.commune)=public.texte_sans_accent(p_fiche->>'commune'));
  if v_candidats > 1 then raise exception 'Plusieurs clubs de ce nom existent dans cette ville. Sélectionnez le vôtre dans la recherche.'; end if;
  if v_candidats = 1 then
    select * into v_avant from public.clubs c where c.nom_normalise=p_fiche->>'nom_normalise'
      and (c.code_commune=p_fiche->>'code_commune'
        or public.texte_sans_accent(c.commune)=public.texte_sans_accent(p_fiche->>'commune'));
    if v_avant.archived then raise exception 'Ce club est archivé'; end if;
    return v_avant.id;
  end if;
  if not exists(select 1 from public.users u where u.id=p_auteur
    and not u.is_deleted and not u.is_blocked and public.email_confirme(u.id)
    and nullif(btrim(u.prenom),'') is not null and nullif(btrim(u.nom),'') is not null) then
    raise exception 'Compte confirmé, prénom et nom requis';
  end if;
  if exists(select 1 from public.club_restrictions where user_id=p_auteur) then raise exception 'Votre droit de contribution aux clubs est suspendu'; end if;
  insert into public.club_quotas values(p_auteur,v_jour,0) on conflict do nothing;
  select nombre into v_nombre from public.club_quotas where user_id=p_auteur and jour=v_jour for update;
  if v_nombre>=10 then raise exception 'Limite de 10 contributions par jour atteinte'; end if;
  insert into public.clubs(nom,nom_normalise,code_postal,commune,code_commune,latitude,longitude,updated_by,revision)
    values(p_fiche->>'nom',p_fiche->>'nom_normalise',nullif(p_fiche->>'code_postal',''),p_fiche->>'commune',p_fiche->>'code_commune',
      (p_fiche->>'latitude')::double precision,(p_fiche->>'longitude')::double precision,p_auteur,1)
    returning id,to_jsonb(clubs.*) into v_id,v_apres;
  insert into public.club_revisions(club_id,auteur_id,apres,motif) values(v_id,p_auteur,v_apres,'création depuis le lieu de jeu');
  update public.club_quotas set nombre=nombre+1 where user_id=p_auteur and jour=v_jour;
  return v_id;
end $$;
revoke all on function public.assurer_club_joueur(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.assurer_club_joueur(uuid,jsonb) to service_role;

-- Lectures bornées, service-role seulement ; aucune coordonnée du joueur.
create or replace function public.rechercher_clubs_lieu(p_texte text)
returns table(id uuid,nom text,commune text,code_postal text,code_commune text,rue text)
language sql stable set search_path = '' as $$
  with q as(select public.texte_sans_accent(btrim(p_texte)) as texte)
  select c.id,c.nom,c.commune,c.code_postal,c.code_commune,c.adresse->>'rue' from public.clubs c cross join q
  where not c.archived and char_length(q.texte) between 2 and 60
    and position(q.texte in public.texte_sans_accent(c.nom || ' ' || c.commune)) > 0
  order by case when c.nom_normalise=q.texte then 0
    when starts_with(c.nom_normalise,q.texte) then 1
    when public.texte_sans_accent(c.commune)=q.texte then 2
    when starts_with(public.texte_sans_accent(c.commune),q.texte) then 3 else 4 end,
    c.nom_normalise,c.commune,c.id limit 6;
$$;
revoke all on function public.rechercher_clubs_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_clubs_lieu(text) to service_role;

create or replace function public.rechercher_communes_lieu(p_texte text)
returns jsonb language sql stable set search_path = '' as $$
  with q as(select public.texte_sans_accent(btrim(p_texte)) as texte),
  villes as(select c.code,c.nom,c.codes_postaux as "codesPostaux" from public.communes_geo c cross join q
    where char_length(q.texte) between 2 and 100 and starts_with(public.texte_sans_accent(c.nom),q.texte)
    order by case when public.texte_sans_accent(c.nom)=q.texte then 0 else 1 end,c.nom,c.code limit 6)
  select jsonb_build_object('prete',coalesce((select prete from public.communes_geo_etat where id=1),false),
    'villes',coalesce((select jsonb_agg(to_jsonb(villes)) from villes),'[]'::jsonb));
$$;
revoke all on function public.rechercher_communes_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_communes_lieu(text) to service_role;

create or replace function public.lister_fiches_clubs(
  p_recherche text default '', p_surface text default null, p_rayon integer default null,
  p_tri text default 'nom', p_visiteur uuid default null, p_page integer default 1
) returns jsonb language plpgsql stable set search_path = '' as $$
declare v_lat double precision; v_lon double precision; v_resultat jsonb;
begin
  if not public.est_appel_service_role() then raise exception 'Accès serveur uniquement'; end if;
  if p_tri not in ('nom','nom_desc','distance','distance_desc') or p_tri is null then raise exception 'Tri invalide'; end if;
  if p_rayon is not null and p_rayon not in (10,25,50,100) then raise exception 'Rayon invalide'; end if;
  if p_visiteur is not null then
    select latitude,longitude into v_lat,v_lon from public.users
      where id=p_visiteur and not is_deleted and not is_blocked;
  end if;
  if (p_tri in ('distance','distance_desc') or p_rayon is not null) and (v_lat is null or v_lon is null) then
    raise exception 'Connectez-vous et indiquez votre lieu de jeu pour rechercher par distance';
  end if;
  with candidats as (
    select c.id,c.nom,c.nom_normalise,c.commune,c.code_postal,c.informations,c.latitude,c.longitude,c.edition_suspendue,
      case when v_lat is not null and v_lon is not null then public.distance_km(v_lat,v_lon,c.latitude,c.longitude) else null end as distance_km
    from public.clubs c where not c.archived
      and (coalesce(btrim(p_recherche),'')='' or position(public.texte_sans_accent(left(btrim(p_recherche),60)) in public.texte_sans_accent(concat_ws(' ',c.nom,c.commune,c.code_postal)))>0)
      and (p_surface is null or exists(select 1 from jsonb_array_elements(coalesce(c.informations->'terrains','[]'::jsonb)) t where t->>'surface'=p_surface))
  ), filtres as (
    select * from candidats where p_rayon is null or distance_km<=p_rayon
  ), page as (
    select * from filtres order by case when p_tri='distance' then distance_km end nulls last,
      case when p_tri='distance_desc' then distance_km end desc nulls last,
      case when p_tri='nom_desc' then nom_normalise end desc,nom_normalise,id
    limit 24 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*24
  )
  select jsonb_build_object('total',(select count(*) from filtres),'clubs',coalesce((select jsonb_agg(to_jsonb(page)-'nom_normalise') from page),'[]'::jsonb)) into v_resultat;
  return v_resultat;
end $$;
revoke all on function public.lister_fiches_clubs(text,text,integer,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.lister_fiches_clubs(text,text,integer,text,uuid,integer) to service_role;

-- Vérification avant signUp : éviter un compte bloqué sur des homonymes.
create or replace function public.verifier_club_lieu(p_nom text,p_code text,p_commune text)
returns text language sql stable set search_path = '' as $$
  select case when count(*)>1 then 'Plusieurs clubs de ce nom existent dans cette ville. Sélectionnez le vôtre dans la recherche.'
    when bool_or(c.archived) then 'Ce club est archivé.' else null end
  from public.clubs c where c.nom_normalise=p_nom and
    (c.code_commune=p_code or public.texte_sans_accent(c.commune)=public.texte_sans_accent(p_commune));
$$;
revoke all on function public.verifier_club_lieu(text,text,text) from public,anon,authenticated;
grant execute on function public.verifier_club_lieu(text,text,text) to service_role;

-- CP facultatif explicitement pour un club, domicile inchangé.
alter table public.users drop constraint users_ancre_geo_coherente;
alter table public.users add constraint users_ancre_geo_coherente check (
    (
      ancre_geo is null
      and code_postal is null
      and commune is null
      and latitude is null
      and longitude is null
      and club_id is null
    )
    or (
      ancre_geo = 'club'
      and club is not null
      and btrim(club) <> ''
      and club_id is not null
      and (code_postal is null or code_postal ~ '^[0-9]{5}$')
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
    )
    or (
      ancre_geo = 'domicile'
      and club is null
      and club_id is null
      and code_postal ~ '^[0-9]{5}$'
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
    )
  );
alter table public.tournaments drop constraint tournaments_lieu_coherent;
alter table public.tournaments add constraint tournaments_lieu_coherent check (
    (
      lieu_ancre is null
      and club_id is null
      and lieu_club is null
      and commune is null
      and code_postal is null
    )
    or (
      lieu_ancre = 'club'
      and club_id is not null
      and lieu_club is not null
      and btrim(lieu_club) <> ''
      and commune is not null
      and btrim(commune) <> ''
      and (code_postal is null or code_postal ~ '^[0-9]{5}$')
    )
    or (
      lieu_ancre = 'commune'
      and club_id is null
      and lieu_club is null
      and commune is not null
      and btrim(commune) <> ''
      and code_postal ~ '^[0-9]{5}$'
    )
  );
