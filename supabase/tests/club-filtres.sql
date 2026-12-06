-- Validation locale transactionnelle, sans toucher aux fiches existantes.
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare visiteur uuid:='24000001-0000-4000-8000-000000000001'; lat double precision;lon double precision;
  i integer;r jsonb; r2 jsonb; proche text;loin text;
begin
 select latitude,longitude into strict lat,lon from public.users where id=visiteur;
 for i in 1..30 loop
  insert into public.clubs(nom,nom_normalise,code_postal,commune,latitude,longitude,informations)
  values('Pagination filtre QA '||lpad((31-i)::text,2,'0'),'pagination filtre qa '||lpad((31-i)::text,2,'0'),'59000','Lille',lat+i*0.01,lon,
   '{"terrains":[{"surface":"Moquette","couverts":1,"exterieurs":0}],"bureau":[]}');
 end loop;
 r:=public.lister_fiches_clubs('Pagination filtre QA','Moquette',null,'nom',visiteur,1);
 r2:=public.lister_fiches_clubs('Pagination filtre QA','Moquette',null,'nom',visiteur,2);
 if (r->>'total')::int<>30 or jsonb_array_length(r->'clubs')<>24 or jsonb_array_length(r2->'clubs')<>6 then raise exception 'Pagination incorrecte'; end if;
 if r#>>'{clubs,0,nom}'<>'Pagination filtre QA 01' then raise exception 'Tri alphabétique incorrect'; end if;
 r:=public.lister_fiches_clubs('Pagination filtre QA','Moquette',null,'distance',visiteur,1);
 if r#>>'{clubs,0,nom}'<>'Pagination filtre QA 30' then raise exception 'Le tri distance ne précède pas la pagination'; end if;
 r:=public.lister_fiches_clubs('Pagination filtre QA','Moquette',null,'distance_desc',visiteur,1);
 if r#>>'{clubs,0,nom}'<>'Pagination filtre QA 01' then raise exception 'Tri distance décroissant incorrect'; end if;
 r:=public.lister_fiches_clubs('Pagination filtre QA','Moquette',null,'nom_desc',visiteur,1);
 if r#>>'{clubs,0,nom}'<>'Pagination filtre QA 30' then raise exception 'Tri nom décroissant incorrect'; end if;
 r:=public.lister_fiches_clubs('Pagination filtre QA','Moquette',10,'distance',visiteur,1);
 if (r->>'total')::int<=0 or (r->>'total')::int>=30 then raise exception 'Rayon ignoré'; end if;
 if exists(select 1 from jsonb_array_elements(r->'clubs') c where (c->>'distance_km')::int>10) then raise exception 'Résultat hors rayon'; end if;
 r:=public.lister_fiches_clubs('Pagination filtre QA','Gazon naturel',null,'nom',null,1);
 if (r->>'total')::int<>0 then raise exception 'Filtre surface ignoré'; end if;
 begin
  perform public.lister_fiches_clubs('',null,10,'distance',null,1);
  raise exception 'Distance anonyme acceptée';
 exception when raise_exception then if sqlerrm not like 'Connectez-vous%' then raise; end if; end;
 if has_function_privilege('anon','public.lister_fiches_clubs(text,text,integer,text,uuid,integer)','execute') or has_function_privilege('authenticated','public.lister_fiches_clubs(text,text,integer,text,uuid,integer)','execute') then raise exception 'RPC privée exposée'; end if;
 raise notice 'OK : tri global, pagination 24/6, surface, rayon et autorisation';
end $$;
rollback;
