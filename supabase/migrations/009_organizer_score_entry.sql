-- Openranking — Migration incrémentale : l'organisateur peut saisir le score
-- d'un match de son tournoi sans validation par les joueurs
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Jusqu'ici, seuls joueur1_id/joueur2_id pouvaient écrire sur matches
-- (RLS) et apply_elo_update() n'autorisait que l'un des deux joueurs
-- (vérification interne, security definer). L'organisateur d'un tournoi
-- n'est ni joueur1 ni joueur2 : il ne pouvait donc pas saisir/valider un
-- score à leur place. Étend les deux autorisations à l'organisateur du
-- tournoi auquel le match appartient (matches.tournament_id ->
-- tournaments.organisateur_id) — n'affecte pas les matchs de défi direct
-- (tournament_id null), pour lesquels seuls les deux joueurs restent
-- autorisés.

-- 1. RLS sur matches : ajoute l'organisateur du tournoi.
drop policy if exists "Les deux joueurs d'un match gèrent le score et le statut" on public.matches;
create policy "Les deux joueurs ou l'organisateur du tournoi gèrent le score et le statut"
  on public.matches for update
  using (
    auth.uid() = joueur1_id or auth.uid() = joueur2_id
    or exists (select 1 from public.tournaments t where t.id = matches.tournament_id and t.organisateur_id = auth.uid())
  )
  with check (
    auth.uid() = joueur1_id or auth.uid() = joueur2_id
    or exists (select 1 from public.tournaments t where t.id = matches.tournament_id and t.organisateur_id = auth.uid())
  );

-- 2. apply_elo_update() : même extension pour la vérification interne
-- (security definer, ne passe pas par RLS).
create or replace function public.apply_elo_update(
  p_match_id uuid,
  p_sport_profile_id uuid,
  p_new_elo numeric,
  p_nb_matchs_joues integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_profile public.sport_profiles;
begin
  select * into v_match from public.matches where id = p_match_id;
  if v_match is null then
    raise exception 'Match introuvable';
  end if;

  if auth.uid() <> v_match.joueur1_id
     and auth.uid() <> v_match.joueur2_id
     and not exists (
       select 1 from public.tournaments t
       where t.id = v_match.tournament_id and t.organisateur_id = auth.uid()
     )
  then
    raise exception 'Non autorisé';
  end if;

  select * into v_profile from public.sport_profiles where id = p_sport_profile_id;
  if v_profile is null or (v_profile.user_id <> v_match.joueur1_id and v_profile.user_id <> v_match.joueur2_id) then
    raise exception 'Profil sportif hors de ce match';
  end if;

  update public.sport_profiles
    set elo_rating = p_new_elo, nb_matchs_joues = p_nb_matchs_joues
    where id = p_sport_profile_id;

  insert into public.elo_history (sport_profile_id, elo_rating, match_id)
    values (p_sport_profile_id, p_new_elo, p_match_id);
end;
$$;
