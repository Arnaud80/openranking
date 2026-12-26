-- Tests de non-régression Openranking 1.13.2.
-- Exécution : psql -U supabase_admin -d <base_jeter> -v ON_ERROR_STOP=1 -f ce_fichier
-- Aucun effet persistant : begin + rollback final.
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

create function pg_temp.affirmer(p_condition boolean, p_message text)
returns void language plpgsql as $$
begin
  if p_condition is distinct from true then raise exception 'ASSERT: %', p_message; end if;
end;
$$;

create function pg_temp.attendre_erreur(p_sql text, p_fragment text default null)
returns void language plpgsql as $$
declare v_trouvee boolean := false;
begin
  begin
    execute p_sql;
  exception when others then
    if p_fragment is null or sqlerrm like '%' || p_fragment || '%' then
      v_trouvee := true;
    else
      raise exception 'Erreur inattendue (%): %', p_fragment, sqlerrm;
    end if;
  end;
  if not v_trouvee then raise exception 'Erreur attendue absente (%): %', p_fragment, p_sql; end if;
end;
$$;

create function pg_temp.close_test(
  p_match uuid, p_vainqueur uuid, p_acteur uuid, p_statut text,
  p_score_attendu text, p_new_a numeric, p_new_b numeric,
  p_delta_attendu numeric default 0, p_score_nouveau jsonb default null
)
returns void language plpgsql as $$
declare
  v_j1 uuid; v_j2 uuid; v_resultats jsonb;
begin
  select joueur1_id, joueur2_id into v_j1, v_j2 from public.matches where id = p_match;
  select jsonb_build_array(
    (select jsonb_build_object(
      'profile_id', sp.id, 'elo_avant', sp.elo_rating + p_delta_attendu,
      'nb_matchs_avant', sp.nb_matchs_joues, 'new_elo', p_new_a)
     from public.sport_profiles sp where sp.user_id = v_j1 and sp.sport = 'tennis'),
    (select jsonb_build_object(
      'profile_id', sp.id, 'elo_avant', sp.elo_rating + p_delta_attendu,
      'nb_matchs_avant', sp.nb_matchs_joues, 'new_elo', p_new_b)
     from public.sport_profiles sp where sp.user_id = v_j2 and sp.sport = 'tennis')
  ) into v_resultats;
  perform public.close_match_with_elo(
    p_match, p_vainqueur, p_statut, p_acteur, v_resultats, p_score_attendu, p_score_nouveau
  );
end;
$$;

-- Cinq comptes jetables, confirmés, avec profils complets.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
  u.email, crypt('test-securite-not-usable', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}',
  jsonb_build_object('prenom', u.prenom, 'nom', 'Test', 'sexe', 'M'), now(), now()
from (values
  ('88888888-8888-4888-8888-888888888881'::uuid, 'security.a@openranking.invalid', 'Alice'),
  ('88888888-8888-4888-8888-888888888882'::uuid, 'security.b@openranking.invalid', 'Bob'),
  ('88888888-8888-4888-8888-888888888883'::uuid, 'security.c@openranking.invalid', 'Chloé'),
  ('88888888-8888-4888-8888-888888888884'::uuid, 'security.d@openranking.invalid', 'David'),
  ('88888888-8888-4888-8888-888888888885'::uuid, 'security.org@openranking.invalid', 'Organisateur')
) as u(id, email, prenom);

update public.users
  set nom = 'Test', ancre_geo = 'domicile', club = null, club_id = null,
      code_postal = '75004', commune = 'Paris', latitude = 48.8566, longitude = 2.3522
  where id between '88888888-8888-4888-8888-888888888881'
               and '88888888-8888-4888-8888-888888888885';
-- Le trigger Auth pose ce drapeau pendant le fixture ; une vraie requête
-- navigateur arrive dans une autre transaction, sans ce drapeau.
select set_config('app.autoriser_sync_email', 'off', true);

select pg_temp.affirmer(
  (select count(*) = 5 from public.users u
    where u.id between '88888888-8888-4888-8888-888888888881'
                   and '88888888-8888-4888-8888-888888888885'
      and public.profil_complet_pour_competition(u.id)),
  'les cinq profils jetables doivent être éligibles'
);

-- Les privileges dangereux ne sont plus accordés aux navigateurs.
select pg_temp.affirmer(not has_table_privilege('authenticated', 'public.matches', 'INSERT'), 'INSERT matches navigateur');
select pg_temp.affirmer(not has_table_privilege('authenticated', 'public.matches', 'UPDATE'), 'UPDATE matches navigateur');
select pg_temp.affirmer(not has_table_privilege('authenticated', 'public.tournament_participants', 'INSERT'), 'INSERT participants navigateur');
select pg_temp.affirmer(not has_function_privilege('authenticated', 'public.close_match_with_elo(uuid,uuid,text,uuid,jsonb,text,jsonb)', 'EXECUTE'), 'close_match_with_elo navigateur');
select pg_temp.affirmer(not has_function_privilege('anon', 'public.apply_elo_update(uuid,uuid,numeric,integer)', 'EXECUTE'), 'apply_elo_update anon');
select pg_temp.affirmer(not has_function_privilege('authenticated', 'public.check_and_award_trophies(uuid)', 'EXECUTE'), 'trophées authenticated');

-- 1. Clôture manuelle valide, historique et immuabilité du terminal.
savepoint test_cloture;
insert into public.matches (id, joueur1_id, joueur2_id, statut, score_propose, propose_par_id)
values (
  '99999999-9999-4999-8999-999999999901',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882',
  'en_attente', '6-4 6-4', '88888888-8888-4888-8888-888888888881'
);
select pg_temp.close_test(
  '99999999-9999-4999-8999-999999999901',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882',
  'valide', '6-4 6-4', 1116, 1084
);
select pg_temp.affirmer(
  (select statut = 'valide' and vainqueur_id = '88888888-8888-4888-8888-888888888881'
   from public.matches where id = '99999999-9999-4999-8999-999999999901'),
  'clôture manuelle du match'
);
select pg_temp.affirmer(
  (select count(*) = 2 from public.elo_history where match_id = '99999999-9999-4999-8999-999999999901'),
  'deux lignes elo_history dans la même transaction'
);
select pg_temp.affirmer(
  (select count(*) = 2 from public.sport_profiles sp
    where sp.user_id in ('88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882')
      and sp.nb_matchs_joues = 1),
  'compteurs ELO incrémentés une seule fois'
);
select pg_temp.attendre_erreur(
  'select pg_temp.close_test(''99999999-9999-4999-8999-999999999901'', ''88888888-8888-4888-8888-888888888881'', ''88888888-8888-4888-8888-888888888882'', ''valide'', ''6-4 6-4'', 1116, 1084)',
  'déjà clôturé'
);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select pg_temp.attendre_erreur(
  'select public.proposer_score_match(''99999999-9999-4999-8999-999999999901'', ''88888888-8888-4888-8888-888888888882'', ''6-3 6-3'', null, null, null, null, false, false, ''6-4 6-4'', ''88888888-8888-4888-8888-888888888881'')',
  'clôturé'
);
select pg_temp.attendre_erreur('update public.matches set statut = ''en_attente'' where id = ''99999999-9999-4999-8999-999999999901''', 'permission denied');
reset role;
rollback to savepoint test_cloture;

-- 2. Auto-validation refusée avant 72 h puis acceptée après, sans acteur.
savepoint test_auto;
insert into public.matches (id, joueur1_id, joueur2_id, statut, score_propose, propose_par_id, updated_at)
values (
  '99999999-9999-4999-8999-999999999902',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882',
  'en_attente', '6-4 6-4', '88888888-8888-4888-8888-888888888881', now()
);
select pg_temp.attendre_erreur(
  'select pg_temp.close_test(''99999999-9999-4999-8999-999999999902'', ''88888888-8888-4888-8888-888888888881'', null, ''valide_auto'', ''6-4 6-4'', 1116, 1084)',
  'délai'
);
update public.matches set updated_at = now() - interval '73 hours'
  where id = '99999999-9999-4999-8999-999999999902';
select pg_temp.close_test(
  '99999999-9999-4999-8999-999999999902',
  '88888888-8888-4888-8888-888888888881', null,
  'valide_auto', '6-4 6-4', 1116, 1084
);
select pg_temp.affirmer(
  (select statut = 'valide_auto' from public.matches where id = '99999999-9999-4999-8999-999999999902'),
  'validation automatique après 72 h'
);
rollback to savepoint test_auto;

-- 3. Concurrence ELO et rollback complet sur le second profil invalide.
savepoint test_atomicite;
insert into public.matches (id, joueur1_id, joueur2_id, statut, score_propose, propose_par_id)
values (
  '99999999-9999-4999-8999-999999999903',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882',
  'en_attente', '6-4 6-4', '88888888-8888-4888-8888-888888888881'
);
select pg_temp.attendre_erreur(
  'select pg_temp.close_test(''99999999-9999-4999-8999-999999999903'', ''88888888-8888-4888-8888-888888888881'', ''88888888-8888-4888-8888-888888888882'', ''valide'', ''6-4 6-4'', 1116, 1084, 1)',
  'ELO_CONCURRENT_MODIFICATION'
);
select pg_temp.attendre_erreur(
  'select pg_temp.close_test(''99999999-9999-4999-8999-999999999903'', ''88888888-8888-4888-8888-888888888881'', ''88888888-8888-4888-8888-888888888882'', ''valide'', ''6-4 6-4'', 1116, 99999)',
  'hors bornes'
);
select pg_temp.affirmer(
  (select statut = 'en_attente' and vainqueur_id is null from public.matches where id = '99999999-9999-4999-8999-999999999903'),
  'rollback du statut après échec ELO'
);
select pg_temp.affirmer(
  (select count(*) = 0 from public.elo_history where match_id = '99999999-9999-4999-8999-999999999903'),
  'rollback de tout l’historique après échec ELO'
);
select pg_temp.affirmer(
  (select count(*) = 2 from public.sport_profiles sp
    where sp.user_id in ('88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882')
      and sp.nb_matchs_joues = 0 and sp.elo_rating = 1100),
  'rollback des deux profils après échec ELO'
);
rollback to savepoint test_atomicite;

-- 4. Auto-validation d'un proposant et abandonnant hors match refusés.
savepoint test_acteurs;
insert into public.matches (id, joueur1_id, joueur2_id, statut, score_propose, propose_par_id)
values (
  '99999999-9999-4999-8999-999999999904',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882',
  'en_attente', '6-4 6-4', '88888888-8888-4888-8888-888888888881'
);
select pg_temp.attendre_erreur(
  'select pg_temp.close_test(''99999999-9999-4999-8999-999999999904'', ''88888888-8888-4888-8888-888888888881'', ''88888888-8888-4888-8888-888888888881'', ''valide'', ''6-4 6-4'', 1116, 1084)',
  'adversaire'
);
update public.matches set score_propose = null, propose_par_id = null
  where id = '99999999-9999-4999-8999-999999999904';
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select pg_temp.attendre_erreur(
  'select public.proposer_score_match(''99999999-9999-4999-8999-999999999904'', ''88888888-8888-4888-8888-888888888881'', ''6-4 2-0'', ''88888888-8888-4888-8888-888888888885'', null, null, null, false, false, null, null)',
  'participer'
);
reset role;
rollback to savepoint test_acteurs;

-- 5. Saisie organisateur atomique, et refus si l'acteur n'est pas organisateur.
savepoint test_organisateur;
insert into public.tournaments (id, nom, organisateur_id, type, format, mixite, phase_finale)
values ('77777777-7777-4777-8777-777777777771', 'Test organisateur', '88888888-8888-4888-8888-888888888885', 'prive', 'elimination_directe', 'mixte', false);
insert into public.matches (id, tournament_id, joueur1_id, joueur2_id, statut)
values (
  '99999999-9999-4999-8999-999999999905', '77777777-7777-4777-8777-777777777771',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882', 'en_attente'
);
select pg_temp.close_test(
  '99999999-9999-4999-8999-999999999905',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888885',
  'valide', null, 1116, 1084, 0,
  '{"score_propose":"6-4 6-4","propose_par_id":"88888888-8888-4888-8888-888888888881","abandon_par_id":null,"date_jouee":null,"message_score":null,"format_jeu":null}'::jsonb
);
select pg_temp.affirmer(
  (select statut = 'valide' and score_propose = '6-4 6-4' and vainqueur_id = '88888888-8888-4888-8888-888888888881'
   from public.matches where id = '99999999-9999-4999-8999-999999999905'),
  'score organisateur et clôture atomiques'
);
rollback to savepoint test_organisateur;

-- 6. Claim : mauvaise adresse refusée, bonne adresse et acceptation atomique.
savepoint test_claim;
insert into public.challenges (id, challenger_id, opponent_id, invited_email, statut, expires_at)
values (
  '66666666-6666-4666-8666-666666666661', '88888888-8888-4888-8888-888888888881',
  null, 'security.b@openranking.invalid', 'pending', now() + interval '7 days'
);
insert into public.invitations (token, kind, resource_id, created_by_id, invited_email, expires_at)
values (
  'security-test-claim', 'challenge', '66666666-6666-4666-8666-666666666661',
  '88888888-8888-4888-8888-888888888881', 'security.b@openranking.invalid', now() + interval '7 days'
);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select pg_temp.attendre_erreur('select public.claim_invitation(''security-test-claim'')', 'autre adresse email');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select public.claim_invitation('security-test-claim');
select public.accepter_defi('66666666-6666-4666-8666-666666666661', '88888888-8888-4888-8888-888888888882');
reset role;
select pg_temp.affirmer(
  (select c.statut = 'accepted' and c.match_id is not null and m.joueur2_id = '88888888-8888-4888-8888-888888888882'
   from public.challenges c join public.matches m on m.id = c.match_id
   where c.id = '66666666-6666-4666-8666-666666666661'),
  'claim puis acceptation atomique du défi'
);
rollback to savepoint test_claim;

-- 7. Email public immutable et synchronisation depuis auth.users.
savepoint test_email;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select pg_temp.affirmer(auth.uid() = '88888888-8888-4888-8888-888888888881', 'identité Auth du test email');
select pg_temp.affirmer(exists(select 1 from public.users where id = '88888888-8888-4888-8888-888888888881'), 'ligne publique visible par son propriétaire');
select pg_temp.attendre_erreur(
  'update public.users set email = ''forged@openranking.invalid'' where id = ''88888888-8888-4888-8888-888888888881''',
  'synchronisé'
);
reset role;
update auth.users set email = 'security.a.nouveau@openranking.invalid', updated_at = now()
  where id = '88888888-8888-4888-8888-888888888881';
select pg_temp.affirmer(
  (select email = 'security.a.nouveau@openranking.invalid' from public.users where id = '88888888-8888-4888-8888-888888888881'),
  'synchronisation auth.users → public.users'
);
rollback to savepoint test_email;

-- 8. Capacité du tournoi et verrou après génération du tirage.
savepoint test_tournoi_capacite;
insert into public.tournaments (id, nom, organisateur_id, type, format, max_participants, phase_finale)
values ('77777777-7777-4777-8777-777777777772', 'Capacité 1', '88888888-8888-4888-8888-888888888885', 'ouvert', 'elimination_directe', 1, false);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select public.inscrire_tournoi('77777777-7777-4777-8777-777777777772', '88888888-8888-4888-8888-888888888881', null);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select pg_temp.attendre_erreur(
  'select public.inscrire_tournoi(''77777777-7777-4777-8777-777777777772'', ''88888888-8888-4888-8888-888888888882'', null)',
  'Tournoi complet'
);
reset role;
rollback to savepoint test_tournoi_capacite;

savepoint test_tournoi_tirage;
insert into public.tournaments (id, nom, organisateur_id, type, format, max_participants, phase_finale)
values ('77777777-7777-4777-8777-777777777773', 'Tirage verrouillé', '88888888-8888-4888-8888-888888888885', 'ouvert', 'elimination_directe', 2, false);
insert into public.tournament_participants (tournament_id, user_id, statut)
values
  ('77777777-7777-4777-8777-777777777773', '88888888-8888-4888-8888-888888888881', 'inscrit'),
  ('77777777-7777-4777-8777-777777777773', '88888888-8888-4888-8888-888888888882', 'inscrit');
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888885"}', true);
select public.generate_tournament_matches(
  '77777777-7777-4777-8777-777777777773', null,
  '{"entries":[{"userId":"88888888-8888-4888-8888-888888888881","bracketPosition":0,"teteDeSerie":false},{"userId":"88888888-8888-4888-8888-888888888882","bracketPosition":1,"teteDeSerie":false}],"matches":[{"round":1,"bracketPosition":0,"joueur1UserId":"88888888-8888-4888-8888-888888888881","joueur2UserId":"88888888-8888-4888-8888-888888888882"}]}'::jsonb
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select pg_temp.attendre_erreur(
  'select public.inscrire_tournoi(''77777777-7777-4777-8777-777777777773'', ''88888888-8888-4888-8888-888888888883'', null)',
  'tirage'
);
reset role;
rollback to savepoint test_tournoi_tirage;

-- 9. Push : allowlist, 10 maximum et absence de vol d'endpoint.
savepoint test_push;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
do $$
declare i integer;
begin
  for i in 1..10 loop
    perform public.enregistrer_abonnement_push(
      'https://fcm.googleapis.com/fcm/send/security-' || i,
      'abcdefghijklmnop', 'abcdefgh'
    );
  end loop;
end;
$$;
select pg_temp.attendre_erreur(
  'select public.enregistrer_abonnement_push(''https://fcm.googleapis.com/fcm/send/security-11'', ''abcdefghijklmnop'', ''abcdefgh'')',
  'Maximum de 10'
);
select pg_temp.attendre_erreur(
  'select public.enregistrer_abonnement_push(''https://example.com/fcm/send/security-'', ''abcdefghijklmnop'', ''abcdefgh'')',
  'Fournisseur'
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select pg_temp.attendre_erreur(
  'select public.enregistrer_abonnement_push(''https://fcm.googleapis.com/fcm/send/security-1'', ''abcdefghijklmnop'', ''abcdefgh'')',
  'autre compte'
);
reset role;
rollback to savepoint test_push;

-- 10. Parcours applicatifs : création/acceptation de défi et invitation email.
savepoint test_parcours_defi;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select (public.creer_defi_inscrit(
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882', 'tennis', null
))->>'id' as defi_id \gset
select pg_temp.attendre_erreur(
  'select public.creer_defi_inscrit(''88888888-8888-4888-8888-888888888881'', ''88888888-8888-4888-8888-888888888882'', ''tennis'', null)',
  'défi en attente'
);
select (public.creer_defi_invitation(
  '88888888-8888-4888-8888-888888888881', 'security.c@openranking.invalid',
  'tennis', null, now() + interval '7 days'
))->>'id' as invitation_defi_id \gset
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select public.accepter_defi(:'defi_id', '88888888-8888-4888-8888-888888888882');
reset role;
select pg_temp.affirmer(
  (select statut = 'accepted' and match_id is not null from public.challenges where id = :'defi_id'),
  'création puis acceptation de défi via les RPC applicatives'
);
select pg_temp.affirmer(
  (select invited_email = 'security.c@openranking.invalid' and statut = 'pending'
   from public.challenges where id = :'invitation_defi_id'),
  'création de défi par email via la RPC applicative'
);
rollback to savepoint test_parcours_defi;

-- 11. Déclaration, proposition, contre-proposition puis validation par l'autre.
savepoint test_parcours_score;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select (public.declarer_match_non_planifie(
  '88888888-8888-4888-8888-888888888883', '88888888-8888-4888-8888-888888888884'
))->>'id' as match_score_id \gset
select public.proposer_score_match(
  :'match_score_id', '88888888-8888-4888-8888-888888888883', '6-4 6-4',
  null, current_date, null, 'deux_sets_gagnants', true, false, null, null
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888884"}', true);
select public.proposer_score_match(
  :'match_score_id', '88888888-8888-4888-8888-888888888884', '6-4 6-4',
  null, current_date, null, null, false, true, '6-4 6-4', '88888888-8888-4888-8888-888888888883'
);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.close_test(
  :'match_score_id', '88888888-8888-4888-8888-888888888883',
  '88888888-8888-4888-8888-888888888883', 'valide', '6-4 6-4', 1116, 1084
);
select pg_temp.affirmer(
  (select statut = 'valide' and propose_par_id = '88888888-8888-4888-8888-888888888884'
   from public.matches where id = :'match_score_id'),
  'proposition/contre-proposition puis validation par l’adversaire du proposant'
);
rollback to savepoint test_parcours_score;

-- 12. Nettoyage d'une déclaration restée sans score.
savepoint test_annulation_declaration;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select (public.declarer_match_non_planifie(
  '88888888-8888-4888-8888-888888888883', '88888888-8888-4888-8888-888888888884'
))->>'id' as match_nu_id \gset
select public.annuler_match_sans_score(:'match_nu_id', '88888888-8888-4888-8888-888888888883');
reset role;
select pg_temp.affirmer(
  (select statut = 'annule' from public.matches where id = :'match_nu_id'),
  'annulation RPC d’un match déclaré sans score'
);
rollback to savepoint test_annulation_declaration;

-- 13. Invitations de tournoi, quota et réponse du joueur invité.
savepoint test_parcours_invitations;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.tournaments (id, nom, organisateur_id, type, format, max_participants, phase_finale)
values ('77777777-7777-4777-8777-777777777774', 'Invitations RPC', '88888888-8888-4888-8888-888888888885', 'prive', 'elimination_directe', 3, false);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888885"}', true);
select public.inviter_email_tournoi(
  '77777777-7777-4777-8777-777777777774', '88888888-8888-4888-8888-888888888885', 'security.new@openranking.invalid'
);
select public.invite_existing_player(
  '77777777-7777-4777-8777-777777777774', '88888888-8888-4888-8888-888888888881'
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select public.repondre_invitation_tournoi(
  '77777777-7777-4777-8777-777777777774', '88888888-8888-4888-8888-888888888881', true
);
select public.se_desinscrire_tournoi(
  '77777777-7777-4777-8777-777777777774', '88888888-8888-4888-8888-888888888881'
);
reset role;
select pg_temp.affirmer(
  (select statut = 'retire' from public.tournament_participants
    where tournament_id = '77777777-7777-4777-8777-777777777774'
      and user_id = '88888888-8888-4888-8888-888888888881'),
  'invitation puis réponse et désinscription via les RPC'
);
select pg_temp.affirmer(
  (select count(*) = 2 from public.tournament_invites where tournament_id = '77777777-7777-4777-8777-777777777774'),
  'deux canaux d’invitation créés avec le quota transactionnel'
);
rollback to savepoint test_parcours_invitations;

-- 14. Tombstone d'un compte supprimé et ELO initial hors barème refusé.
savepoint test_tombstone;
update public.users set is_deleted = true, deleted_at = now()
  where id = '88888888-8888-4888-8888-888888888883';
select pg_temp.affirmer(
  (select count(*) = 1 and bool_and(prenom is null and nom is null and email is null and commune is null and avatar_url is null)
   from public.get_public_profiles(array['88888888-8888-4888-8888-888888888883'::uuid])),
  'tombstone sans ancienne PII'
);
rollback to savepoint test_tombstone;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select pg_temp.attendre_erreur(
  'insert into public.sport_profiles (user_id, sport, elo_rating) values (''88888888-8888-4888-8888-888888888881'', ''badminton'', 9999)',
  'hors barème'
);
reset role;

-- 15. Colonnes secrètes, jetons de tournoi et messages personnels.
savepoint test_colonnes_secretes;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.tournaments (id, nom, organisateur_id, type, format, phase_finale, lien_invitation)
values (
  '77777777-7777-4777-8777-777777777775', 'Tournoi privé secret',
  '88888888-8888-4888-8888-888888888885', 'prive', 'elimination_directe', false,
  '12345678-1234-4123-8123-123456789abc'
);
insert into public.matches (id, joueur1_id, joueur2_id, statut, message_score)
values (
  '99999999-9999-4999-8999-999999999906',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888882',
  'en_attente', 'Message personnel privé'
);
insert into public.admin_settings (cle, valeur, description)
values ('lien_communaute_whatsapp', '"https://chat.whatsapp.com/secret"'::jsonb, 'Test secret')
on conflict (cle) do update set valeur = excluded.valeur;
select pg_temp.affirmer(not has_column_privilege('anon', 'public.tournaments', 'lien_invitation', 'SELECT'), 'jeton tournoi lisible anon');
select pg_temp.affirmer(not has_column_privilege('authenticated', 'public.tournaments', 'lien_invitation', 'SELECT'), 'jeton tournoi lisible authenticated');
select pg_temp.affirmer(has_column_privilege('anon', 'public.tournaments', 'nom', 'SELECT'), 'colonnes publiques tournoi conservées');
select pg_temp.affirmer(not has_column_privilege('anon', 'public.matches', 'message_score', 'SELECT'), 'message score lisible anon');
select pg_temp.affirmer(not has_column_privilege('authenticated', 'public.matches', 'message_score', 'SELECT'), 'message score lisible authenticated');
select pg_temp.affirmer(has_column_privilege('anon', 'public.matches', 'score_propose', 'SELECT'), 'colonnes publiques match conservées');
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select pg_temp.attendre_erreur(
  'select lien_invitation from public.tournaments where id = ''77777777-7777-4777-8777-777777777775''',
  'permission denied'
);
select pg_temp.attendre_erreur(
  'select message_score from public.matches where id = ''99999999-9999-4999-8999-999999999906''',
  'permission denied'
);
select pg_temp.affirmer(
  not exists(select 1 from public.admin_settings where cle = 'lien_communaute_whatsapp'),
  'lien WhatsApp masqué par la RLS'
);
select pg_temp.attendre_erreur(
  'select public.lire_lien_invitation_tournoi(''77777777-7777-4777-8777-777777777775'')',
  'Non autorisé'
);
select pg_temp.affirmer(
  public.resoudre_lien_invitation_tournoi('12345678-1234-4123-8123-123456789abc')
    = '77777777-7777-4777-8777-777777777775',
  'résolution par possession du jeton conservée'
);
select pg_temp.affirmer(
  (select count(*) = 1 and bool_and(message_score = 'Message personnel privé')
   from public.lire_messages_score_match(array['99999999-9999-4999-8999-999999999906'::uuid])),
  'participant autorisé à lire le message via la RPC'
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select pg_temp.affirmer(
  (select count(*) = 0 from public.lire_messages_score_match(array['99999999-9999-4999-8999-999999999906'::uuid])),
  'tiers exclu du message personnel'
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888885"}', true);
select pg_temp.affirmer(
  public.lire_lien_invitation_tournoi('77777777-7777-4777-8777-777777777775')
    = '12345678-1234-4123-8123-123456789abc',
  'organisateur autorisé à lire son jeton via la RPC'
);
reset role;
rollback to savepoint test_colonnes_secretes;

-- 16. Impossibilité de remplacer un profil ELO played en changeant de sport.
savepoint test_sport_immuable;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.sport_profiles
  set nb_matchs_joues = 4, elo_rating = 1234
  where user_id = '88888888-8888-4888-8888-888888888881' and sport = 'tennis';
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select pg_temp.attendre_erreur(
  'update public.sport_profiles set sport = ''badminton'' where user_id = ''88888888-8888-4888-8888-888888888881'' and sport = ''tennis''',
  'immuables'
);
select pg_temp.attendre_erreur(
  'update public.sport_profiles set elo_rating = 1100 where user_id = ''88888888-8888-4888-8888-888888888881'' and sport = ''tennis''',
  'figé'
);
reset role;
select pg_temp.affirmer(
  (select sport = 'tennis' and nb_matchs_joues = 4 and elo_rating = 1234
   from public.sport_profiles where user_id = '88888888-8888-4888-8888-888888888881' and sport = 'tennis'),
  'profil ELO inchangé après les tentatives'
);
rollback to savepoint test_sport_immuable;

-- 17. Quota transactionnel des propositions directes.
savepoint test_quota_propositions;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
do $$
declare i integer;
begin
  for i in 1..3 loop
    insert into public.match_proposals (
      auteur_id, invited_email, score_propose, vainqueur_est_auteur, date_jouee, expires_at
    ) values (
      '88888888-8888-4888-8888-888888888881',
      'quota-' || i || '@openranking.invalid', '6-4 6-4', true, current_date, now() + interval '7 days'
    );
  end loop;
end;
$$;
select pg_temp.attendre_erreur(
  'insert into public.match_proposals (auteur_id, invited_email, score_propose, vainqueur_est_auteur, date_jouee, expires_at) values (''88888888-8888-4888-8888-888888888881'', ''quota-4@openranking.invalid'', ''6-4 6-4'', true, current_date, now() + interval ''7 days'')',
  'déjà 3'
);
reset role;
rollback to savepoint test_quota_propositions;

-- 18. Binding invitation/ressource, parcours légitime et faux jetons legacy.
savepoint test_binding_invitations;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select now() + interval '7 days' as expiration_liee \gset
insert into public.match_proposals (
  auteur_id, invited_email, score_propose, vainqueur_est_auteur, date_jouee, expires_at
) values (
  '88888888-8888-4888-8888-888888888883', 'security.b@openranking.invalid',
  '6-4 6-4', true, current_date, :'expiration_liee'
) returning id as proposition_liee \gset
insert into public.invitations (kind, resource_id, created_by_id, invited_email, expires_at)
values ('match', :'proposition_liee', '88888888-8888-4888-8888-888888888883', 'security.b@openranking.invalid', :'expiration_liee')
returning token as jeton_lie \gset
select pg_temp.attendre_erreur(
  'insert into public.invitations (kind, resource_id, created_by_id, invited_email, expires_at) values (''match'', gen_random_uuid(), ''88888888-8888-4888-8888-888888888883'', ''security.b@openranking.invalid'', now() + interval ''7 days'')',
  'non liée'
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select public.claim_invitation(:'jeton_lie');
reset role;
select pg_temp.affirmer(
  (select statut = 'acceptee' and match_id is not null from public.match_proposals where id = :'proposition_liee'),
  'invitation légitime créée puis réclamée'
);
rollback to savepoint test_binding_invitations;

savepoint test_binding_parcours_legitimes;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888881"}', true);
select (public.creer_defi_invitation(
  '88888888-8888-4888-8888-888888888881', 'security.b@openranking.invalid',
  'tennis', null, now() + interval '7 days'
))->>'id' as defi_legitime \gset
select expires_at as expiration_defi from public.challenges where id = :'defi_legitime' \gset
insert into public.invitations (kind, resource_id, created_by_id, invited_email, expires_at)
values ('challenge', :'defi_legitime', '88888888-8888-4888-8888-888888888881', 'security.b@openranking.invalid', :'expiration_defi');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888885"}', true);
insert into public.tournaments (id, nom, organisateur_id, type, format, phase_finale)
values ('77777777-7777-4777-8777-777777777780', 'Invitation légitime', '88888888-8888-4888-8888-888888888885', 'prive', 'elimination_directe', false);
select public.inviter_email_tournoi('77777777-7777-4777-8777-777777777780', '88888888-8888-4888-8888-888888888885', 'security.new@openranking.invalid');
insert into public.invitations (kind, resource_id, created_by_id, invited_email, expires_at)
values ('tournament', '77777777-7777-4777-8777-777777777780', '88888888-8888-4888-8888-888888888885', 'security.new@openranking.invalid', now() + interval '7 days');
reset role;
select pg_temp.affirmer(
  (select count(*) = 2 from public.invitations where (kind = 'challenge' and resource_id = :'defi_legitime') or (kind = 'tournament' and resource_id = '77777777-7777-4777-8777-777777777780')),
  'invitations défi et tournoi légitimes acceptées par le trigger de binding'
);
rollback to savepoint test_binding_parcours_legitimes;

savepoint test_faux_jetons;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.challenges (id, challenger_id, opponent_id, invited_email, statut, expires_at)
values (
  '66666666-6666-4666-8666-666666666662', '88888888-8888-4888-8888-888888888884',
  null, 'security.b@openranking.invalid', 'pending', now() + interval '7 days'
);
insert into public.invitations (token, kind, resource_id, created_by_id, invited_email, expires_at)
values (
  'security-forged-challenge', 'challenge', '66666666-6666-4666-8666-666666666662',
  '88888888-8888-4888-8888-888888888883', 'security.b@openranking.invalid', now() + interval '7 days'
);
insert into public.match_proposals (
  id, auteur_id, invited_email, score_propose, vainqueur_est_auteur, date_jouee, expires_at
) values (
  '99999999-9999-4999-8999-999999999907', '88888888-8888-4888-8888-888888888884',
  'security.b@openranking.invalid', '6-4 6-4', true, current_date, now() + interval '7 days'
);
insert into public.invitations (token, kind, resource_id, created_by_id, invited_email, expires_at)
values (
  'security-forged-match', 'match', '99999999-9999-4999-8999-999999999907',
  '88888888-8888-4888-8888-888888888883', 'security.b@openranking.invalid', now() + interval '7 days'
);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select pg_temp.attendre_erreur('select public.claim_invitation(''security-forged-challenge'')', 'non liée');
select pg_temp.attendre_erreur('select public.claim_invitation(''security-forged-match'')', 'non liée');
reset role;
rollback to savepoint test_faux_jetons;

-- 19. Le claim d'un match revérifie l'éligibilité des deux comptes.
savepoint test_claim_eligibilite;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.match_proposals (
  id, auteur_id, invited_email, score_propose, vainqueur_est_auteur, date_jouee, expires_at
) values (
  '99999999-9999-4999-8999-999999999908', '88888888-8888-4888-8888-888888888884',
  'security.b@openranking.invalid', '6-4 6-4', true, current_date, now() + interval '7 days'
);
insert into public.invitations (token, kind, resource_id, created_by_id, invited_email, expires_at)
values (
  'security-eligibilite-match', 'match', '99999999-9999-4999-8999-999999999908',
  '88888888-8888-4888-8888-888888888884', 'security.b@openranking.invalid', now() + interval '7 days'
);
update public.users set is_blocked = true where id = '88888888-8888-4888-8888-888888888884';
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888882"}', true);
select pg_temp.attendre_erreur('select public.claim_invitation(''security-eligibilite-match'')', 'complet et confirmé');
reset role;
rollback to savepoint test_claim_eligibilite;

-- 20. Préférence non_mixte et refus d'invitation après tirage.
savepoint test_preference_tournoi;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.users set preference_mixite = 'non_mixte' where id = '88888888-8888-4888-8888-888888888883';
insert into public.tournaments (id, nom, organisateur_id, type, format, mixite, phase_finale)
values ('77777777-7777-4777-8777-777777777776', 'Mixte refusé', '88888888-8888-4888-8888-888888888885', 'ouvert', 'elimination_directe', 'mixte', false);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select pg_temp.attendre_erreur(
  'select public.inscrire_tournoi(''77777777-7777-4777-8777-777777777776'', ''88888888-8888-4888-8888-888888888883'', null)',
  'préférence de mixité'
);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.tournaments (id, nom, organisateur_id, type, format, mixite, phase_finale)
values ('77777777-7777-4777-8777-777777777777', 'Masculin accepté', '88888888-8888-4888-8888-888888888885', 'ouvert', 'elimination_directe', 'masculin', false);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select public.inscrire_tournoi('77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888883', null);
reset role;
rollback to savepoint test_preference_tournoi;

savepoint test_refus_apres_valide;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.tournaments (id, nom, organisateur_id, type, format, phase_finale)
values ('77777777-7777-4777-8777-777777777778', 'Refus après validé', '88888888-8888-4888-8888-888888888885', 'prive', 'elimination_directe', false);
insert into public.tournament_participants (tournament_id, user_id, statut)
values (
  '77777777-7777-4777-8777-777777777778', '88888888-8888-4888-8888-888888888881', 'inscrit'
), (
  '77777777-7777-4777-8777-777777777778', '88888888-8888-4888-8888-888888888883', 'invite'
);
insert into public.tournament_invites (tournament_id, invited_by_id, channel, invited_user_id, statut)
values ('77777777-7777-4777-8777-777777777778', '88888888-8888-4888-8888-888888888885', 'joueur', '88888888-8888-4888-8888-888888888883', 'en_attente');
insert into public.matches (id, tournament_id, joueur1_id, joueur2_id, statut, vainqueur_id, score_propose, propose_par_id)
values (
  '99999999-9999-4999-8999-999999999909', '77777777-7777-4777-8777-777777777778',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888883',
  'valide', '88888888-8888-4888-8888-888888888881', '6-4 6-4',
  '88888888-8888-4888-8888-888888888881'
);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select pg_temp.attendre_erreur(
  'select public.repondre_invitation_tournoi(''77777777-7777-4777-8777-777777777778'', ''88888888-8888-4888-8888-888888888883'', false)',
  'déjà joué'
);
reset role;
select pg_temp.affirmer(
  (select statut = 'en_attente' from public.tournament_invites where tournament_id = '77777777-7777-4777-8777-777777777778' and invited_user_id = '88888888-8888-4888-8888-888888888883'),
  'refus après match validé sans effet'
);
rollback to savepoint test_refus_apres_valide;

savepoint test_refus_non_terminal;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.tournaments (id, nom, organisateur_id, type, format, phase_finale)
values ('77777777-7777-4777-8777-777777777779', 'Refus non terminal', '88888888-8888-4888-8888-888888888885', 'prive', 'elimination_directe', false);
insert into public.tournament_participants (tournament_id, user_id, statut)
values (
  '77777777-7777-4777-8777-777777777779', '88888888-8888-4888-8888-888888888881', 'inscrit'
), (
  '77777777-7777-4777-8777-777777777779', '88888888-8888-4888-8888-888888888883', 'invite'
);
insert into public.tournament_invites (tournament_id, invited_by_id, channel, invited_user_id, statut)
values ('77777777-7777-4777-8777-777777777779', '88888888-8888-4888-8888-888888888885', 'joueur', '88888888-8888-4888-8888-888888888883', 'en_attente');
insert into public.matches (id, tournament_id, joueur1_id, joueur2_id, statut)
values (
  '99999999-9999-4999-8999-999999999910', '77777777-7777-4777-8777-777777777779',
  '88888888-8888-4888-8888-888888888881', '88888888-8888-4888-8888-888888888883', 'en_attente'
);
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"88888888-8888-4888-8888-888888888883"}', true);
select public.repondre_invitation_tournoi('77777777-7777-4777-8777-777777777779', '88888888-8888-4888-8888-888888888883', false);
reset role;
select pg_temp.affirmer(
  (select statut = 'annule' from public.matches where id = '99999999-9999-4999-8999-999999999910'),
  'match non terminal annulé par le refus'
);
select pg_temp.affirmer(
  (select statut = 'retire' from public.tournament_participants where tournament_id = '77777777-7777-4777-8777-777777777779' and user_id = '88888888-8888-4888-8888-888888888883'),
  'participant retiré par le refus'
);
select pg_temp.affirmer(
  (select statut = 'refusee' from public.tournament_invites where tournament_id = '77777777-7777-4777-8777-777777777779' and invited_user_id = '88888888-8888-4888-8888-888888888883'),
  'invitation marquée refusée'
);
rollback to savepoint test_refus_non_terminal;

-- 21. Le refus anonyme prévu par la landing reste fonctionnel sans privilèges table.
savepoint test_refus_anonyme;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.match_proposals (
  id, auteur_id, invited_email, score_propose, vainqueur_est_auteur, date_jouee, expires_at
) values (
  '99999999-9999-4999-8999-999999999911', '88888888-8888-4888-8888-888888888881',
  'anon.refus@openranking.invalid', '6-4 6-4', true, current_date, now() + interval '7 days'
);
insert into public.invitations (token, kind, resource_id, created_by_id, invited_email, expires_at)
values (
  'security-anon-refus', 'match', '99999999-9999-4999-8999-999999999911',
  '88888888-8888-4888-8888-888888888881', 'anon.refus@openranking.invalid', now() + interval '7 days'
);
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select pg_temp.affirmer(
  (public.refuser_invitation_match('security-anon-refus'))->>'ok' = 'true',
  'refus anonyme autorisé par jeton'
);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.affirmer(
  (select statut = 'refusee' from public.match_proposals where id = '99999999-9999-4999-8999-999999999911'),
  'proposition refusée sans écriture directe anonyme'
);
select pg_temp.affirmer(
  (select statut = 'annulee' from public.invitations where token = 'security-anon-refus'),
  'invitation annulée sans écriture directe anonyme'
);
rollback to savepoint test_refus_anonyme;

rollback;
select 'OK — sécurité production 1.13.2' as resultat;
