-- Une seule recherche ville ou club. « cr » trouve la ville Croix et le
-- club TC Croix : le préfixe peut être au début d'un mot, pas seulement du nom.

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
