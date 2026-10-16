-- Pagination du classement public. L'offset reste le bon outil ici : le
-- volume est celui d'une communauté amateur, et l'URL ?page= ainsi que le
-- rang affiché ont besoin d'une position. Le tri (elo desc, user_id) est
-- stable, sinon deux joueurs à égalité pourraient changer de page entre
-- deux lectures. p_limit reste plafonné à 500 (faille L1) : le sitemap
-- avance par paquets, l'UI demande 10 ou 25 lignes.
--
-- DROP obligatoire : CREATE OR REPLACE ne peut pas ajouter un argument ni
-- une colonne de retour. Les grants par défaut (anon inclus) reviennent à
-- la création ; on les réécrit pour que la lecture publique reste explicite.

begin;

drop function if exists public.get_classement_tennis(integer);

create function public.get_classement_tennis(p_limit integer, p_offset integer default 0)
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

grant execute on function public.get_classement_tennis(integer, integer) to anon, authenticated, service_role;

-- Rang national du joueur connecté, y compris au-delà de la page affichée.
-- Null s'il n'est pas dans le classement (compte supprimé ou sorti pour
-- inactivité). Même filtre et même départage que get_classement_tennis.
create function public.rang_classement_tennis(p_user_id uuid)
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

grant execute on function public.rang_classement_tennis(uuid) to anon, authenticated, service_role;

commit;
