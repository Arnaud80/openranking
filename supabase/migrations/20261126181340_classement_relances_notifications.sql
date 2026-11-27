-- Classement après premier match et recherche indépendante.
begin;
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
      and sp.nb_matchs_joues > 0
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

create or replace function public.adversaires_a_proximite(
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
revoke all on function public.adversaires_a_proximite(integer, text, uuid, text) from public, anon;
grant execute on function public.adversaires_a_proximite(integer, text, uuid, text) to authenticated, service_role;

create or replace function public.get_classement_tennis(
  p_limit integer,
  p_offset integer default 0,
  p_commune text default null,
  p_club_id uuid default null,
  p_user_id uuid default null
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
    and (p_user_id is null or u.id = p_user_id)
    and (p_club_id is null or u.club_id = p_club_id)
    and (
      p_commune is null
      or btrim(p_commune) = ''
      or (
        char_length(btrim(p_commune)) <= 120
        and public.texte_sans_accent(btrim(u.commune)) = public.texte_sans_accent(btrim(p_commune))
      )
    )
    and sp.nb_matchs_joues > 0
  order by sp.elo_rating desc, sp.user_id asc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.get_adversaires_tennis(
  p_limit integer,
  p_offset integer default 0,
  p_commune text default null,
  p_club_id uuid default null,
  p_user_id uuid default null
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
    and (p_user_id is null or u.id = p_user_id)
    and (p_club_id is null or u.club_id = p_club_id)
    and (
      p_commune is null
      or btrim(p_commune) = ''
      or (
        char_length(btrim(p_commune)) <= 120
        and public.texte_sans_accent(btrim(u.commune)) = public.texte_sans_accent(btrim(p_commune))
      )
    )

  order by sp.elo_rating desc, sp.user_id asc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.get_adversaires_tennis(integer, integer, text, uuid, uuid) from public, anon;
grant execute on function public.get_adversaires_tennis(integer, integer, text, uuid, uuid) to authenticated, service_role;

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
  if p_kind is null or p_kind not in ('commune', 'club', 'joueur') then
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
      and public.texte_sans_accent(btrim(u.commune)) like '%' || v_prefix || '%'
      and sp.nb_matchs_joues > 0
    group by public.texte_sans_accent(btrim(u.commune))
    order by min(btrim(u.commune))
    limit 24;
    return;
  end if;

  if p_kind = 'joueur' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    ),
    candidats as (
      select
        u.id,
        (btrim(u.prenom) || ' ' || btrim(u.nom)) as libelle,
        case
          when u.ancre_geo = 'club' and nullif(btrim(u.club), '') is not null then btrim(u.club)
          else nullif(btrim(u.commune), '')
        end as detail,
        public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) as direct,
        public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) as inverse
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and nullif(btrim(u.prenom), '') is not null
        and nullif(btrim(u.nom), '') is not null
        and (
          public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) like '%' || v_prefix || '%'
          or public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) like '%' || v_prefix || '%'
        )
        and sp.nb_matchs_joues > 0
    )
    select c.id, c.libelle, c.detail
    from candidats c
    order by
      least(
        case
          when c.direct like v_prefix || '%' then 0
          when c.direct like '% ' || v_prefix || '%' or c.direct like '%-' || v_prefix || '%' then 1
          else 2
        end,
        case
          when c.inverse like v_prefix || '%' then 0
          when c.inverse like '% ' || v_prefix || '%' or c.inverse like '%-' || v_prefix || '%' then 1
          else 2
        end
      ),
      c.libelle,
      c.id
    limit 24;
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
  where (
      public.texte_sans_accent(c.nom) like '%' || v_prefix || '%'
      or public.texte_sans_accent(btrim(c.commune)) like '%' || v_prefix || '%'
    )
    and exists (
      select 1
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where u.club_id = c.id
        and sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and sp.nb_matchs_joues > 0
    )
  order by c.nom, c.commune
  limit 24;
end;
$$;

create or replace function public.suggerer_filtre_adversaires(p_kind text, p_prefix text)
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
  if p_kind is null or p_kind not in ('commune', 'club', 'joueur') then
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
      and public.texte_sans_accent(btrim(u.commune)) like '%' || v_prefix || '%'

    group by public.texte_sans_accent(btrim(u.commune))
    order by min(btrim(u.commune))
    limit 24;
    return;
  end if;

  if p_kind = 'joueur' then
    return query
    with delai as (
      select make_interval(months => coalesce(
        (select (valeur #>> '{}')::integer from public.admin_settings where cle = 'delai_sans_match_mois'),
        3
      )) as duree
    ),
    candidats as (
      select
        u.id,
        (btrim(u.prenom) || ' ' || btrim(u.nom)) as libelle,
        case
          when u.ancre_geo = 'club' and nullif(btrim(u.club), '') is not null then btrim(u.club)
          else nullif(btrim(u.commune), '')
        end as detail,
        public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) as direct,
        public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) as inverse
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)
        and nullif(btrim(u.prenom), '') is not null
        and nullif(btrim(u.nom), '') is not null
        and (
          public.texte_sans_accent(btrim(u.prenom) || ' ' || btrim(u.nom)) like '%' || v_prefix || '%'
          or public.texte_sans_accent(btrim(u.nom) || ' ' || btrim(u.prenom)) like '%' || v_prefix || '%'
        )

    )
    select c.id, c.libelle, c.detail
    from candidats c
    order by
      least(
        case
          when c.direct like v_prefix || '%' then 0
          when c.direct like '% ' || v_prefix || '%' or c.direct like '%-' || v_prefix || '%' then 1
          else 2
        end,
        case
          when c.inverse like v_prefix || '%' then 0
          when c.inverse like '% ' || v_prefix || '%' or c.inverse like '%-' || v_prefix || '%' then 1
          else 2
        end
      ),
      c.libelle,
      c.id
    limit 24;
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
  where (
      public.texte_sans_accent(c.nom) like '%' || v_prefix || '%'
      or public.texte_sans_accent(btrim(c.commune)) like '%' || v_prefix || '%'
    )
    and exists (
      select 1
      from public.sport_profiles sp
      join public.users u on u.id = sp.user_id
      cross join delai d
      where u.club_id = c.id
        and sp.sport = 'tennis'
        and u.is_deleted = false
        and public.email_confirme(u.id)

    )
  order by c.nom, c.commune
  limit 24;
end;
$$;
revoke all on function public.suggerer_filtre_adversaires(text, text) from public, anon;
grant execute on function public.suggerer_filtre_adversaires(text, text) to authenticated, service_role;

create or replace function public.rang_classement_tennis(p_user_id uuid)
returns integer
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
  ),
  classe as (
    select sp.user_id, sp.elo_rating
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)
      and sp.nb_matchs_joues > 0
  )
  select (
    select count(*)::integer + 1
    from classe autres
    where autres.user_id <> moi.user_id
      and (
        autres.elo_rating > moi.elo_rating
        or (autres.elo_rating = moi.elo_rating and autres.user_id < moi.user_id)
      )
  )
  from classe moi
  where moi.user_id = p_user_id;
$$;
-- Préférences privées sur la ligne du compte : RLS existante propriétaire uniquement.
alter table public.users add column notifications_email boolean not null default true;
alter table public.users add column notifications_push boolean not null default true;

-- Une date de lancement immuable ; elle ne sera pas réécrite au redéploiement.
create table public.player_reminder_state (
  user_id uuid primary key references public.users(id) on delete cascade,
  base_at timestamptz not null default now(),
  paused_at timestamptz,
  paused_duration interval not null default interval '0',
  stopped_at timestamptz,
  step integer not null default 0 check (step between 0 and 6),
  monthly_at timestamptz
);
alter table public.player_reminder_state enable row level security;
revoke all on public.player_reminder_state from public, anon, authenticated;
grant all on public.player_reminder_state to service_role;
insert into public.player_reminder_state(user_id) select id from public.users on conflict do nothing;

-- Journal par événement et par canal : reprise sans renvoyer le canal réussi.
create table public.player_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  event_key text not null,
  reference_at timestamptz not null,
  kind text not null check (kind in ('first', 'final', 'monthly')),
  email_done boolean not null default false,
  push_done boolean not null default false,
  lease_until timestamptz,
  lease_token uuid,
  created_at timestamptz not null default now(),
  unique(user_id, event_key)
);
alter table public.player_reminder_deliveries enable row level security;
revoke all on public.player_reminder_deliveries from public, anon, authenticated;
grant all on public.player_reminder_deliveries to service_role;
create index player_reminder_deliveries_user_idx on public.player_reminder_deliveries(user_id, created_at);

create or replace function public.sync_player_reminders(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pending boolean;
  v_state public.player_reminder_state%rowtype;
  v_challenge timestamptz;
begin
  if p_user_id is null then return; end if;
  insert into public.player_reminder_state(user_id) values (p_user_id) on conflict do nothing;
  select * into v_state from public.player_reminder_state where user_id = p_user_id for update;
  select max(created_at) into v_challenge from public.challenges
    where challenger_id = p_user_id or opponent_id = p_user_id;
  if v_state.stopped_at is null and v_challenge > v_state.base_at then
    update public.player_reminder_state set base_at = v_challenge, step = 0,
      paused_duration = interval '0', paused_at = case when paused_at is not null then greatest(paused_at, v_challenge) end
      where user_id = p_user_id;
    select * into v_state from public.player_reminder_state where user_id = p_user_id;
  end if;
  select exists(select 1 from public.matches where (joueur1_id = p_user_id or joueur2_id = p_user_id)
    and score_propose is not null and statut in ('en_attente', 'contre_proposition', 'litige'))
    or exists(select 1 from public.match_proposals where auteur_id = p_user_id and statut = 'en_attente') into v_pending;
  if v_pending and v_state.paused_at is null then
    update public.player_reminder_state set paused_at = now() where user_id = p_user_id;
  elsif not v_pending and v_state.paused_at is not null then
    update public.player_reminder_state set paused_duration = paused_duration + (now() - paused_at), paused_at = null
      where user_id = p_user_id;
  end if;
  if exists(select 1 from public.matches where (joueur1_id = p_user_id or joueur2_id = p_user_id)
    and statut in ('valide', 'valide_auto')) then
    update public.player_reminder_state set stopped_at = coalesce(stopped_at, now()) where user_id = p_user_id;
  end if;
end;
$$;
revoke all on function public.sync_player_reminders(uuid) from public, anon, authenticated;
grant execute on function public.sync_player_reminders(uuid) to service_role;

create or replace function public.trg_sync_player_reminders()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'users' then
    perform public.sync_player_reminders(new.id);
  elsif tg_table_name = 'challenges' then
    perform public.sync_player_reminders(least(new.challenger_id, new.opponent_id));
    perform public.sync_player_reminders(greatest(new.challenger_id, new.opponent_id));
  elsif tg_table_name = 'match_proposals' then
    perform public.sync_player_reminders(new.auteur_id);
  else
    -- Stable lock order, including the two players of a match.
    perform public.sync_player_reminders(least(new.joueur1_id, new.joueur2_id));
    perform public.sync_player_reminders(greatest(new.joueur1_id, new.joueur2_id));
  end if;
  return new;
end;
$$;
revoke all on function public.trg_sync_player_reminders() from public, anon, authenticated;
create trigger reminder_user after insert on public.users for each row execute function public.trg_sync_player_reminders();
create trigger reminder_challenge after insert or update on public.challenges for each row execute function public.trg_sync_player_reminders();
create trigger reminder_match after insert or update on public.matches for each row execute function public.trg_sync_player_reminders();
create trigger reminder_proposal after insert or update on public.match_proposals for each row execute function public.trg_sync_player_reminders();
-- Les scores déjà en attente au lancement sont mis en pause dès le lancement.
do $$ declare r record; begin
  for r in select user_id from public.player_reminder_state loop perform public.sync_player_reminders(r.user_id); end loop;
end $$;

-- Lecture paginée privée pour le batch. L'inscription = création du compte,
-- mais seuls les comptes confirmés reçoivent des relances.
create or replace function public.lister_etats_relances(p_offset integer default 0, p_limit integer default 500)
returns table(user_id uuid, base_at timestamptz, paused_at timestamptz, paused_ms double precision,
  stopped_at timestamptz, step integer, monthly_at timestamptz, nb_matchs integer, last_played timestamptz)
language sql security definer set search_path = public stable as $$
  select s.user_id, s.base_at, s.paused_at, extract(epoch from s.paused_duration)::double precision * 1000,
    s.stopped_at, s.step, s.monthly_at, sp.nb_matchs_joues,
    (select max(coalesce(m.date_jouee::timestamptz, m.updated_at)) from public.matches m
      where (m.joueur1_id = s.user_id or m.joueur2_id = s.user_id) and m.statut in ('valide','valide_auto'))
  from public.player_reminder_state s join public.users u on u.id = s.user_id
  join public.sport_profiles sp on sp.user_id = s.user_id and sp.sport = 'tennis'
  where not u.is_deleted and public.email_confirme(u.id)
  order by s.user_id limit least(greatest(p_limit,1),500) offset greatest(p_offset,0);
$$;
revoke all on function public.lister_etats_relances(integer, integer) from public, anon, authenticated;
grant execute on function public.lister_etats_relances(integer, integer) to service_role;

-- Réservation transactionnelle avant envoi, relecture des conditions et verrou
-- par joueur. Aucun droit client ; le jeton protège la fin d'une tentative.
create or replace function public.reserver_relance(p_user_id uuid, p_key text, p_kind text)
returns setof public.player_reminder_deliveries
language plpgsql security definer set search_path = public as $$
declare v public.player_reminder_state%rowtype; d public.player_reminder_deliveries%rowtype;
begin
  select * into v from public.player_reminder_state where user_id = p_user_id for update;
  if not found or v.paused_at is not null then return; end if;
  if not exists(select 1 from public.users u where u.id=p_user_id and not u.is_deleted and public.email_confirme(u.id)) then return; end if;
  if p_kind not in ('first','final','monthly') then raise exception 'Type invalide'; end if;
  if p_kind in ('first','final') and (v.stopped_at is not null or exists(select 1 from public.sport_profiles where user_id=p_user_id and sport='tennis' and nb_matchs_joues>0)) then return; end if;
  if p_kind='first' and split_part(p_key, ':', 2) <> (floor(extract(epoch from v.base_at)*1000)::bigint)::text then return; end if;
  if p_kind='final' and now() < v.base_at + interval '3 months' + v.paused_duration then return; end if;
  if p_kind='monthly' and (
    v.monthly_at > now() - interval '1 month'
    or exists(select 1 from public.matches where (joueur1_id=p_user_id or joueur2_id=p_user_id)
      and statut in ('valide','valide_auto') and date_jouee > current_date-30)
  ) then return; end if;
  if p_kind='monthly' and not exists(select 1 from public.sport_profiles where user_id=p_user_id and sport='tennis' and nb_matchs_joues>0) then return; end if;
  insert into public.player_reminder_deliveries(user_id,event_key,kind,reference_at) values(p_user_id,p_key,p_kind,v.base_at) on conflict do nothing;
  select * into d from public.player_reminder_deliveries where user_id=p_user_id and event_key=p_key for update;
  if (d.email_done and d.push_done) or d.lease_until > now() then return; end if;
  update public.player_reminder_deliveries set lease_until=now()+interval '10 minutes', lease_token=gen_random_uuid()
    where id=d.id returning * into d;
  return next d;
end;
$$;
revoke all on function public.reserver_relance(uuid,text,text) from public, anon, authenticated;
grant execute on function public.reserver_relance(uuid,text,text) to service_role;

create or replace function public.terminer_relance(p_id uuid,p_token uuid,p_email boolean,p_push boolean,p_step integer)
returns void language plpgsql security definer set search_path = public as $$
declare d public.player_reminder_deliveries%rowtype;
begin
  update public.player_reminder_deliveries set email_done=email_done or p_email,push_done=push_done or p_push,
    lease_until=null where id=p_id and lease_token=p_token returning * into d;
  if not found then raise exception 'Réservation expirée'; end if;
  if d.email_done and d.push_done then
    if d.kind='monthly' then
      update public.player_reminder_state set monthly_at=now() where user_id=d.user_id;
    elsif d.kind='final' then
      update public.player_reminder_state set stopped_at=coalesce(stopped_at,now()) where user_id=d.user_id and base_at=d.reference_at;
    else
      update public.player_reminder_state set step=greatest(step,p_step) where user_id=d.user_id
        and split_part(d.event_key, ':', 2) = (floor(extract(epoch from base_at)*1000)::bigint)::text;
    end if;
  end if;
end;
$$;
revoke all on function public.terminer_relance(uuid,uuid,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.terminer_relance(uuid,uuid,boolean,boolean,integer) to service_role;

create or replace function public.inscriptions_veille(p_now timestamptz default now())
returns table(jour date, inscriptions bigint)
language sql security definer set search_path = public stable as $$
  select (p_now at time zone 'Europe/Paris')::date - 1, count(*)
  from auth.users where created_at >= (((p_now at time zone 'Europe/Paris')::date - 1)::timestamp at time zone 'Europe/Paris')
    and created_at < (((p_now at time zone 'Europe/Paris')::date)::timestamp at time zone 'Europe/Paris');
$$;
revoke all on function public.inscriptions_veille(timestamptz) from public,anon,authenticated;
grant execute on function public.inscriptions_veille(timestamptz) to service_role;


create or replace function public.rang_adversaires_tennis(p_user_id uuid)
returns integer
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
  ),
  classe as (
    select sp.user_id, sp.elo_rating
    from public.sport_profiles sp
    join public.users u on u.id = sp.user_id
    cross join delai d
    where sp.sport = 'tennis'
      and u.is_deleted = false
      and public.email_confirme(u.id)

  )
  select (
    select count(*)::integer + 1
    from classe autres
    where autres.user_id <> moi.user_id
      and (
        autres.elo_rating > moi.elo_rating
        or (autres.elo_rating = moi.elo_rating and autres.user_id < moi.user_id)
      )
  )
  from classe moi
  where moi.user_id = p_user_id;
$$;
revoke all on function public.rang_adversaires_tennis(uuid) from public,anon;
grant execute on function public.rang_adversaires_tennis(uuid) to authenticated,service_role;
commit;
