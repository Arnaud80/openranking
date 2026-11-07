-- Le joueur connecté figure dans son rayon (distance 0). Ville et club
-- se cumulent avec la distance : commune de rattachement (club ou domicile)
-- et fiche club. Les suggestions ne renvoient que des noms déjà publics.

create or replace function public.texte_sans_accent(p_texte text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select lower(translate(
    p_texte,
    'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝŸàáâãäåæçèéêëìíîïðñòóôõöøùúûüýÿ',
    'AAAAAAACEEEEIIIIDNOOOOOOUUUUYYaaaaaaaceeeeiiiidnoooooouuuuyy'
  ));
$$;

revoke all on function public.texte_sans_accent(text) from public, anon, authenticated;
grant execute on function public.texte_sans_accent(text) to service_role;

drop function if exists public.joueurs_a_proximite(integer);

create or replace function public.joueurs_a_proximite(
  p_rayon_km integer,
  p_commune text default null,
  p_club_id uuid default null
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
  ancre_geo text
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
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if p_rayon_km is null or p_rayon_km not in (10, 25, 50, 100) then
    raise exception 'Rayon invalide';
  end if;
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
  proches as (
    select
      sp.id as profile_id,
      sp.user_id,
      sp.elo_rating,
      sp.elo_k_factor::integer as elo_k_factor,
      sp.nb_matchs_joues,
      public.distance_km(v_lat, v_lon, u.latitude, u.longitude) as distance_km,
      u.club,
      u.commune,
      u.ancre_geo
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and u.latitude is not null
      and u.longitude is not null
      and (p_club_id is null or u.club_id = p_club_id)
      and (
        v_commune is null
        or public.texte_sans_accent(btrim(u.commune)) = public.texte_sans_accent(v_commune)
      )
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
    p.ancre_geo
  from proches p
  where p.distance_km <= p_rayon_km
  order by p.distance_km asc, p.elo_rating desc
  limit 100;
end;
$$;

revoke all on function public.joueurs_a_proximite(integer, text, uuid) from public, anon;
grant execute on function public.joueurs_a_proximite(integer, text, uuid) to authenticated, service_role;

drop function if exists public.get_classement_tennis(integer, integer);

create or replace function public.get_classement_tennis(
  p_limit integer,
  p_offset integer default 0,
  p_commune text default null,
  p_club_id uuid default null
)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer,
  total bigint
)
language sql
security definer
set search_path = public
stable
as $$
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select
    sp.id,
    sp.user_id,
    sp.elo_rating,
    sp.elo_k_factor,
    sp.nb_matchs_joues,
    count(*) over () as total
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  cross join delai d
  where sp.sport = 'tennis'
    and u.is_deleted = false
    and public.email_confirme(u.id)
    and (p_club_id is null or u.club_id = p_club_id)
    and (
      p_commune is null
      or btrim(p_commune) = ''
      or (
        char_length(btrim(p_commune)) <= 120
        and public.texte_sans_accent(btrim(u.commune)) = public.texte_sans_accent(btrim(p_commune))
      )
    )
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
  order by sp.elo_rating desc, sp.user_id asc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.get_classement_tennis(integer, integer, text, uuid) from public;
grant execute on function public.get_classement_tennis(integer, integer, text, uuid) to anon, authenticated, service_role;

create or replace function public.suggerer_filtre_classement(p_kind text, p_prefix text)
returns table (
  id uuid,
  libelle text,
  detail text
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_prefix text;
begin
  if p_kind is null or p_kind not in ('commune', 'club') then
    return;
  end if;
  v_prefix := public.texte_sans_accent(
    regexp_replace(btrim(coalesce(p_prefix, '')), '[%_\\]', '', 'g')
  );
  if v_prefix is null or char_length(v_prefix) < 1 or char_length(v_prefix) > 60 then
    return;
  end if;

  if p_kind = 'commune' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    )
    select
      null::uuid,
      min(btrim(u.commune)),
      null::text
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and u.commune is not null
      and btrim(u.commune) <> ''
      and public.texte_sans_accent(btrim(u.commune)) like v_prefix || '%'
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
    group by public.texte_sans_accent(btrim(u.commune))
    order by min(btrim(u.commune))
    limit 8;
    return;
  end if;

  return query
  with delai as (
    select make_interval(months => coalesce(
      (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
      3
    )) as duree
  )
  select
    c.id,
    c.nom,
    c.commune
  from public.clubs c
  where public.texte_sans_accent(c.nom) like v_prefix || '%'
    and exists (
      select 1
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where u.club_id = c.id
        and sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and (
          sp.nb_matchs_joues > 0
          or u.created_at > now() - d.duree
          or exists (
            select 1 from public.challenges ch
            where ch.challenger_id = u.id
              and ch.created_at > now() - d.duree
          )
          or exists (
            select 1 from public.challenges ch
            where ch.opponent_id = u.id
              and ch.created_at > now() - d.duree
          )
        )
    )
  order by c.nom, c.commune
  limit 8;
end;
$$;

revoke all on function public.suggerer_filtre_classement(text, text) from public;
grant execute on function public.suggerer_filtre_classement(text, text) to anon, authenticated, service_role;
