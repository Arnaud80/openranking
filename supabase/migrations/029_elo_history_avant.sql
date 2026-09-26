-- Delta dès le premier match validé.
-- elo_history n'enregistrait que la cote d'après le match. On y ajoute la cote
-- d'avant (elo_avant), écrite par apply_elo_update à partir du profil encore
-- non modifié. Le rattrapage recopie le point précédent quand il existe, et
-- sinon inverse la formule ELO seulement si une seule paire de cotes de départ
-- reproduit les deux résultats stockés.

begin;

alter table public.elo_history
  add column if not exists elo_avant numeric;

comment on column public.elo_history.elo_avant is
  'ELO du joueur immédiatement avant le match de cette ligne. Alimente la colonne Δ dès le premier match validé. Null si la cote d''avant n''a pas pu être rétablie.';

-- Même arrondi que Math.round (moitié vers +∞), pas round() de Postgres
-- (moitié loin de zéro) : c'est l'arrondi de computeNewRatings.
create or replace function public._js_round(x double precision)
returns integer
language sql
immutable
as $$
  select (floor(x) + case when (x - floor(x)) < 0.5 then 0 else 1 end)::integer;
$$;

create or replace function public._elo_delta(
  rating_a double precision,
  rating_b double precision,
  score_a double precision,
  k integer
)
returns integer
language sql
immutable
as $$
  select public._js_round(
    k * (score_a - (1 / (1 + power(10::float8, (rating_b - rating_a) / 400))))
  );
$$;

-- Point précédent : source exacte, sans inversion.
update public.elo_history h
set elo_avant = src.precedent
from (
  select id,
    lag(elo_rating) over (partition by sport_profile_id order by recorded_at, id) as precedent
  from public.elo_history
) src
where h.id = src.id
  and src.precedent is not null
  and h.elo_avant is null;

-- Premier point d'un profil : inversion, uniquement si la solution est unique.
do $$
declare
  m record;
  ka integer;
  kb integer;
  score_a double precision;
  new_a integer;
  new_b integer;
  known_a integer;
  known_b integer;
  lo_a integer;
  hi_a integer;
  lo_b integer;
  hi_b integer;
  a integer;
  b integer;
  nsol integer;
  sol_a integer;
  sol_b integer;
  da integer;
  db integer;
begin
  for m in
    select
      h1.id as id1,
      h1.elo_rating as elo1,
      h1.elo_avant as avant1,
      h2.id as id2,
      h2.elo_rating as elo2,
      h2.elo_avant as avant2,
      mtn.vainqueur_id,
      mtn.joueur1_id,
      (
        select count(*)
        from public.elo_history p
        where p.sport_profile_id = h1.sport_profile_id
          and (p.recorded_at, p.id) < (h1.recorded_at, h1.id)
      ) as n1,
      (
        select count(*)
        from public.elo_history p
        where p.sport_profile_id = h2.sport_profile_id
          and (p.recorded_at, p.id) < (h2.recorded_at, h2.id)
      ) as n2
    from public.matches mtn
    join public.sport_profiles sp1
      on sp1.user_id = mtn.joueur1_id and sp1.sport = 'tennis'
    join public.sport_profiles sp2
      on sp2.user_id = mtn.joueur2_id and sp2.sport = 'tennis'
    join public.elo_history h1
      on h1.match_id = mtn.id and h1.sport_profile_id = sp1.id
    join public.elo_history h2
      on h2.match_id = mtn.id and h2.sport_profile_id = sp2.id
    where mtn.vainqueur_id is not null
      and (h1.elo_avant is null or h2.elo_avant is null)
      -- L'historique couvre chaque match des deux joueurs : le nombre de
      -- points antérieurs est alors le vrai nombre de matchs avant celui-ci,
      -- donc le bon K. Sinon l'inversion peut trouver une paire fausse.
      and sp1.nb_matchs_joues = (
        select count(*) from public.elo_history c where c.sport_profile_id = sp1.id
      )
      and sp2.nb_matchs_joues = (
        select count(*) from public.elo_history c where c.sport_profile_id = sp2.id
      )
  loop
    ka := case when m.n1 < 20 then 32 else 16 end;
    kb := case when m.n2 < 20 then 32 else 16 end;
    score_a := case when m.vainqueur_id = m.joueur1_id then 1 else 0 end;
    new_a := round(m.elo1)::integer;
    new_b := round(m.elo2)::integer;
    known_a := case when m.avant1 is null then null else round(m.avant1)::integer end;
    known_b := case when m.avant2 is null then null else round(m.avant2)::integer end;
    lo_a := coalesce(known_a, new_a - ka);
    hi_a := coalesce(known_a, new_a + ka);
    lo_b := coalesce(known_b, new_b - kb);
    hi_b := coalesce(known_b, new_b + kb);
    nsol := 0;
    sol_a := null;
    sol_b := null;

    <<recherche>>
    for a in lo_a..hi_a loop
      for b in lo_b..hi_b loop
        da := public._elo_delta(a, b, score_a, ka);
        db := public._elo_delta(b, a, 1 - score_a, kb);
        if a + da = new_a and b + db = new_b then
          nsol := nsol + 1;
          sol_a := a;
          sol_b := b;
          if nsol > 1 then
            exit recherche;
          end if;
        end if;
      end loop;
    end loop recherche;

    if nsol = 1 then
      if m.avant1 is null then
        update public.elo_history set elo_avant = sol_a where id = m.id1;
      end if;
      if m.avant2 is null then
        update public.elo_history set elo_avant = sol_b where id = m.id2;
      end if;
    end if;
  end loop;
end;
$$;

-- Un premier point inversé alors que des matchs n'ont pas d'historique
-- (données antérieures incomplètes) n'est pas une cote d'avant fiable.
update public.elo_history h
set elo_avant = null
from public.sport_profiles sp
where h.sport_profile_id = sp.id
  and h.elo_avant is not null
  and not exists (
    select 1
    from public.elo_history p
    where p.sport_profile_id = h.sport_profile_id
      and (p.recorded_at, p.id) < (h.recorded_at, h.id)
  )
  and (
    select count(*) from public.elo_history c where c.sport_profile_id = h.sport_profile_id
  ) <> sp.nb_matchs_joues;

revoke all on function public._elo_delta(double precision, double precision, double precision, integer) from public, anon, authenticated, service_role;
revoke all on function public._js_round(double precision) from public, anon, authenticated, service_role;
drop function public._elo_delta(double precision, double precision, double precision, integer);
drop function public._js_round(double precision);

create or replace function public.apply_elo_update(
  p_match_id uuid,
  p_sport_profile_id uuid,
  p_new_elo numeric,
  p_nb_matchs_joues integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_profile public.sport_profiles;
begin
  select * into v_match from public.matches where id = p_match_id;
  if v_match is null then
    raise exception 'Match introuvable';
  end if;

  if not public.est_appel_service_role()
     and auth.uid() is distinct from v_match.joueur1_id
     and auth.uid() is distinct from v_match.joueur2_id
     and not exists (
       select 1 from public.tournaments t
       where t.id = v_match.tournament_id and t.organisateur_id = auth.uid()
     )
  then
    raise exception 'Non autorisé';
  end if;

  if p_new_elo is null or p_new_elo < 100 or p_new_elo > 4000 then
    raise exception 'ELO hors bornes autorisées';
  end if;
  if p_nb_matchs_joues is null or p_nb_matchs_joues < 0 then
    raise exception 'Nombre de matchs invalide';
  end if;

  select * into v_profile from public.sport_profiles where id = p_sport_profile_id;
  if v_profile is null or (v_profile.user_id <> v_match.joueur1_id and v_profile.user_id <> v_match.joueur2_id) then
    raise exception 'Profil sportif hors de ce match';
  end if;

  perform set_config('app.autoriser_ecriture_elo', 'on', true);

  update public.sport_profiles
    set elo_rating = p_new_elo, nb_matchs_joues = p_nb_matchs_joues
    where id = p_sport_profile_id;

  insert into public.elo_history (sport_profile_id, elo_rating, elo_avant, match_id)
    values (p_sport_profile_id, p_new_elo, v_profile.elo_rating, p_match_id);
end;
$$;

commit;
