-- Openranking — Migration incrémentale : les comptes supprimés
-- (public.users.is_deleted = true, cf. deleteAccount() dans
-- src/lib/account.ts) ne doivent plus apparaître dans le classement public
-- ni être comptés dans le total "Joueurs openranking" de la page d'accueil.
-- Ils continuent d'apparaître sous "Joueur supprimé" dans l'historique des
-- matchs des autres joueurs (nomAffiche(), inchangé) — seule leur présence
-- dans le classement/total change ici.
--
-- sport_profiles n'a pas de colonne is_deleted et n'est délibérément pas
-- nettoyée à la suppression (elle continue d'alimenter l'ELO/l'historique
-- des adversaires), donc ce filtrage ne peut se faire qu'en rejoignant
-- public.users — illisible publiquement (RLS self-only). Même contrainte
-- que get_public_profiles ci-dessus, résolue de la même façon : une RPC
-- security definer dédiée, plutôt qu'un over-fetch + filtrage côté client
-- qui casserait la pagination du top 50 dès qu'un compte du top est
-- supprimé.

begin;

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
  select sp.id, sp.user_id, sp.elo_rating, sp.elo_k_factor, sp.nb_matchs_joues
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  where sp.sport = 'tennis' and u.is_deleted = false
  order by sp.elo_rating desc
  limit p_limit;
$$;

create or replace function public.count_active_players(p_sport text)
returns bigint
language sql
security definer
set search_path = public
stable
as $$
  select count(*)
  from public.sport_profiles sp
  join public.users u on u.id = sp.user_id
  where sp.sport = p_sport and u.is_deleted = false;
$$;

commit;
