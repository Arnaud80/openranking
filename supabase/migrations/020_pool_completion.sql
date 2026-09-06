-- Openranking — Migration incrémentale : clôture des poules, classement final
-- et trophées "victoire de poule" / "podium de poule"
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (préprod, puis prod une fois validé). Ré-exécutable sans erreur.
--
-- Contenu :
--   1. tournament_participants.classement_poule : rang final dans la poule
--      (1 = vainqueur), null tant que la poule n'est pas terminée. Écrit une
--      seule fois, par la RPC cloturer_poule_si_terminee ci-dessous.
--   2. Protection de cette colonne par le trigger protege_seeding_participant
--      (même mécanisme de drapeau transaction-local que le tirage, cf. 019).
--   3. RPC security definer cloturer_poule_si_terminee(p_pool_id) : détecte
--      qu'une poule est terminée (tous ses matchs en statut terminal, au
--      moins un validé) et calcule/persiste le classement final CÔTÉ SQL —
--      jamais fourni par le client, même posture que la faille C1 (019).
--      Règle de départage : victoires, puis confrontation directe (égalité à
--      deux joueurs), puis différence de sets, puis différence de jeux, puis
--      user_id (déterministe).
--   4. Nouvelles catégories de trophées 'victoire_poule' et 'podium_poule'
--      (podium = classement_poule 1 à 3), comptées par
--      check_and_award_trophies à partir de classement_poule.
--   5. Backfill : clôture des poules déjà terminées avant cette migration et
--      recalcul des trophées des joueurs concernés.

begin;

-- 1. Rang final dans la poule (1 = vainqueur). Null tant que la poule n'est
--    pas terminée. Lisible publiquement comme le reste de la ligne (le
--    classement d'un tournoi est une donnée publique, comme l'ELO).
alter table public.tournament_participants
  add column if not exists classement_poule integer;

-- 2. Le trigger H7 protège désormais aussi classement_poule : seul
--    cloturer_poule_si_terminee (qui pose le drapeau) ou le service-role
--    peuvent l'écrire — un joueur ne peut pas s'auto-déclarer vainqueur de
--    poule via un update direct de sa propre ligne.
create or replace function public.protege_seeding_participant()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role()
     or coalesce(current_setting('app.autoriser_seeding', true), '') = 'on'
     or coalesce(current_setting('app.autoriser_classement_poule', true), '') = 'on' then
    return new;
  end if;
  if new.pool_id is distinct from old.pool_id
     or new.bracket_position is distinct from old.bracket_position
     or new.tete_de_serie is distinct from old.tete_de_serie
     or new.classement_poule is distinct from old.classement_poule then
    raise exception 'Le tirage (poule/position/tête de série) et le classement de poule sont gérés par l''application';
  end if;
  return new;
end;
$$;

-- 3. Clôture d'une poule terminée : calcule et persiste le classement final.
--    Renvoie true si la poule vient d'être clôturée par cet appel, false dans
--    tous les autres cas (poule inexistante, déjà clôturée, matchs restants,
--    aucun match validé) — idempotente, appelable en best-effort après chaque
--    clôture de match de poule et balayée par le batch quotidien.
create or replace function public.cloturer_poule_si_terminee(p_pool_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pool public.tournament_pools;
  v_nb_matchs integer;
  v_nb_non_terminaux integer;
  v_nb_valides integer;
  v_deja_classee integer;
  v_joueurs uuid[];
  v_victoires integer[];
  v_nb_joueurs integer;
  v_i integer;
  v_tmp_joueur uuid;
  v_vainqueur_direct uuid;
begin
  select * into v_pool from public.tournament_pools where id = p_pool_id;
  if v_pool is null then
    return false;
  end if;

  -- Autorisation : batch service-role, organisateur du tournoi, ou
  -- participant au tournoi (c'est un joueur qui, en validant le dernier
  -- score, déclenche la clôture de sa poule). Jamais le rôle anon : la
  -- fonction lui est de toute façon révoquée (cf. revoke plus bas), et le
  -- garde suit la checklist 019 (est_appel_service_role, jamais un
  -- auth.uid() null "par accident").
  if not public.est_appel_service_role()
     and not exists (
       select 1 from public.tournaments t
       where t.id = v_pool.tournament_id and t.organisateur_id = auth.uid()
     )
     and not exists (
       select 1 from public.tournament_participants tp
       where tp.tournament_id = v_pool.tournament_id and tp.user_id = auth.uid()
     )
  then
    raise exception 'Non autorisé';
  end if;

  -- Idempotence / écriture unique : une poule déjà classée ne l'est jamais
  -- une seconde fois (le classement final est un résultat officiel figé).
  select count(*) into v_deja_classee
    from public.tournament_participants
    where pool_id = p_pool_id and classement_poule is not null;
  if v_deja_classee > 0 then
    return false;
  end if;

  -- Terminée = au moins un match, aucun match non terminal, au moins un match
  -- réellement validé (une poule intégralement annulée n'a pas de vainqueur).
  select count(*),
         count(*) filter (where statut not in ('valide', 'valide_auto', 'annule')),
         count(*) filter (where statut in ('valide', 'valide_auto'))
    into v_nb_matchs, v_nb_non_terminaux, v_nb_valides
    from public.matches
    where pool_id = p_pool_id;
  if v_nb_matchs = 0 or v_nb_non_terminaux > 0 or v_nb_valides = 0 then
    return false;
  end if;

  -- Classement de base : victoires desc, puis différence de sets, puis
  -- différence de jeux, puis user_id (départage déterministe). Les sets/jeux
  -- sont extraits de score_propose (toujours stocké dans l'ordre
  -- joueur1/joueur2, cf. src/lib/score.ts) ; un token illisible (score
  -- antérieur au 2026-07-29, abandon au format allégé...) est simplement
  -- ignoré plutôt que de faire échouer la clôture.
  with matchs as (
    select m.joueur1_id, m.joueur2_id, m.vainqueur_id, m.score_propose
    from public.matches m
    where m.pool_id = p_pool_id and m.statut in ('valide', 'valide_auto')
  ),
  sets as (
    select m.joueur1_id, m.joueur2_id,
           (regexp_match(t.token, '^(\d+)-(\d+)'))[1]::int as jeux1,
           (regexp_match(t.token, '^(\d+)-(\d+)'))[2]::int as jeux2
    from matchs m,
         regexp_split_to_table(coalesce(m.score_propose, ''), '\s+') as t(token)
    where t.token ~ '^\d+-\d+'
  ),
  par_joueur as (
    select tp.user_id,
      coalesce((select count(*) from matchs m where m.vainqueur_id = tp.user_id), 0) as victoires,
      coalesce((select sum(case when s.joueur1_id = tp.user_id
                                then (s.jeux1 > s.jeux2)::int - (s.jeux2 > s.jeux1)::int
                                else (s.jeux2 > s.jeux1)::int - (s.jeux1 > s.jeux2)::int end)
                from sets s where s.joueur1_id = tp.user_id or s.joueur2_id = tp.user_id), 0) as diff_sets,
      coalesce((select sum(case when s.joueur1_id = tp.user_id
                                then s.jeux1 - s.jeux2
                                else s.jeux2 - s.jeux1 end)
                from sets s where s.joueur1_id = tp.user_id or s.joueur2_id = tp.user_id), 0) as diff_jeux
    from public.tournament_participants tp
    where tp.pool_id = p_pool_id and tp.statut <> 'retire'
  )
  select array_agg(user_id order by victoires desc, diff_sets desc, diff_jeux desc, user_id),
         array_agg(victoires order by victoires desc, diff_sets desc, diff_jeux desc, user_id)
    into v_joueurs, v_victoires
    from par_joueur;

  v_nb_joueurs := coalesce(array_length(v_joueurs, 1), 0);
  if v_nb_joueurs = 0 then
    return false;
  end if;

  -- Confrontation directe : quand exactement DEUX joueurs ont le même nombre
  -- de victoires, le vainqueur de leur match direct passe devant, quelle que
  -- soit la différence de sets/jeux (règle usuelle des poules). À trois
  -- joueurs ou plus à égalité, la différence de sets/jeux ci-dessus fait foi.
  for v_i in 1 .. v_nb_joueurs - 1 loop
    if v_victoires[v_i] = v_victoires[v_i + 1]
       and (v_i = 1 or v_victoires[v_i - 1] <> v_victoires[v_i])
       and (v_i + 1 = v_nb_joueurs or v_victoires[v_i + 2] <> v_victoires[v_i + 1]) then
      select m.vainqueur_id into v_vainqueur_direct
        from public.matches m
        where m.pool_id = p_pool_id and m.statut in ('valide', 'valide_auto')
          and ((m.joueur1_id = v_joueurs[v_i] and m.joueur2_id = v_joueurs[v_i + 1])
            or (m.joueur1_id = v_joueurs[v_i + 1] and m.joueur2_id = v_joueurs[v_i]))
        limit 1;
      if v_vainqueur_direct = v_joueurs[v_i + 1] then
        v_tmp_joueur := v_joueurs[v_i];
        v_joueurs[v_i] := v_joueurs[v_i + 1];
        v_joueurs[v_i + 1] := v_tmp_joueur;
      end if;
    end if;
  end loop;

  -- Autorise le trigger protege_seeding_participant (drapeau
  -- transaction-local, même mécanisme que app.autoriser_seeding).
  perform set_config('app.autoriser_classement_poule', 'on', true);

  for v_i in 1 .. v_nb_joueurs loop
    update public.tournament_participants
      set classement_poule = v_i
      where pool_id = p_pool_id and user_id = v_joueurs[v_i];
  end loop;

  return true;
end;
$$;

-- Checklist 019 : jamais exécutable par anon/public.
revoke execute on function public.cloturer_poule_si_terminee(uuid) from anon, public;
grant execute on function public.cloturer_poule_si_terminee(uuid) to authenticated, service_role;

-- 4. Nouvelles catégories de trophées. La contrainte inline d'origine porte
--    le nom auto-généré trophies_categorie_check.
alter table public.trophies drop constraint if exists trophies_categorie_check;
alter table public.trophies add constraint trophies_categorie_check
  check (categorie in ('defi', 'victoire', 'creation_tournoi', 'participation_tournoi', 'distance',
                       'victoire_poule', 'podium_poule'));

insert into public.trophies (categorie, seuil, libelle) values
  ('victoire_poule', 1, 'Première victoire de poule'),
  ('victoire_poule', 5, '5 victoires de poule'),
  ('victoire_poule', 10, '10 victoires de poule'),
  ('victoire_poule', 20, '20 victoires de poule'),
  ('victoire_poule', 50, '50 victoires de poule'),
  ('victoire_poule', 100, '100 victoires de poule'),
  ('podium_poule', 1, 'Premier podium de poule'),
  ('podium_poule', 5, '5 podiums de poule'),
  ('podium_poule', 10, '10 podiums de poule'),
  ('podium_poule', 20, '20 podiums de poule'),
  ('podium_poule', 50, '50 podiums de poule'),
  ('podium_poule', 100, '100 podiums de poule')
on conflict (categorie, seuil) do nothing;

-- Recalcul/attribution — copie identique à supabase/schema.sql (règle de
-- synchronisation des deux fichiers, cf. migration 002) : ajoute les deux
-- compteurs de poule, lus depuis classement_poule.
create or replace function public.check_and_award_trophies(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nb_defis integer;
  v_nb_victoires integer;
  v_nb_tournois_crees integer;
  v_nb_participations integer;
  v_distance_max numeric;
  v_nb_victoires_poule integer;
  v_nb_podiums_poule integer;
begin
  select count(*) into v_nb_defis
    from public.matches m
    where m.challenge_id is not null
      and m.statut in ('valide', 'valide_auto')
      and (m.joueur1_id = p_user_id or m.joueur2_id = p_user_id);

  select count(*) into v_nb_victoires
    from public.matches m
    where m.vainqueur_id = p_user_id
      and m.statut in ('valide', 'valide_auto');

  select count(*) into v_nb_tournois_crees
    from public.tournaments t
    where t.organisateur_id = p_user_id;

  select count(*) into v_nb_participations
    from public.tournament_participants tp
    where tp.user_id = p_user_id;

  select max(c.distance_km) into v_distance_max
    from public.challenges c
    join public.matches m on m.challenge_id = c.id
    where m.statut in ('valide', 'valide_auto')
      and (c.challenger_id = p_user_id or c.opponent_id = p_user_id);

  select count(*) into v_nb_victoires_poule
    from public.tournament_participants tp
    where tp.user_id = p_user_id and tp.classement_poule = 1;

  select count(*) into v_nb_podiums_poule
    from public.tournament_participants tp
    where tp.user_id = p_user_id and tp.classement_poule between 1 and 3;

  insert into public.user_trophies (user_id, trophy_id)
    select p_user_id, tr.id
    from public.trophies tr
    where (tr.categorie = 'defi' and tr.seuil <= coalesce(v_nb_defis, 0))
       or (tr.categorie = 'victoire' and tr.seuil <= coalesce(v_nb_victoires, 0))
       or (tr.categorie = 'creation_tournoi' and tr.seuil <= coalesce(v_nb_tournois_crees, 0))
       or (tr.categorie = 'participation_tournoi' and tr.seuil <= coalesce(v_nb_participations, 0))
       or (tr.categorie = 'distance' and tr.seuil <= coalesce(v_distance_max, 0))
       or (tr.categorie = 'victoire_poule' and tr.seuil <= coalesce(v_nb_victoires_poule, 0))
       or (tr.categorie = 'podium_poule' and tr.seuil <= coalesce(v_nb_podiums_poule, 0))
  on conflict (user_id, trophy_id) do nothing;
end;
$$;

-- 5. Backfill : clôture les poules déjà terminées avant cette migration (une
--    poule en cours renvoie simplement false), puis recalcule les trophées
--    des joueurs désormais classés. Le drapeau service-role transaction-local
--    permet de passer le garde d'autorisation depuis le SQL Editor (exécuté
--    en rôle postgres : ni JWT service_role, ni auth.uid()). Aucun email
--    n'est envoyé ici — les notifications de clôture sont applicatives
--    (src/lib/pools.ts) et ne concernent que les clôtures en temps réel.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.cloturer_poule_si_terminee(id) from public.tournament_pools;
select public.check_and_award_trophies(u.user_id)
  from (select distinct user_id from public.tournament_participants where classement_poule is not null) u;

commit;
