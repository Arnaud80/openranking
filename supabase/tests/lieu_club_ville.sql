-- Test d'intégration #265. Exécuter uniquement dans une base locale de QA.
-- Toutes les données de ce test sont annulées, y compris les identités Auth.
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('26500000-0000-4000-8000-000000000001','tmp.issue265@openranking.invalid',now(),'{"prenom":"Test","nom":"Ville","sexe":"F"}');

do $$
declare a uuid := '26500000-0000-4000-8000-000000000001'; c uuid; c2 uuid; fiche jsonb; n integer;
begin
  fiche := jsonb_build_object('nom','TC Éxemple 265','nom_normalise','tc exemple 265','commune','Paris','code_commune','75056',
    'code_postal',null,'latitude',48.85,'longitude',2.35);
  c := public.assurer_club_joueur(a,fiche);
  c2 := public.assurer_club_joueur(a,fiche);
  if c <> c2 then raise exception 'Échec : doublon sans code postal'; end if;
  if (select code_postal from public.clubs where id=c) is not null then raise exception 'Échec : code postal inventé'; end if;
  if (select nombre from public.club_quotas where user_id=a) <> 1 then raise exception 'Échec : quota débité pour une réutilisation'; end if;
  select count(*) into n from public.rechercher_clubs_lieu('exemple 265') where id=c;
  if n <> 1 then raise exception 'Échec : recherche sans accents ou club sans CP invisible'; end if;
  select count(*) into n from public.rechercher_clubs_lieu('paris') where id=c;
  if n <> 1 then raise exception 'Échec : recherche par ville'; end if;
  if not exists(select 1 from jsonb_array_elements(public.lister_fiches_clubs('Éxemple 265')->'clubs') x where x->>'id'=c::text) then
    raise exception 'Échec : annuaire sans CP';
  end if;
  update public.users set ancre_geo='club',club_id=c,club='TC Éxemple 265',commune='Paris',code_postal=null,latitude=48.85,longitude=2.35 where id=a;
  if public.distance_km(48.85,2.35,45.75,4.83) < 380 then raise exception 'Échec : distance indisponible'; end if;
  -- Compléter la fiche garde son identité ; la réutilisation ne réécrit pas le point précis.
  update public.clubs set code_postal='75002',latitude=48.86,longitude=2.36 where id=c;
  c2 := public.assurer_club_joueur(a,fiche);
  if c2 <> c or (select latitude from public.clubs where id=c) <> 48.86 then raise exception 'Échec : point précis écrasé'; end if;
  -- Deux homonymes précis existants restent possibles, mais jamais fusionnés.
  insert into public.clubs(nom,nom_normalise,commune,code_commune,code_postal,latitude,longitude)
  values('TC Éxemple 265','tc exemple 265','Paris','75056','75003',48.87,2.37);
  begin
    perform public.assurer_club_joueur(a,fiche);
    raise exception 'Échec : homonymes fusionnés';
  exception when raise_exception then
    if sqlerrm not like 'Plusieurs clubs%' then raise; end if;
  end;
  begin
    insert into public.clubs(nom,nom_normalise,commune,code_commune,code_postal,latitude,longitude)
    values('TC Éxemple 265','tc exemple 265','Paris','75056',null,48.85,2.35);
    raise exception 'Échec : doublon ambigu accepté';
  exception when raise_exception then
    if sqlerrm not like 'Un club de ce nom%' then raise; end if;
  end;
  if has_function_privilege('anon','public.assurer_club_joueur(uuid,jsonb)','execute')
    or has_function_privilege('authenticated','public.assurer_club_joueur(uuid,jsonb)','execute')
    or has_function_privilege('anon','public.rechercher_clubs_lieu(text)','execute') then
    raise exception 'Échec : privilèges publics';
  end if;
end $$;
rollback;
