-- Openranking — Migration 040 : phase finale des tournois en poules.
--
-- À la création, l'organisateur d'un tournoi en poules peut choisir une
-- phase finale à élimination directe. Le choix est définitif : un UPDATE
-- authentifié ne peut plus changer la colonne (le service-role reste
-- autorisé, comme les autres protections de colonnes). Une fois toutes
-- les poules soldées, le serveur appelle generer_phase_finale. La
-- fonction recalcule les qualifiés — 1er seul si la poule classée compte
-- 3 joueurs ou moins, 2 premiers sinon — et refuse un tableau qui n'est
-- pas exactement cet ensemble, ou qui réunit deux joueurs de la même
-- poule au premier tour alors qu'il y a plus de deux qualifiés.
--
-- Réservée à service_role : le tableau est construit dans l'application
-- (tiragePhaseFinale) puis persisté ici. Le joueur qui valide le dernier
-- score de poule ne peut pas fournir son propre tableau.

begin;

alter table public.tournaments
  add column if not exists phase_finale boolean not null default false;

comment on column public.tournaments.phase_finale is
  'Tournoi en poules : après le classement des poules, les qualifiés jouent un tableau à élimination directe. Fixé à la création.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournaments_phase_finale_poule'
      and conrelid = 'public.tournaments'::regclass
  ) then
    alter table public.tournaments
      add constraint tournaments_phase_finale_poule
      check (phase_finale = false or format = 'poule');
  end if;
end $$;

create or replace function public.protege_phase_finale_tournoi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.phase_finale is distinct from old.phase_finale then
    raise exception 'La phase finale est fixée à la création du tournoi';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protege_phase_finale_tournoi on public.tournaments;
create trigger trg_protege_phase_finale_tournoi
  before update on public.tournaments
  for each row execute function public.protege_phase_finale_tournoi();

create or replace function public.generer_phase_finale(
  p_tournament_id uuid,
  p_bracket jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
  v_attendus uuid[];
  v_fournis uuid[];
  v_nb_entrees integer;
  v_entry jsonb;
  v_match jsonb;
  v_maj integer;
begin
  if not public.est_appel_service_role() then
    raise exception 'Non autorisé';
  end if;

  select * into v_tournament
    from public.tournaments
    where id = p_tournament_id
    for update;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if not v_tournament.phase_finale or v_tournament.format <> 'poule' then
    raise exception 'Ce tournoi n''a pas de phase finale';
  end if;
  if p_bracket is null or jsonb_typeof(p_bracket) <> 'object' then
    raise exception 'Tableau manquant';
  end if;

  if exists (
    select 1 from public.matches
    where tournament_id = p_tournament_id and round is not null
  ) then
    raise exception 'La phase finale a déjà été générée';
  end if;

  if not exists (
    select 1 from public.tournament_pools where tournament_id = p_tournament_id
  ) then
    raise exception 'Toutes les poules ne sont pas terminées';
  end if;

  if exists (
    select 1
    from public.tournament_pools tp
    where tp.tournament_id = p_tournament_id
      and (
        not exists (select 1 from public.matches m where m.pool_id = tp.id)
        or exists (
          select 1 from public.matches m
          where m.pool_id = tp.id
            and m.statut not in ('valide', 'valide_auto', 'annule')
        )
        or (
          exists (
            select 1 from public.matches m
            where m.pool_id = tp.id and m.statut in ('valide', 'valide_auto')
          )
          and not exists (
            select 1 from public.tournament_participants p
            where p.pool_id = tp.id and p.classement_poule is not null
          )
        )
      )
  ) then
    raise exception 'Toutes les poules ne sont pas terminées';
  end if;

  select coalesce(array_agg(q.user_id order by q.user_id), '{}')
    into v_attendus
  from (
    select tp.user_id
    from public.tournament_participants tp
    join (
      select pool_id, count(*) as effectif
      from public.tournament_participants
      where tournament_id = p_tournament_id
        and pool_id is not null
        and classement_poule is not null
      group by pool_id
    ) effectifs on effectifs.pool_id = tp.pool_id
    where tp.tournament_id = p_tournament_id
      and tp.classement_poule is not null
      and tp.classement_poule <= case when effectifs.effectif <= 3 then 1 else 2 end
  ) q;

  if coalesce(array_length(v_attendus, 1), 0) < 2 then
    raise exception 'Pas assez de qualifiés pour une phase finale';
  end if;

  select coalesce(array_agg(s.uid order by s.uid), '{}')
    into v_fournis
  from (
    select distinct (e->>'userId')::uuid as uid
    from jsonb_array_elements(coalesce(p_bracket->'entries', '[]'::jsonb)) e
  ) s;

  select count(*)::integer
    into v_nb_entrees
  from jsonb_array_elements(coalesce(p_bracket->'entries', '[]'::jsonb));

  if v_fournis is distinct from v_attendus or v_nb_entrees <> coalesce(array_length(v_attendus, 1), 0) then
    raise exception 'Le tableau ne correspond pas aux qualifiés';
  end if;

  if exists (
    select 1
    from (
      select (e->>'bracketPosition')::integer as pos
      from jsonb_array_elements(p_bracket->'entries') e
    ) positions
    group by pos
    having count(*) > 1 or pos is null
  ) then
    raise exception 'Le tableau ne correspond pas aux qualifiés';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_bracket->'matches', '[]'::jsonb)) m
    cross join lateral (
      values ((m->>'joueur1UserId')::uuid), ((m->>'joueur2UserId')::uuid)
    ) as j(uid)
    where j.uid is null
      or not (j.uid = any(v_attendus))
      or (m->>'joueur1UserId') = (m->>'joueur2UserId')
      or coalesce((m->>'round')::integer, 0) < 1
  ) then
    raise exception 'Le tableau ne correspond pas aux qualifiés';
  end if;

  if coalesce(array_length(v_attendus, 1), 0) > 2 and exists (
    select 1
    from jsonb_array_elements(coalesce(p_bracket->'matches', '[]'::jsonb)) m
    join public.tournament_participants a
      on a.tournament_id = p_tournament_id
     and a.user_id = (m->>'joueur1UserId')::uuid
    join public.tournament_participants b
      on b.tournament_id = p_tournament_id
     and b.user_id = (m->>'joueur2UserId')::uuid
    where coalesce((m->>'round')::integer, 0) = 1
      and a.pool_id is not null
      and a.pool_id = b.pool_id
  ) then
    raise exception 'Deux joueurs de la même poule ne peuvent pas se rencontrer au premier tour';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(coalesce(p_bracket->'matches', '[]'::jsonb))
  ) then
    raise exception 'Le tableau ne contient aucun match';
  end if;

  perform set_config('app.autoriser_seeding', 'on', true);

  for v_entry in select * from jsonb_array_elements(p_bracket->'entries')
  loop
    update public.tournament_participants
      set bracket_position = (v_entry->>'bracketPosition')::integer,
          tete_de_serie = coalesce((v_entry->>'teteDeSerie')::boolean, false)
      where tournament_id = p_tournament_id
        and user_id = (v_entry->>'userId')::uuid;
    get diagnostics v_maj = row_count;
    if v_maj <> 1 then
      raise exception 'Qualifié introuvable dans le tournoi';
    end if;
  end loop;

  for v_match in select * from jsonb_array_elements(p_bracket->'matches')
  loop
    insert into public.matches (tournament_id, round, bracket_position, joueur1_id, joueur2_id, statut)
      values (
        p_tournament_id,
        (v_match->>'round')::integer,
        (v_match->>'bracketPosition')::integer,
        (v_match->>'joueur1UserId')::uuid,
        (v_match->>'joueur2UserId')::uuid,
        'en_attente'
      );
  end loop;
end;
$$;

revoke execute on function public.generer_phase_finale(uuid, jsonb) from anon, authenticated, public;
grant execute on function public.generer_phase_finale(uuid, jsonb) to service_role;

revoke execute on function public.protege_phase_finale_tournoi() from anon, authenticated, public;

commit;
