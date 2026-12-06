-- Lecture privée appelée par le serveur : identité du visiteur issue de getUser().
-- Coordonnées jamais acceptées depuis les paramètres d'URL ni renvoyées au navigateur.
create function public.lister_fiches_clubs(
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
      and (coalesce(btrim(p_recherche),'')='' or position(public.texte_sans_accent(left(btrim(p_recherche),60)) in public.texte_sans_accent(c.nom||' '||c.commune||' '||c.code_postal))>0)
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
