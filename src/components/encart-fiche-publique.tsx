"use client";

/**
 * Encart d'information affiché dans le formulaire de création de club
 * (issue #292, piste B) : explique qu'une fiche PUBLIQUE est créée dans
 * l'annuaire collaboratif, et quand. Composant partagé par le parcours
 * inscription/profil (ClubLieuChamps) et le parcours tournoi
 * (LieuTournoiChamps). Variante `.encart-info` documentée dans
 * docs/design-system.md et illustrée dans /system-design.
 *
 * `quand` commence par « à » : « à la validation de votre inscription »,
 * « à l'enregistrement », « à la création du tournoi »…
 */
export function EncartFichePublique({ quand }: { quand: string }) {
  return (
    <div className="encart-info">
      <p className="text-note encart-info-titre">
        <strong>Vous allez créer une fiche club publique.</strong>
      </p>
      <p className="text-note">
        Elle sera visible dans l’annuaire Openranking par tous les joueurs et
        pourra être enrichie par la communauté (adresse, contacts, horaires).
        Vous pourrez la compléter vous-même plus tard depuis sa fiche.
      </p>
      <p className="text-note">La fiche est créée {quand}.</p>
    </div>
  );
}
