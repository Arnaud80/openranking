-- À exécuter après la migration ou le snapshot, dans une transaction de test.
-- Les comptes et scores ci-dessous ne quittent jamais cette transaction.
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('bbbbbbbb-0000-0000-0000-000000000001','tmp.reminder1@openranking.invalid',now(),'{"prenom":"Test","nom":"Relance","sexe":"F"}'),
('bbbbbbbb-0000-0000-0000-000000000002','tmp.reminder2@openranking.invalid',now(),'{"prenom":"Test","nom":"Adversaire","sexe":"M"}');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$ declare a uuid := 'bbbbbbbb-0000-0000-0000-000000000001'; b uuid := 'bbbbbbbb-0000-0000-0000-000000000002'; d record; n integer; begin
  if not exists(select 1 from public.player_reminder_state where user_id=a) then raise exception 'Création état manquante'; end if;
  if exists(select 1 from public.get_classement_tennis(500) where user_id=a) then raise exception 'Sans match dans classement'; end if;
  if not exists(select 1 from public.get_adversaires_tennis(500) where user_id=a) then raise exception 'Nouveau joueur introuvable'; end if;
  update public.player_reminder_state set base_at=now()-interval '2 months' where user_id=a;
  insert into public.matches(id,joueur1_id,joueur2_id,score_propose,propose_par_id,date_jouee)
    values('bbbbbbbb-1111-0000-0000-000000000001',a,b,'6-0 6-0',a,current_date);
  if not exists(select 1 from public.player_reminder_state where user_id=a and paused_at is not null) then raise exception 'Pause manquante'; end if;
  select count(*) into n from public.reserver_relance(a,'final','final');
  if n<>0 then raise exception 'Envoi pendant pause'; end if;
  update public.player_reminder_state set paused_at=now()-interval '10 days' where user_id=a;
  update public.matches set statut='annule' where id='bbbbbbbb-1111-0000-0000-000000000001';
  if not exists(select 1 from public.player_reminder_state where user_id=a and paused_at is null and paused_duration=interval '10 days') then raise exception 'Décalage incorrect'; end if;
  update public.player_reminder_state set base_at=now()-interval '4 months', paused_duration=interval '0' where user_id=a;
  select * into d from public.reserver_relance(a,'final','final');
  if d.id is null then raise exception 'Réservation finale manquante'; end if;
  if exists(select 1 from public.reserver_relance(a,'final','final')) then raise exception 'Double réservation'; end if;
  perform public.terminer_relance(d.id,d.lease_token,true,false,6);
  select * into d from public.reserver_relance(a,'final','final');
  if not d.email_done or d.push_done then raise exception 'Canal réussi non retenu'; end if;
  perform public.terminer_relance(d.id,d.lease_token,true,true,6);
  if not exists(select 1 from public.player_reminder_state where user_id=a and stopped_at is not null) then raise exception 'Arrêt définitif manquant'; end if;
  insert into public.challenges(challenger_id,opponent_id) values(a,b);
  if exists(select 1 from public.reserver_relance(a,'final','final')) then raise exception 'Campagne redémarrée'; end if;
  if has_function_privilege('anon','public.reserver_relance(uuid,text,text)','execute')
     or has_function_privilege('authenticated','public.sync_player_reminders(uuid)','execute')
     or has_table_privilege('authenticated','public.player_reminder_state','update') then raise exception 'Accès privé incorrect'; end if;
  if not exists(select 1 from public.inscriptions_veille(now())) then raise exception 'Rapport manquant'; end if;
end $$;
-- Un résultat validé ouvre bien le classement, et un match récent bloque le rappel mensuel.
insert into public.matches(joueur1_id,joueur2_id,score_propose,propose_par_id,date_jouee,statut,vainqueur_id)
values('bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','6-0 6-0','bbbbbbbb-0000-0000-0000-000000000001',current_date,'valide','bbbbbbbb-0000-0000-0000-000000000001');
update public.sport_profiles set nb_matchs_joues=1 where user_id='bbbbbbbb-0000-0000-0000-000000000001' and sport='tennis';
do $$ begin
  if not exists(select 1 from public.get_classement_tennis(500) where user_id='bbbbbbbb-0000-0000-0000-000000000001') then raise exception 'Premier match absent du classement'; end if;
  if exists(select 1 from public.reserver_relance('bbbbbbbb-0000-0000-0000-000000000001','monthly:test','monthly')) then raise exception 'Rappel malgré match récent'; end if;
end $$;
-- Les préférences d'un joueur ne sont ni lisibles ni modifiables par un autre.
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"bbbbbbbb-0000-0000-0000-000000000001"}',true);
update public.users set notifications_email=false,notifications_push=false where id='bbbbbbbb-0000-0000-0000-000000000001';
do $$ begin
  if exists(select 1 from public.users where id='bbbbbbbb-0000-0000-0000-000000000002') then raise exception 'Préférences tierces lisibles'; end if;
end $$;
reset role;
