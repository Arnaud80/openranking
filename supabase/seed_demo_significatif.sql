-- Jeu significatif LOCAL UNIQUEMENT, version 1 : 20 clubs / 50 joueurs fictifs.
-- Adresses publiques IGN/BAN ; clubs et personnes inventés, identifiés « Démo ».
-- Aucun mot de passe utilisable, aucune identité OAuth, aucun email envoyé.
-- Transaction réexécutable : une version déjà chargée est conservée à l’identique.
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select pg_advisory_xact_lock(24020261205);
create or replace function pg_temp.demo_uuid(p_type integer,p_num integer)
returns uuid language sql immutable as $$
 select ('240000'||lpad(p_type::text,2,'0')||'-0000-4000-8000-'||lpad(p_num::text,12,'0'))::uuid;
$$;

-- La même formule que src/lib/elo.ts ; seuls les joueurs fictifs sont concernés.
create or replace function pg_temp.demo_terminer(p_id uuid,p_date timestamptz,p_index integer,
  p_score text default null,p_format text default 'deux_sets_gagnants')
returns void language plpgsql as $$
declare m public.matches%rowtype; a public.sport_profiles%rowtype; b public.sport_profiles%rowtype;
  gagnant uuid; score_a integer; attendu numeric; delta_a integer; delta_b integer;
begin
  select * into strict m from public.matches where id=p_id;
  if m.joueur1_id::text not like '24000001-%' or m.joueur2_id::text not like '24000001-%' then raise exception 'Joueur non fictif'; end if;
  if m.statut in ('valide','valide_auto') then return; end if;
  select * into strict a from public.sport_profiles where user_id=m.joueur1_id and sport='tennis';
  select * into strict b from public.sport_profiles where user_id=m.joueur2_id and sport='tennis';
  score_a:=case when p_index%3=0 then 0 else 1 end;
  gagnant:=case when score_a=1 then m.joueur1_id else m.joueur2_id end;
  attendu:=1/(1+power(10::numeric,(b.elo_rating-a.elo_rating)/400));
  delta_a:=round((case when a.nb_matchs_joues<20 then 32 else 16 end)*(score_a-attendu));
  delta_b:=round((case when b.nb_matchs_joues<20 then 32 else 16 end)*((1-score_a)-(1-attendu)));
  update public.matches set score_propose=coalesce(p_score,case when score_a=0 then '4-6 3-6' when p_index%4=0 then '6-3 4-6 6-4' else '6-4 6-3' end),
    propose_par_id=m.joueur1_id,date_jouee=p_date::date,format_jeu=p_format,
    created_at=p_date-interval '2 days',message_score='Rencontre fictive — jeu de démonstration local.' where id=p_id;
  perform public.apply_elo_update(p_id,a.id,a.elo_rating+delta_a,a.nb_matchs_joues+1);
  perform public.apply_elo_update(p_id,b.id,b.elo_rating+delta_b,b.nb_matchs_joues+1);
  perform public.close_match_with_result(p_id,gagnant,case when p_index%4=0 then 'valide_auto' else 'valide' end);
  update public.matches set updated_at=p_date where id=p_id;
  update public.elo_history set recorded_at=p_date where match_id=p_id;
  if m.round is not null then perform public.advance_tournament_bracket(p_id); end if;
  if m.pool_id is not null then perform public.cloturer_poule_si_terminee(m.pool_id); end if;
end $$;

do $demo$
declare
  adresses jsonb := '[{"ville": "Lille", "id": "59350_6350", "label": "Rue Nationale 59800 Lille", "rue": "Rue Nationale", "codePostal": "59800", "commune": "Lille", "codeCommune": "59350", "latitude": 50.633192, "longitude": 3.053514}, {"ville": "Croix", "id": "59163_0870", "label": "Rue Kléber 59170 Croix", "rue": "Rue Kléber", "codePostal": "59170", "commune": "Croix", "codeCommune": "59163", "latitude": 50.683922, "longitude": 3.155089}, {"ville": "Roubaix", "id": "59512_2920", "label": "Rue Jouffroy 59100 Roubaix", "rue": "Rue Jouffroy", "codePostal": "59100", "commune": "Roubaix", "codeCommune": "59512", "latitude": 50.682168, "longitude": 3.187544}, {"ville": "Tourcoing", "id": "59599_2350", "label": "Rue de Gand 59200 Tourcoing", "rue": "Rue de Gand", "codePostal": "59200", "commune": "Tourcoing", "codeCommune": "59599", "latitude": 50.733813, "longitude": 3.161087}, {"ville": "Villeneuve-d’Ascq", "id": "59009_4610", "label": "Rue des Fusillés 59493 Villeneuve-d''Ascq", "rue": "Rue des Fusillés", "codePostal": "59493", "commune": "Villeneuve-d''Ascq", "codeCommune": "59009", "latitude": 50.613815, "longitude": 3.156349}, {"ville": "Marcq-en-Barœul", "id": "59378_0035", "label": "Rue Adolphe Torgue 59700 Marcq-en-Barœul", "rue": "Rue Adolphe Torgue", "codePostal": "59700", "commune": "Marcq-en-Barœul", "codeCommune": "59378", "latitude": 50.662499, "longitude": 3.078619}, {"ville": "Lambersart", "id": "59328_0800", "label": "Rue de Lompret 59130 Lambersart", "rue": "Rue de Lompret", "codePostal": "59130", "commune": "Lambersart", "codeCommune": "59328", "latitude": 50.654077, "longitude": 3.013723}, {"ville": "Wasquehal", "id": "59646_1320", "label": "Rue de Tourcoing 59290 Wasquehal", "rue": "Rue de Tourcoing", "codePostal": "59290", "commune": "Wasquehal", "codeCommune": "59646", "latitude": 50.691051, "longitude": 3.146595}, {"ville": "Paris 13e", "id": "75113_9337", "label": "Rue de Tolbiac 75013 Paris", "rue": "Rue de Tolbiac", "codePostal": "75013", "commune": "Paris", "codeCommune": "75113", "latitude": 48.826907, "longitude": 2.360165}, {"ville": "Paris 12e", "id": "75112_1794", "label": "Rue de Charenton 75012 Paris", "rue": "Rue de Charenton", "codePostal": "75012", "commune": "Paris", "codeCommune": "75112", "latitude": 48.843283, "longitude": 2.383311}, {"ville": "Boulogne-Billancourt", "id": "92012_4110", "label": "Rue Gallieni 92100 Boulogne-Billancourt", "rue": "Rue Gallieni", "codePostal": "92100", "commune": "Boulogne-Billancourt", "codeCommune": "92012", "latitude": 48.836499, "longitude": 2.239361}, {"ville": "Versailles", "id": "78646_2560", "label": "Rue Rémont 78000 Versailles", "rue": "Rue Rémont", "codePostal": "78000", "commune": "Versailles", "codeCommune": "78646", "latitude": 48.793242, "longitude": 2.157694}, {"ville": "Lyon 2e", "id": "69382_1485", "label": "Rue de la Charité 69002 Lyon", "rue": "Rue de la Charité", "codePostal": "69002", "commune": "Lyon", "codeCommune": "69382", "latitude": 45.752616, "longitude": 4.83143}, {"ville": "Villeurbanne", "id": "69266_2350", "label": "Rue Léon Blum 69100 Villeurbanne", "rue": "Rue Léon Blum", "codePostal": "69100", "commune": "Villeurbanne", "codeCommune": "69266", "latitude": 45.760899, "longitude": 4.903062}, {"ville": "Bordeaux", "id": "33063_7105", "label": "Rue Pelleport 33800 Bordeaux", "rue": "Rue Pelleport", "codePostal": "33800", "commune": "Bordeaux", "codeCommune": "33063", "latitude": 44.821541, "longitude": -0.565079}, {"ville": "Nantes", "id": "44109_4539", "label": "Rue Joncours 44100 Nantes", "rue": "Rue Joncours", "codePostal": "44100", "commune": "Nantes", "codeCommune": "44109", "latitude": 47.218301, "longitude": -1.59223}, {"ville": "Rennes", "id": "35238_1820", "label": "Rue de Châtillon 35000 Rennes", "rue": "Rue de Châtillon", "codePostal": "35000", "commune": "Rennes", "codeCommune": "35238", "latitude": 48.095828, "longitude": -1.672129}, {"ville": "Toulouse", "id": "31555_8804", "label": "Rue Vestrepain 31100 Toulouse", "rue": "Rue Vestrepain", "codePostal": "31100", "commune": "Toulouse", "codeCommune": "31555", "latitude": 43.587138, "longitude": 1.416769}, {"ville": "Strasbourg", "id": "67482_0740", "label": "Rue Boecklin 67000 Strasbourg", "rue": "Rue Boecklin", "codePostal": "67000", "commune": "Strasbourg", "codeCommune": "67482", "latitude": 48.602868, "longitude": 7.780487}, {"ville": "Annecy", "id": "74010_2920", "label": "Rue des Pâquerettes 74960 Annecy", "rue": "Rue des Pâquerettes", "codePostal": "74960", "commune": "Annecy", "codeCommune": "74010", "latitude": 45.8999, "longitude": 6.094675}]'::jsonb;
  identites jsonb := '[["Alice", "Martin"], ["Thomas", "Bernard"], ["Léa", "Dubois"], ["Hugo", "Petit"], ["Emma", "Laurent"], ["Lucas", "Lefebvre"], ["Chloé", "Michel"], ["Louis", "Garcia"], ["Manon", "Roux"], ["Gabriel", "Moreau"], ["Camille", "Simon"], ["Arthur", "Fournier"], ["Sarah", "Leroy"], ["Raphaël", "Girard"], ["Inès", "André"], ["Jules", "Mercier"], ["Louise", "Dupont"], ["Adam", "Lambert"], ["Jade", "Bonnet"], ["Nathan", "François"], ["Clara", "Martinez"], ["Paul", "Legrand"], ["Zoé", "Garnier"], ["Sacha", "Faure"], ["Agathe", "Rousseau"], ["Noé", "Vincent"], ["Romane", "Muller"], ["Ethan", "Lefèvre"], ["Margaux", "David"], ["Léo", "Bertrand"], ["Juliette", "Robert"], ["Maxime", "Richard"], ["Nina", "Fontaine"], ["Antoine", "Chevalier"], ["Eva", "Masson"], ["Mathis", "Perrin"], ["Lucie", "Dumont"], ["Victor", "Blanc"], ["Anaïs", "Roussel"], ["Alexandre", "Henry"], ["Charlotte", "Gauthier"], ["Baptiste", "Nicolas"], ["Élise", "Morin"], ["Valentin", "Mathieu"], ["Pauline", "Clement"], ["Samuel", "Giraud"], ["Océane", "Leclerc"], ["Oscar", "Dufour"], ["Marine", "Arnaud"], ["Adrien", "Caron"]]'::jsonb;
  a jsonb; info jsonb; u uuid; c uuid; t uuid; p uuid; m record;
  i integer; j integer; k integer; n integer; idx integer; idx2 integer; compteur integer:=0;
  clubs integer; joueurs integer; nb_matchs integer;
  pools jsonb; entries jsonb; bracket jsonb; ids jsonb;
  v_prenom text; v_nom text; v_sexe text; v_rang text;
  rangs text[]:=array['NC','40','30/5','30/4','30/3','30/2','30/1','15/5','15/4','15/3','15/2','15/1','15','5/6','4/6'];
  surfaces text[]:=array['Terre battue traditionnelle','Terre artificielle','Béton poreux','Résine synthétique','Gazon synthétique'];
  noms_tournois text[]:=array['Démo — Coupe des Flandres terminée','Démo — Open de Paris terminé','Démo — Championnat métropolitain en cours','Démo — Tableau de la côte en cours','Démo — Rencontres de printemps','Démo — Challenge privé des amis'];
begin
  if exists(select 1 from auth.users where id=pg_temp.demo_uuid(1,1)) then
    if (select count(*) from auth.users where id::text like '24000001-%')<>50 then raise exception 'Jeu démo incomplet : inspection nécessaire'; end if;
    raise notice 'Jeu démo significatif déjà chargé : aucune donnée modifiée'; return;
  end if;
  if jsonb_array_length(adresses)<>20 or jsonb_array_length(identites)<>50 then raise exception 'Données source invalides'; end if;

  -- Les nouveaux clubs n’écrasent jamais une fiche existante.
  for i in 1..20 loop
    a:=adresses->(i-1); c:=pg_temp.demo_uuid(2,i);
    info:=jsonb_build_object('site','https://example.org/clubs/demo-'||i,'reservation',case when i%3=0 then '' else 'https://example.org/reservations/demo-'||i end,
      'email','club.demo.'||i||'@openranking.invalid','telephone','','facebook','','instagram','','whatsapp','',
      'terrains',jsonb_build_array(jsonb_build_object('surface',surfaces[(i-1)%5+1],'couverts',i%3,'exterieurs',2+i%4)), 'bureau','[]'::jsonb);
    insert into public.clubs(id,nom,nom_normalise,code_postal,commune,code_commune,latitude,longitude,adresse,informations,created_at,updated_at,revision)
      values(c,'Club Démo — '||(a->>'ville'),public.texte_sans_accent('Club Démo — '||(a->>'ville')),a->>'codePostal',a->>'commune',a->>'codeCommune',
        (a->>'latitude')::double precision,(a->>'longitude')::double precision,a-'ville',info,now()-interval '100 days',now()-interval '2 days',1);
  end loop;

  for i in 1..50 loop
    u:=pg_temp.demo_uuid(1,i); a:=adresses->((i-1)%20); c:=pg_temp.demo_uuid(2,(i-1)%20+1);
    v_prenom:=identites->(i-1)->>0; v_nom:=(identites->(i-1)->>1)||' Démo'; v_sexe:=case when i%2=1 then 'F' else 'M' end;
    v_rang:=rangs[(i*7)%array_length(rangs,1)+1];
    insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,
      confirmation_token,recovery_token,email_change_token_new,email_change,email_change_token_current,reauthentication_token)
    values('00000000-0000-0000-0000-000000000000',u,'authenticated','authenticated','demo.joueur.'||i||'@openranking.invalid','',
      now()-interval '95 days','{"provider":"seed","providers":["seed"],"demo_dataset":"significatif-v1"}'::jsonb,
      jsonb_build_object('prenom',v_prenom,'nom',v_nom,'sexe',v_sexe,'classement_federal',v_rang),now()-interval '100 days',now(),
      '','','','','','');
    update public.users set notifications_email=false,notifications_push=false,created_at=now()-interval '100 days',
      ancre_geo=case when i%5=0 then 'domicile' else 'club' end,
      club=case when i%5=0 then null else 'Club Démo — '||(a->>'ville') end,
      club_id=case when i%5=0 then null else c end,
      code_postal=a->>'codePostal',commune=a->>'commune',latitude=(a->>'latitude')::double precision,longitude=(a->>'longitude')::double precision
      where id=u;
  end loop;

  -- Bureau rattaché à des joueurs fictifs, avec deux révisions pour tester la modération.
  for i in 1..20 loop
    c:=pg_temp.demo_uuid(2,i);
    insert into public.club_revisions(club_id,auteur_id,apres,motif,created_at)
      select c,pg_temp.demo_uuid(1,i),to_jsonb(clubs.*),'Création de démonstration',now()-interval '10 days' from public.clubs where id=c;
    update public.clubs set updated_by=pg_temp.demo_uuid(1,i),revision=2,
      informations=jsonb_set(informations,'{bureau}',jsonb_build_array(
        jsonb_build_object('prenom',identites->(i-1)->>0,'nom',(identites->(i-1)->>1)||' Démo','fonction','Présidence','userId',pg_temp.demo_uuid(1,i)::text),
        jsonb_build_object('prenom',identites->(i+19)->>0,'nom',(identites->(i+19)->>1)||' Démo','fonction','Trésorerie','userId',pg_temp.demo_uuid(1,i+20)::text)))
      where id=c;
    insert into public.club_revisions(club_id,auteur_id,avant,apres,motif,created_at)
      select c,pg_temp.demo_uuid(1,i),r.apres,to_jsonb(clubs.*),'Ajout du bureau fictif',now()-interval '2 days'
      from public.clubs cross join lateral (select apres from public.club_revisions where club_id=c order by created_at limit 1) r where clubs.id=c;
  end loop;

  -- 180 rencontres amicales terminées, réparties sur les trois derniers mois.
  for i in 1..180 loop
    idx:=(i-1)%50+1; idx2:=(i*7+13)%50+1; if idx=idx2 then idx2:=idx2%50+1; end if;
    insert into public.matches(id,joueur1_id,joueur2_id) values(pg_temp.demo_uuid(3,i),pg_temp.demo_uuid(1,idx),pg_temp.demo_uuid(1,idx2));
    perform pg_temp.demo_terminer(pg_temp.demo_uuid(3,i),now()-interval '90 days'+i*interval '8 hours',i);
  end loop;

  -- Deux rencontres récentes pour contrôler les formats dans le carrousel :
  -- un match en 3 sets classique, puis un match en 2 sets avec super tie-break.
  insert into public.matches(id,joueur1_id,joueur2_id)
    values(pg_temp.demo_uuid(3,190),pg_temp.demo_uuid(1,1),pg_temp.demo_uuid(1,2));
  perform pg_temp.demo_terminer(pg_temp.demo_uuid(3,190),now()-interval '1 day',191,'6-4 3-6 7-5','deux_sets_gagnants');
  insert into public.matches(id,joueur1_id,joueur2_id)
    values(pg_temp.demo_uuid(3,191),pg_temp.demo_uuid(1,3),pg_temp.demo_uuid(1,4));
  perform pg_temp.demo_terminer(pg_temp.demo_uuid(3,191),now()-interval '2 hours',193,'6-4 3-6 10-6','deux_sets_gagnants_super_tie_break');

  -- Six tournois : deux terminés, deux en cours et deux ouverts aux inscriptions.
  for i in 1..6 loop
    t:=pg_temp.demo_uuid(4,i); c:=pg_temp.demo_uuid(2,case when i<=3 then i else i+5 end);
    a:=adresses->(case when i<=3 then i else i+5 end-1);
    n:=case when i=3 then 12 when i=5 then 10 when i=6 then 6 else 8 end;
    insert into public.tournaments(id,nom,organisateur_id,type,format,phase_finale,pool_size,max_participants,inscriptions_ouvertes,
      date_debut,date_fin,date_limite_inscription,lieu_ancre,club_id,lieu_club,commune,code_postal,created_at,format_jeu)
    values(t,noms_tournois[i],pg_temp.demo_uuid(1,(i-1)*8+1),case when i=6 then 'prive' else 'ouvert' end,
      case when i in (2,4,6) then 'elimination_directe' else 'poule' end,false,case when i in (1,3,5) then 4 else null end,
      case when i=3 then 12 when i=5 then 16 else 8 end,i>=5,
      current_date+case i when 1 then -25 when 2 then -15 when 3 then -3 when 4 then -1 when 5 then 14 else 21 end,
      current_date+case i when 1 then -20 when 2 then -12 when 3 then 14 when 4 then 10 when 5 then 30 else 35 end,
      current_date+case when i>=5 then 10 else -30 end,'club',c,'Club Démo — '||(a->>'ville'),a->>'commune',a->>'codePostal',now()-interval '40 days',
      case when i=6 then 'deux_sets_gagnants_super_tie_break' else 'deux_sets_gagnants' end);
    for j in 1..n loop
      idx:=((i-1)*8+j-1)%50+1;
      insert into public.tournament_participants(tournament_id,user_id) values(t,pg_temp.demo_uuid(1,idx));
    end loop;
    if i>=5 then continue; end if;
    if i in (1,3) then
      pools:='[]'::jsonb;
      for j in 0..(n/4-1) loop
        ids:='[]'::jsonb;
        for k in 1..4 loop ids:=ids||jsonb_build_array(pg_temp.demo_uuid(1,((i-1)*8+j*4+k-1)%50+1)::text);end loop;
        pools:=pools||jsonb_build_array(jsonb_build_object('nom','Poule '||chr(65+j),'ordre',j,'participant_user_ids',ids));
      end loop;
      perform public.generate_tournament_matches(t,pools,null);
    else
      entries:='[]'::jsonb; bracket:='[]'::jsonb;
      for j in 0..7 loop entries:=entries||jsonb_build_array(jsonb_build_object('userId',pg_temp.demo_uuid(1,(i-1)*8+j+1)::text,'bracketPosition',j,'teteDeSerie',j in (0,7))); end loop;
      for j in 0..3 loop bracket:=bracket||jsonb_build_array(jsonb_build_object('round',1,'bracketPosition',j,
        'joueur1UserId',pg_temp.demo_uuid(1,(i-1)*8+j*2+1)::text,'joueur2UserId',pg_temp.demo_uuid(1,(i-1)*8+j*2+2)::text));end loop;
      perform public.generate_tournament_matches(t,null,jsonb_build_object('entries',entries,'matches',bracket));
    end if;
    if i in (1,2) then
      compteur:=0;
      loop
        select * into m from public.matches where tournament_id=t and statut='en_attente' order by round nulls first,bracket_position,id limit 1;
        exit when not found;
        compteur:=compteur+1;
        if compteur>30 then raise exception 'Boucle de tableau';end if;
        perform pg_temp.demo_terminer(m.id,now()-(case when i=1 then 25 else 15 end)*interval '1 day'+compteur*interval '1 hour',180+compteur+i);
      end loop;
    else
      compteur:=0;
      for m in select * from public.matches where tournament_id=t order by pool_id,bracket_position,id limit case when i=3 then 6 else 2 end loop
        compteur:=compteur+1;
        perform pg_temp.demo_terminer(m.id,now()-(case when i=3 then 3 else 1 end)*interval '1 day'+compteur*interval '1 hour',200+compteur+i);
      end loop;
    end if;
  end loop;

  -- Défis fictifs : en attente, acceptés, refusés, expirés et annulés.
  for i in 1..24 loop
    idx:=(i-1)%50+1;idx2:=(i*7+13)%50+1;if idx=idx2 then idx2:=idx2%50+1;end if;
    insert into public.challenges(id,challenger_id,opponent_id,statut,message,created_at,expires_at,match_id)
    values(pg_temp.demo_uuid(5,i),pg_temp.demo_uuid(1,idx),pg_temp.demo_uuid(1,idx2),
      case when i<=8 then 'accepted' when i<=16 then 'pending' when i<=20 then 'refused' when i<=22 then 'expired' else 'cancelled' end,
      'Défi fictif pour explorer la préprod locale.',case when i<=8 then (select created_at-interval '1 day' from public.matches where id=pg_temp.demo_uuid(3,i)) when i between 9 and 16 then now() else now()-interval '14 days' end,
      case when i<=8 then (select created_at+interval '2 days' from public.matches where id=pg_temp.demo_uuid(3,i)) when i between 9 and 16 then now()+interval '72 hours' else now()-interval '11 days' end,
      case when i<=8 then pg_temp.demo_uuid(3,i) else null end);
    if i<=8 then update public.matches set challenge_id=pg_temp.demo_uuid(5,i) where id=pg_temp.demo_uuid(3,i);end if;
  end loop;
  -- Quelques scores à traiter et rencontres à venir, sans notification.
  for i in 1..5 loop
    insert into public.matches(id,joueur1_id,joueur2_id,statut,score_propose,propose_par_id,date_jouee,format_jeu)
    values(pg_temp.demo_uuid(3,180+i),pg_temp.demo_uuid(1,i),pg_temp.demo_uuid(1,i+20),
      case i when 1 then 'en_attente' when 2 then 'contre_proposition' when 3 then 'litige' when 4 then 'annule' else 'en_attente' end,
      case when i=5 then null else '6-4 6-3' end,case when i=5 then null else pg_temp.demo_uuid(1,i) end,
      case when i=5 then null else current_date-1 end,'deux_sets_gagnants');
  end loop;
  for i in 1..2 loop
    t:=pg_temp.demo_uuid(4,6);u:=pg_temp.demo_uuid(1,46+i);
    insert into public.tournament_invites(tournament_id,invited_by_id,channel,invited_user_id)
      values(t,pg_temp.demo_uuid(1,41),'joueur',u);
    insert into public.tournament_participants(tournament_id,user_id,statut) values(t,u,'invite');
  end loop;
  for i in 1..50 loop perform public.check_and_award_trophies(pg_temp.demo_uuid(1,i));end loop;

  select count(*) into clubs from public.clubs where id::text like '24000002-%';
  select count(*) into joueurs from public.users where id::text like '24000001-%' and not is_deleted;
  select count(*) into nb_matchs from public.matches where joueur1_id::text like '24000001-%' and statut in ('valide','valide_auto');
  if clubs<>20 or joueurs<>50 or nb_matchs<200 then raise exception 'Comptages démo incohérents';end if;
  if exists(select 1 from public.sport_profiles s where s.user_id::text like '24000001-%' and s.nb_matchs_joues <>
    (select count(*) from public.matches rencontre where s.user_id in (rencontre.joueur1_id,rencontre.joueur2_id) and rencontre.statut in ('valide','valide_auto'))) then raise exception 'Compteurs de matchs incohérents';end if;
  raise notice 'Jeu significatif ajouté : % clubs, % joueurs, % matchs terminés, 6 tournois, 24 défis.',clubs,joueurs,nb_matchs;
end $demo$;
commit;
