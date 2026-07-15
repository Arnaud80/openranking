-- Openranking — Migration incrémentale : gamification / trophées
--
-- À exécuter dans le SQL Editor de CHAQUE projet Supabase déjà provisionné
-- (préprod, puis prod une fois validé) — contrairement à supabase/schema.sql
-- qui ne s'applique qu'à un projet neuf, ce script complète une base
-- existante sans recréer les tables. Ré-exécutable sans erreur.

begin;

-- 1. Colonne nécessaire pour savoir qui a gagné un match (utilisée par les
--    trophées de catégorie "victoire").
alter table public.matches add column if not exists vainqueur_id uuid references public.users(id);

-- 2. Catalogue de trophées (idempotent via l'index unique ci-dessous).
create unique index if not exists trophies_categorie_seuil_idx on public.trophies (categorie, seuil);

insert into public.trophies (categorie, seuil, libelle) values
  ('defi', 1, 'Premier défi'),
  ('defi', 5, '5 défis relevés'),
  ('defi', 10, '10 défis relevés'),
  ('defi', 20, '20 défis relevés'),
  ('defi', 50, '50 défis relevés'),
  ('defi', 100, '100 défis relevés'),
  ('victoire', 1, 'Première victoire'),
  ('victoire', 5, '5 victoires'),
  ('victoire', 10, '10 victoires'),
  ('victoire', 20, '20 victoires'),
  ('victoire', 50, '50 victoires'),
  ('victoire', 100, '100 victoires'),
  ('creation_tournoi', 1, 'Premier tournoi créé'),
  ('creation_tournoi', 5, '5 tournois créés'),
  ('creation_tournoi', 10, '10 tournois créés'),
  ('creation_tournoi', 20, '20 tournois créés'),
  ('creation_tournoi', 50, '50 tournois créés'),
  ('creation_tournoi', 100, '100 tournois créés'),
  ('participation_tournoi', 1, 'Première participation à un tournoi'),
  ('participation_tournoi', 5, '5 participations à un tournoi'),
  ('participation_tournoi', 10, '10 participations à un tournoi'),
  ('participation_tournoi', 20, '20 participations à un tournoi'),
  ('participation_tournoi', 50, '50 participations à un tournoi'),
  ('participation_tournoi', 100, '100 participations à un tournoi'),
  ('distance', 5, 'Défi longue distance — 5 km'),
  ('distance', 10, 'Défi longue distance — 10 km'),
  ('distance', 50, 'Défi longue distance — 50 km'),
  ('distance', 100, 'Défi longue distance — 100 km'),
  ('distance', 200, 'Défi longue distance — 200 km'),
  ('distance', 500, 'Défi longue distance — 500 km'),
  ('distance', 1000, 'Défi longue distance — 1000 km')
on conflict (categorie, seuil) do nothing;

-- 3. Fonction de calcul/attribution (cf. supabase/schema.sql pour le détail
--    et les commentaires — identique ici pour que les deux fichiers restent
--    en phase). Pas de vérification auth.uid() : elle ne fait que recalculer
--    des compteurs réels et n'attribue jamais un trophée non mérité, donc
--    appelable sans session (SQL Editor) pour le backfill ci-dessous.
create or replace function public.check_and_award_trophies(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nb_defis integer;
  v_nb_victoires integer;
  v_nb_tournois_crees integer;
  v_nb_participations integer;
  v_distance_max numeric;
begin
  select count(*) into v_nb_defis
    from public.matches m
    where m.challenge_id is not null
      and m.statut in ('valide', 'valide_auto')
      and (m.joueur1_id = p_user_id or m.joueur2_id = p_user_id);

  select count(*) into v_nb_victoires
    from public.matches m
    where m.vainqueur_id = p_user_id
      and m.statut in ('valide', 'valide_auto');

  select count(*) into v_nb_tournois_crees
    from public.tournaments t
    where t.organisateur_id = p_user_id;

  select count(*) into v_nb_participations
    from public.tournament_participants tp
    where tp.user_id = p_user_id;

  select max(c.distance_km) into v_distance_max
    from public.challenges c
    join public.matches m on m.challenge_id = c.id
    where m.statut in ('valide', 'valide_auto')
      and (c.challenger_id = p_user_id or c.opponent_id = p_user_id);

  insert into public.user_trophies (user_id, trophy_id)
    select p_user_id, tr.id
    from public.trophies tr
    where (tr.categorie = 'defi' and tr.seuil <= coalesce(v_nb_defis, 0))
       or (tr.categorie = 'victoire' and tr.seuil <= coalesce(v_nb_victoires, 0))
       or (tr.categorie = 'creation_tournoi' and tr.seuil <= coalesce(v_nb_tournois_crees, 0))
       or (tr.categorie = 'participation_tournoi' and tr.seuil <= coalesce(v_nb_participations, 0))
       or (tr.categorie = 'distance' and tr.seuil <= coalesce(v_distance_max, 0))
  on conflict (user_id, trophy_id) do nothing;
end;
$$;

commit;

-- Optionnel — backfill immédiat pour les comptes déjà en base (ex. les
-- joueurs fictifs de seed_preprod.sql) : calcule et attribue les trophées
-- déjà mérités d'après les matchs/tournois existants. Commente cette ligne
-- si tu préfères laisser les trophées se calculer au fil des actions
-- applicatives.
select public.check_and_award_trophies(id) from public.users;
