-- Lieu de jeu : club de rattachement (nom + code postal, ou fiche Data ES)
-- ou, à défaut, code postal du domicile. Les coordonnées sont un centroïde
-- (installation ou commune), jamais une adresse. latitude/longitude ne sont
-- pas écrivables par le joueur : le trigger les réserve au service-role, qui
-- les pose après géocodage serveur. Elles ne sortent d'aucune RPC publique.

alter table public.users
  add column ancre_geo text,
  add column code_postal text,
  add column commune text,
  add column latitude double precision,
  add column longitude double precision,
  add column geo_source text,
  add column installation_id text;

alter table public.users
  add constraint users_ancre_geo_check
    check (ancre_geo is null or ancre_geo in ('club', 'domicile')),
  add constraint users_geo_source_check
    check (geo_source is null or geo_source in ('data_es', 'code_postal')),
  add constraint users_ancre_geo_coherente check (
    (
      ancre_geo is null
      and code_postal is null
      and commune is null
      and latitude is null
      and longitude is null
      and geo_source is null
      and installation_id is null
    )
    or (
      ancre_geo = 'club'
      and club is not null
      and btrim(club) <> ''
      and code_postal ~ '^[0-9]{5}$'
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
      and (
        (geo_source = 'data_es' and installation_id is not null)
        or (geo_source = 'code_postal' and installation_id is null)
      )
    )
    or (
      ancre_geo = 'domicile'
      and club is null
      and code_postal ~ '^[0-9]{5}$'
      and commune is not null
      and btrim(commune) <> ''
      and latitude between -25 and 52
      and longitude between -65 and 56
      and not (latitude = 0 and longitude = 0)
      and geo_source = 'code_postal'
      and installation_id is null
    )
  );

-- Un club texte sans ancre (données d'avant cette migration) reste valide :
-- la contrainte n'exige le bloc géographique que lorsque ancre_geo est posée.

create or replace function public.protege_colonnes_sensibles_user()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.est_appel_service_role() then
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception 'id non modifiable';
  end if;
  if new.is_deleted is distinct from old.is_deleted
     or new.deleted_at is distinct from old.deleted_at then
    raise exception 'Le statut de suppression du compte est géré par le serveur';
  end if;
  if new.is_blocked is distinct from old.is_blocked
     or new.blocked_message is distinct from old.blocked_message then
    raise exception 'Le statut de blocage est réservé à la modération';
  end if;
  if new.classement_sortie_notifiee_at is distinct from old.classement_sortie_notifiee_at then
    raise exception 'La notification de sortie du classement est gérée par le serveur';
  end if;
  if new.latitude is distinct from old.latitude
     or new.longitude is distinct from old.longitude then
    raise exception 'Les coordonnées sont calculées par le serveur';
  end if;
  return new;
end;
$$;

-- Même formule que src/lib/geo.ts distanceKm (rayon 6371 km, arrondi au
-- plus proche). Pas une RPC métier : réservée aux fonctions ci-dessous.
create or replace function public.distance_km(
  p_lat1 double precision,
  p_lon1 double precision,
  p_lat2 double precision,
  p_lon2 double precision
)
returns integer
language sql
immutable
strict
set search_path = public
as $$
  select round((
    6371.0 * 2.0 * asin(least(1.0, sqrt(
      power(sin(radians(p_lat2 - p_lat1) / 2.0), 2)
      + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lon2 - p_lon1) / 2.0), 2)
    )))
  )::numeric)::integer;
$$;

revoke all on function public.distance_km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.distance_km(double precision, double precision, double precision, double precision) to service_role;

-- Commune et nature de l'ancre sont publiques (la commune remplace le code
-- postal du domicile). Coordonnées et code postal restent hors de cette RPC.
drop function if exists public.get_public_profiles(uuid[]);

create function public.get_public_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  pseudo text,
  prenom text,
  nom text,
  club text,
  classement_federal text,
  avatar_url text,
  sexe text,
  preference_mixite text,
  email text,
  telephone text,
  whatsapp text,
  facebook text,
  contact_prefere text,
  is_deleted boolean,
  commune text,
  ancre_geo text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    u.id, u.pseudo, u.prenom, u.nom, u.club, u.classement_federal,
    u.avatar_url, u.sexe, u.preference_mixite,
    case when auth.uid() is not null then u.email else null end,
    case when auth.uid() is not null then u.telephone else null end,
    case when auth.uid() is not null then u.whatsapp else null end,
    case when auth.uid() is not null then u.facebook else null end,
    case when auth.uid() is not null then u.contact_prefere else null end,
    u.is_deleted,
    u.commune,
    u.ancre_geo
  from public.users u
  where u.id = any(p_user_ids[1:200]);
$$;

revoke all on function public.get_public_profiles(uuid[]) from public;
grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated, service_role;

-- Distance du visiteur connecté vers des joueurs. Jamais de coordonnées.
-- auth.uid() null ou sans ancre : distance_km null. Plafond 200 identifiants.
create or replace function public.distances_joueurs(p_user_ids uuid[])
returns table (
  user_id uuid,
  distance_km integer,
  club text,
  commune text,
  ancre_geo text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    c.id,
    case
      when moi.latitude is null or c.latitude is null or c.id = auth.uid() then null
      else public.distance_km(moi.latitude, moi.longitude, c.latitude, c.longitude)
    end,
    c.club,
    c.commune,
    c.ancre_geo
  from public.users c
  left join public.users moi on moi.id = auth.uid()
  where auth.uid() is not null
    and c.is_deleted = false
    and c.id = any(p_user_ids[1:200]);
$$;

revoke all on function public.distances_joueurs(uuid[]) from public, anon;
grant execute on function public.distances_joueurs(uuid[]) to authenticated, service_role;

-- Joueurs visibles au classement, dans un rayon, du plus proche au plus loin.
-- Pas un filtre du top 50 ELO. Même délai sans match que get_classement_tennis.
create or replace function public.joueurs_a_proximite(p_rayon_km integer)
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
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if p_rayon_km is null or p_rayon_km not in (10, 25, 50, 100) then
    raise exception 'Rayon invalide';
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
      and u.id <> auth.uid()
      and u.latitude is not null
      and u.longitude is not null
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

revoke all on function public.joueurs_a_proximite(integer) from public, anon;
grant execute on function public.joueurs_a_proximite(integer) to authenticated, service_role;
