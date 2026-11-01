-- 3e set en super tie-break : dans une poule, un set dont le gagnant a au
-- moins 10 points compte 1 set et 1 jeu, pas ses points. Même lecture que
-- ecartSetPoule (src/lib/score.ts). Les poules déjà clôturées ne sont pas
-- recalculées : classement_poule déjà posé, la fonction sort avant le calcul.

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
  -- score, déclenche la clôture de sa poule).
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

  -- Idempotence / écriture unique : le classement final est un résultat
  -- officiel figé, jamais recalculé une fois posé.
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
  -- ignoré plutôt que de faire échouer la clôture. Un super tie-break
  -- (gagnant >= 10) compte 1 set et 1 jeu, pas ses points — même règle que
  -- ecartSetPoule dans src/lib/score.ts.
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
      coalesce((select sum(case
                  when greatest(s.jeux1, s.jeux2) >= 10 then
                    case when s.joueur1_id = tp.user_id
                      then (s.jeux1 > s.jeux2)::int - (s.jeux2 > s.jeux1)::int
                      else (s.jeux2 > s.jeux1)::int - (s.jeux1 > s.jeux2)::int
                    end
                  when s.joueur1_id = tp.user_id then s.jeux1 - s.jeux2
                  else s.jeux2 - s.jeux1
                end)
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

comment on column public.matches.format_jeu is
  'Hors tournoi : format choisi à la première saisie de score. Tournoi : null = le match suit tournaments.format_jeu ; deux_sets_gagnants_super_tie_break = le 3e set a été joué en super tie-break sur un tournoi classique.';

revoke execute on function public.cloturer_poule_si_terminee(uuid) from anon, public;
grant execute on function public.cloturer_poule_si_terminee(uuid) to authenticated, service_role;
