-- La distance de l'accueil ne reclasse plus. Elle écarte les joueurs hors
-- rayon et conserve le rang national. « Lancer un défi » reste trié par
-- distance (p_ordre défaut).

drop function if exists public.joueurs_a_proximite(integer, text, uuid);

-- Joueurs du classement dans un rayon (10/25/50/100 km), joueur connecté
-- compris (distance 0). Même filtre d'inactivité que get_classement_tennis.
-- p_commune et p_club_id se cumulent au rayon. p_ordre 'classement' (accueil)
-- garde le rang national et l'ordre ELO : la distance ne fait qu'écarter.
-- 'distance' (défaut, « Lancer un défi ») reste du plus proche au plus loin.
-- Le visiteur sans coordonnées reçoit une erreur, pas la liste entière.
create or replace function public.joueurs_a_proximite(
  p_rayon_km integer,
  p_commune text default null,
  p_club_id uuid default null,
  p_ordre text default 'distance'
)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer,
  distance_km integer,
  club text,
  commune text,
  ancre_geo text,
  rang bigint
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_lat double precision;
  v_lon double precision;
  v_commune text;
  v_ordre text;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if p_rayon_km is null or p_rayon_km not in (10, 25, 50, 100) then
    raise exception 'Rayon invalide';
  end if;
  v_ordre := case when p_ordre = 'classement' then 'classement' else 'distance' end;
  v_commune := nullif(btrim(coalesce(p_commune, '')), '');
  if v_commune is not null and char_length(v_commune) > 120 then
    return;
  end if;
  select u.latitude, u.longitude into v_lat, v_lon
  from public.users u
  where u.id = auth.uid();
  if v_lat is null or v_lon is null then
    raise exception 'Renseignez votre lieu de jeu pour voir les joueurs autour de vous.';
  end if;

  return query
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  ),
  classes as (
    select
      sp.id as profile_id,
      sp.user_id,
      sp.elo_rating,
      sp.elo_k_factor::integer as elo_k_factor,
      sp.nb_matchs_joues,
      u.club,
      u.commune,
      u.ancre_geo,
      u.latitude,
      u.longitude,
      u.club_id,
      row_number() over (order by sp.elo_rating desc, sp.user_id asc) as rang
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and (
        sp.nb_matchs_joues > 0
        or u.created_at > now() - d.duree
        or exists (
          select 1 from public.challenges c
          where c.challenger_id = u.id
            and c.created_at > now() - d.duree
        )
        or exists (
          select 1 from public.challenges c
          where c.opponent_id = u.id
            and c.created_at > now() - d.duree
        )
      )
  ),
  proches as (
    select
      c.profile_id,
      c.user_id,
      c.elo_rating,
      c.elo_k_factor,
      c.nb_matchs_joues,
      public.distance_km(v_lat, v_lon, c.latitude, c.longitude) as distance_km,
      c.club,
      c.commune,
      c.ancre_geo,
      c.rang
    from classes c
    where c.latitude is not null
      and c.longitude is not null
      and (p_club_id is null or c.club_id = p_club_id)
      and (
        v_commune is null
        or public.texte_sans_accent(btrim(c.commune)) = public.texte_sans_accent(v_commune)
      )
  )
  select
    p.profile_id,
    p.user_id,
    p.elo_rating,
    p.elo_k_factor,
    p.nb_matchs_joues,
    p.distance_km,
    p.club,
    p.commune,
    p.ancre_geo,
    p.rang
  from proches p
  where p.distance_km <= p_rayon_km
  order by
    case when v_ordre = 'classement' then p.rang end asc,
    p.distance_km asc,
    p.elo_rating desc,
    p.user_id asc
  limit case when v_ordre = 'classement' then 200 else 100 end;
end;
$$;

revoke all on function public.joueurs_a_proximite(integer, text, uuid, text) from public, anon;
grant execute on function public.joueurs_a_proximite(integer, text, uuid, text) to authenticated, service_role;
