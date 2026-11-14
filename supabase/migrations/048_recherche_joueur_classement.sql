-- Recherche d'un joueur du classement par son prénom, son nom, ou les deux
-- à la suite (dans un sens comme dans l'autre). Le champ est distinct de
-- « Ville ou club » et s'en sert du même geste : une suggestion choisie
-- filtre, une saisie non choisie ne filtre pas.
-- Choisir un joueur retire la distance, la ville et le club. La ligne
-- garde son numéro national (rang_classement_tennis), relu par l'application.

drop function if exists public.get_classement_tennis(integer, integer, text, uuid);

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

revoke all on function public.get_classement_tennis(integer, integer, text, uuid, uuid) from public;
grant execute on function public.get_classement_tennis(integer, integer, text, uuid, uuid) to anon, authenticated, service_role;

-- Suggestions pour les champs du classement. commune et club alimentent
-- le champ « Ville ou club ». joueur alimente le champ « Joueur » :
-- prénom, nom, ou les deux à la suite, dans un sens comme dans l'autre.
-- Le texte peut être au milieu du nom (« cr » trouve « TC Croix »),
-- 24 lignes par type, même visibilité que le classement. Pas de code
-- postal, pas de coordonnées. L'affichage n'en garde que 8.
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
  limit 24;
end;
$$;

revoke all on function public.suggerer_filtre_classement(text, text) from public;
grant execute on function public.suggerer_filtre_classement(text, text) to anon, authenticated, service_role;
