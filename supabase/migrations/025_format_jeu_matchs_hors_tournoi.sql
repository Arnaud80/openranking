-- Openranking — Migration incrémentale : format de jeu choisissable aussi
-- pour les matchs hors tournoi (défi, match déclaré).
--
-- La migration 024 n'exposait le choix du format de jeu (2 sets gagnants
-- classiques / avec super tie-break au 3e set) qu'à la création d'un
-- tournoi (`tournaments.format_jeu`). Un match né d'un défi ou déclaré
-- directement (`declarerMatchNonPlanifie`) n'a pas d'étape de création
-- équivalente à celle d'un tournoi — le premier joueur à saisir un score
-- ("Mes matchs à jouer") est donc le bon point pour choisir le format,
-- mémorisé sur `matches.format_jeu` pour rester cohérent avec la
-- contre-proposition et la validation automatique du même match.
--
-- Nullable, contrairement à `tournaments.format_jeu` : `null` signifie
-- "pas encore choisi" (avant toute saisie) ou "hors sujet" (match de
-- tournoi, dont le format vient toujours de `tournaments.format_jeu` —
-- cf. `formatJeuDuMatch` dans src/lib/matches.ts) plutôt qu'un troisième
-- format distinct du défaut. Pas de backfill : tout match déjà scoré avant
-- cette migration reste `null`, résolu au format par défaut (classique)
-- comme avant, ce qui reproduit exactement le comportement historique.
-- Non compétitif/sensible (pas l'ELO, le statut ou le vainqueur) : pas de
-- trigger de protection, la policy UPDATE existante sur `matches` (les deux
-- joueurs du match) suffit.

begin;

alter table public.matches
  add column if not exists format_jeu text
    check (format_jeu is null or format_jeu in ('deux_sets_gagnants', 'deux_sets_gagnants_super_tie_break'));

comment on column public.matches.format_jeu is
  'Format de jeu choisi à la première saisie de score pour un match hors tournoi (null = pas encore choisi, ou match de tournoi dont le format vient de tournaments.format_jeu) — figé ensuite pour ce match.';

commit;
