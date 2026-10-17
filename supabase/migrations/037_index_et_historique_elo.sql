-- Lectures chaudes qui parcouraient des tables entières : classement (tri
-- ELO), historique (derniers points seulement), matchs d'un joueur, tournois
-- d'un participant. La fonction derniers_points_elo borne le volume renvoyé
-- au classement (2 points) et à la courbe d'accueil (12). security invoker :
-- elo_history est déjà lisible publiquement.

begin;

create index if not exists sport_profiles_tennis_classement_idx
  on public.sport_profiles (elo_rating desc, user_id)
  where sport = 'tennis';

create index if not exists elo_history_profile_recorded_idx
  on public.elo_history (sport_profile_id, recorded_at desc, id desc);

create index if not exists matches_joueur1_id_idx on public.matches (joueur1_id);
create index if not exists matches_joueur2_id_idx on public.matches (joueur2_id);
create index if not exists matches_tournament_id_idx on public.matches (tournament_id) where tournament_id is not null;
create index if not exists matches_challenge_id_idx on public.matches (challenge_id) where challenge_id is not null;
create index if not exists matches_vainqueur_id_idx on public.matches (vainqueur_id) where vainqueur_id is not null;

create index if not exists tournament_pools_tournament_id_idx on public.tournament_pools (tournament_id);
create index if not exists tournament_participants_user_id_idx on public.tournament_participants (user_id);
create index if not exists tournament_invites_tournament_id_idx on public.tournament_invites (tournament_id);
create index if not exists tournaments_organisateur_id_idx on public.tournaments (organisateur_id);
create index if not exists invitations_auteur_kind_pending_idx
  on public.invitations (created_by_id, kind)
  where statut = 'en_attente';

create or replace function public.derniers_points_elo(p_profile_ids uuid[], p_limite integer default 2)
returns table (
  sport_profile_id uuid,
  elo_rating numeric,
  elo_avant numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  select h.sport_profile_id, h.elo_rating, h.elo_avant
  from (
    select
      eh.sport_profile_id,
      eh.elo_rating,
      eh.elo_avant,
      row_number() over (
        partition by eh.sport_profile_id
        order by eh.recorded_at desc, eh.id desc
      ) as n
    from public.elo_history eh
    where cardinality(p_profile_ids) <= 500
      and eh.sport_profile_id = any (p_profile_ids)
  ) h
  where h.n <= least(greatest(coalesce(p_limite, 2), 1), 24)
  order by h.sport_profile_id, h.n desc;
$$;

revoke all on function public.derniers_points_elo(uuid[], integer) from public;
grant execute on function public.derniers_points_elo(uuid[], integer) to anon, authenticated, service_role;

commit;
