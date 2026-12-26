-- Issue #286 : la recherche de ville ignore les tirets.
-- « Vaux en amiénois » (espaces) ne trouvait pas « Vaux-en-Amiénois ».
-- Désormais tirets et espaces sont équivalents des deux côtés (saisie et nom
-- stocké) dans le matching des communes : rechercher_communes_lieu, et les
-- branches « commune » (ainsi que la commune des clubs) de
-- suggerer_filtre_classement / suggerer_filtre_adversaires. Matching
-- uniquement : clés d'identité, fusion et classement inchangés. Le repli TS
-- chercherVillesClub (src/lib/club-adresse.ts) applique la même normalisation.
-- La recherche de clubs (cle_recherche_club) normalisait déjà les séparateurs.

create or replace function public.rechercher_communes_lieu(p_texte text)
returns jsonb language sql stable set search_path = '' as $$
  with q as(select replace(public.texte_sans_accent(btrim(p_texte)),'-',' ') as texte),
  villes as(select c.code,c.nom,c.codes_postaux as "codesPostaux" from public.communes_geo c cross join q
    where char_length(q.texte) between 2 and 100 and starts_with(replace(public.texte_sans_accent(c.nom),'-',' '),q.texte)
    order by case when replace(public.texte_sans_accent(c.nom),'-',' ')=q.texte then 0 else 1 end,c.nom,c.code limit 6)
  select jsonb_build_object('prete',coalesce((select prete from public.communes_geo_etat where id=1),false),
    'villes',coalesce((select jsonb_agg(to_jsonb(villes)) from villes),'[]'::jsonb));
$$;
revoke all on function public.rechercher_communes_lieu(text) from public,anon,authenticated;
grant execute on function public.rechercher_communes_lieu(text) to service_role;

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
      and replace(public.texte_sans_accent(btrim(u.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'
      and sp.nb_matchs_joues > 0
    group by replace(public.texte_sans_accent(btrim(u.commune)),'-',' ')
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
      or replace(public.texte_sans_accent(btrim(c.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'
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

revoke all on function public.suggerer_filtre_classement(text, text) from public;
grant execute on function public.suggerer_filtre_classement(text, text) to anon, authenticated, service_role;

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
      and replace(public.texte_sans_accent(btrim(u.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'

    group by replace(public.texte_sans_accent(btrim(u.commune)),'-',' ')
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
      or replace(public.texte_sans_accent(btrim(c.commune)),'-',' ') like '%' || replace(v_prefix,'-',' ') || '%'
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
