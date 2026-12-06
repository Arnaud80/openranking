-- Test transactionnel : exclusivement sur la base de QA locale ; aucune donnée conservée.
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare
  v_user uuid:=gen_random_uuid(); v_club uuid; v_revision uuid; v_signal uuid; v_fiche jsonb; v_nombre integer;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values(v_user,'tmp.club-sql@openranking.invalid',now(),'{"prenom":"QA","nom":"Clubs"}');
  v_fiche:=jsonb_build_object('nom','QA Club','nom_normalise','qa club','code_postal','75012','commune','Paris','code_commune','75056',
    'latitude',48.84,'longitude',2.4,'adresse','{"id":"qa","label":"Rue QA, Paris"}'::jsonb,
    'informations',jsonb_build_object('terrains','[]'::jsonb,'bureau',jsonb_build_array(jsonb_build_object('userId',v_user::text,'prenom','QA','nom','Clubs','fonction','Président'))));
  v_club:=public.enregistrer_fiche_club(v_user,null,0,v_fiche);
  if public.assurer_club_joueur(v_user,v_fiche) <> v_club then raise exception 'Réutilisation du club existant échouée'; end if;
  if (select count(*) from public.club_revisions where club_id=v_club) <> 1 then raise exception 'Historique création absent'; end if;
  begin
    perform public.enregistrer_fiche_club(v_user,v_club,0,v_fiche);
    raise exception 'Conflit de révision accepté';
  exception when raise_exception then
    if sqlerrm not like 'La fiche a été modifiée%' then raise; end if;
  end;
  if (select nombre from public.club_quotas where user_id=v_user) <> 1 then raise exception 'Échec comptabilisé'; end if;
  insert into public.club_restrictions(user_id,motif) values(v_user,'QA restriction');
  begin
    perform public.enregistrer_fiche_club(v_user,v_club,1,v_fiche);
    raise exception 'Restriction ignorée';
  exception when raise_exception then
    if sqlerrm not like 'Votre droit de contribution%' then raise; end if;
  end;
  delete from public.club_restrictions where user_id=v_user;
  begin
    perform public.enregistrer_fiche_club(v_user,null,0,v_fiche);
    raise exception 'Doublon accepté';
  exception when unique_violation then null;
  end;
  if (select nombre from public.club_quotas where user_id=v_user) <> 1 then raise exception 'Doublon comptabilisé'; end if;
  for i in 1..9 loop perform public.enregistrer_fiche_club(v_user,v_club,i,v_fiche); end loop;
  begin
    perform public.enregistrer_fiche_club(v_user,v_club,10,v_fiche);
    raise exception 'Quota dépassé accepté';
  exception when raise_exception then
    if sqlerrm not like 'Limite de 10%' then raise; end if;
  end;
  begin
    perform public.assurer_club_joueur(v_user,jsonb_set(jsonb_set(v_fiche,'{nom}','"QA autre club"'),'{nom_normalise}','"qa autre club"'));
    raise exception 'Contournement du quota par le profil';
  exception when raise_exception then
    if sqlerrm not like 'Limite de 10%' then raise; end if;
  end;
  select id into v_revision from public.club_revisions where club_id=v_club order by created_at,id limit 1;
  perform public.moderer_fiche_club(v_club,'suspendre','QA suspension');
  if not (select edition_suspendue from public.clubs where id=v_club) then raise exception 'Suspension absente'; end if;
  update public.club_quotas set nombre=0 where user_id=v_user;
  begin
    perform public.enregistrer_fiche_club(v_user,v_club,11,v_fiche);
    raise exception 'Suspension ignorée';
  exception when raise_exception then
    if sqlerrm not like 'Les modifications de cette fiche%' then raise; end if;
  end;
  perform public.moderer_fiche_club(v_club,'restaurer','QA restauration',v_revision);
  if (select count(*) from public.club_revisions where club_id=v_club)<>12 then raise exception 'Restauration non tracée'; end if;
  for i in 1..5 loop v_signal:=public.signaler_fiche_club(v_user,v_club,'Signalement de test QA'); end loop;
  begin
    perform public.signaler_fiche_club(v_user,v_club,'Signalement de test QA');
    raise exception 'Quota signalement dépassé accepté';
  exception when raise_exception then
    if sqlerrm not like 'Limite de 5%' then raise; end if;
  end;
  update public.users set is_deleted=true,prenom=null,nom=null where id=v_user;
  if (select jsonb_array_length(informations->'bureau') from public.clubs where id=v_club)<>0 then raise exception 'Bureau non anonymisé'; end if;
  if exists(select 1 from public.club_revisions where club_id=v_club and jsonb_array_length(apres#>'{informations,bureau}')>0) then raise exception 'Historique non anonymisé'; end if;
  if has_table_privilege('anon','public.club_revisions','SELECT') or has_table_privilege('authenticated','public.club_revisions','SELECT') then raise exception 'Historique exposé'; end if;
  if has_function_privilege('anon','public.enregistrer_fiche_club(uuid,uuid,integer,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.enregistrer_fiche_club(uuid,uuid,integer,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.moderer_fiche_club(uuid,text,text,uuid)','EXECUTE') then raise exception 'RPC privée exposée'; end if;
  raise notice 'OK : création, historique, concurrence optimiste, quota, restauration, signalements, anonymisation et droits privés';
end $$;
rollback;
