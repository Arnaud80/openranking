-- Openranking — Migration incrémentale : suppression d'un tournoi par son
-- organisateur
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (dev/local d'abord, puis préprod, puis prod une fois validé).
--
-- Aucune policy DELETE n'existe sur public.tournaments (l'organisateur ne
-- peut aujourd'hui que le modifier, jamais le supprimer) — volontairement
-- pas ajoutée ici non plus : la suppression passe par une fonction security
-- definer (même motif que remove_tournament_participant/generate_tournament_matches
-- ci-dessus) car elle doit aussi annuler les matchs non terminaux du tournoi
-- avant de supprimer la ligne, en une seule opération atomique.
--
-- matches.tournament_id est en "on delete set null" (pas cascade, cf.
-- schema.sql) : l'historique de matchs déjà validés (et donc l'ELO déjà
-- appliqué) reste intact pour les joueurs concernés, seul le rattachement
-- au tournoi disparaît. tournament_participants/tournament_invites/
-- tournament_pools sont eux en "on delete cascade" et disparaissent avec le
-- tournoi. Les matchs non terminaux (en_attente/contre_proposition/litige)
-- sont explicitement annulés avant la suppression plutôt que laissés
-- orphelins sans contexte de tournoi et sans moyen pour les joueurs de les
-- clore (même logique que deleteAccount qui annule les matchs en cours de
-- l'utilisateur, cf. src/lib/account.ts).
create or replace function public.delete_tournament(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if v_tournament is null then
    raise exception 'Tournoi introuvable';
  end if;
  if auth.uid() <> v_tournament.organisateur_id then
    raise exception 'Non autorisé';
  end if;

  update public.matches
    set statut = 'annule'
    where tournament_id = p_tournament_id
      and statut not in ('valide', 'valide_auto', 'annule');

  delete from public.tournaments where id = p_tournament_id;
end;
$$;
