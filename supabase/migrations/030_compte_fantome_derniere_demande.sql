-- Un compte sans match validé quitte le classement public quand les deux
-- dates suivantes ont plus de delai_sans_match_mois (défaut 3) :
-- l'inscription, et la dernière demande de défi où il est challenger ou
-- adversaire (quel que soit le statut du défi). Sans aucune demande, seule
-- l'inscription compte. Un nouveau défi le fait revenir ; un match validé
-- (nb_matchs_joues > 0) l'y maintient. L'email reste unique
-- (classement_sortie_notifiee_at n'est pas effacé).

begin;

update public.admin_settings
set description = 'Mois sans match validé et sans demande de défi (envoyée ou reçue) avant de sortir du classement public, et mois après la date de fin d''un tournoi sans match joué avant sa suppression.'
where cle = 'delai_sans_match_mois';

comment on column public.users.classement_sortie_notifiee_at is
  'Horodatage de l''email « vous n''apparaissez plus dans le classement ». Null tant que l''email n''est pas parti. Un nouveau défi ou un match validé ramène le joueur dans le classement sans effacer ce tampon : l''email n''est envoyé qu''une fois.';

-- Égalité sur l'acteur, puis borne sur la date : un seul index par côté.
create index if not exists challenges_challenger_created_idx
  on public.challenges (challenger_id, created_at);

create index if not exists challenges_opponent_created_idx
  on public.challenges (opponent_id, created_at);

-- CREATE OR REPLACE conserve les grants (anon pour le classement,
-- service_role seul pour la liste d'emails).
create or replace function public.get_classement_tennis(p_limit integer)
returns table (
  profile_id uuid,
  user_id uuid,
  elo_rating numeric,
  elo_k_factor integer,
  nb_matchs_joues integer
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
  select sp.id, sp.user_id, sp.elo_rating, sp.elo_k_factor, sp.nb_matchs_joues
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
  order by sp.elo_rating desc
  limit least(coalesce(p_limit, 50), 500);
$$;

create or replace function public.lister_joueurs_sortie_classement()
returns table (user_id uuid, email text)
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
  select u.id, u.email
  from public.users u
  join public.sport_profiles sp on sp.user_id = u.id and sp.sport = 'tennis'
  cross join delai d
  where u.is_deleted = false
    and u.classement_sortie_notifiee_at is null
    and sp.nb_matchs_joues = 0
    and u.created_at <= now() - d.duree
    and not exists (
      select 1 from public.challenges c
      where c.challenger_id = u.id
        and c.created_at > now() - d.duree
    )
    and not exists (
      select 1 from public.challenges c
      where c.opponent_id = u.id
        and c.created_at > now() - d.duree
    );
$$;

commit;
