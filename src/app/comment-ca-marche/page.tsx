import { kFactorFor } from "@/lib/elo";

export const metadata = {
  title: "Comment fonctionne le classement — Openranking",
  description:
    "Formule ELO, K-factor et règles de validation des scores, expliqués en toute transparence.",
};

export default function CommentCaMarchePage() {
  return (
    <div>
      <h1>Comment fonctionne le classement</h1>
      <p>
        Le classement Openranking est calculé selon la méthode <strong>ELO</strong>, le même
        principe que celui utilisé aux échecs : chaque victoire ou défaite fait gagner ou perdre
        des points à un joueur, en fonction de l&apos;écart de niveau avec son adversaire.
      </p>

      <h2>ELO de départ</h2>
      <p>
        À l&apos;inscription, votre ELO initial est calculé à partir de votre{" "}
        <strong>classement fédéral déclaré</strong> (FFT), via une table de correspondance. Si
        aucun classement n&apos;est déclaré ou reconnu, l&apos;ELO de départ par défaut est de{" "}
        <strong>1200</strong> points.
      </p>

      <h2>Calcul après chaque match</h2>
      <p>
        Après un match, l&apos;écart de points gagné ou perdu dépend de la probabilité de victoire
        attendue compte tenu des ELO des deux joueurs, multipliée par un{" "}
        <strong>K-factor</strong> :
      </p>
      <ul>
        <li>
          <strong>K = {kFactorFor(0)}</strong> pour les joueurs ayant joué moins de 20 matchs
          (progression rapide vers leur vrai niveau)
        </li>
        <li>
          <strong>K = {kFactorFor(20)}</strong> au-delà de 20 matchs joués (classement plus stable)
        </li>
      </ul>
      <p>
        Concrètement : battre un adversaire mieux classé que vous rapporte plus de points que
        battre un adversaire moins bien classé, et inversement pour une défaite.
      </p>

      <h2>Validation du score d&apos;un défi</h2>
      <p>
        Après un défi, le score n&apos;est pris en compte dans le classement qu&apos;une fois
        validé :
      </p>
      <ol>
        <li>Un des deux joueurs saisit le score du match ; l&apos;adversaire est notifié.</li>
        <li>
          Si l&apos;adversaire ne réagit pas après 3 rappels, le score est{" "}
          <strong>validé automatiquement</strong>.
        </li>
        <li>
          Si l&apos;adversaire <strong>conteste</strong> le résultat, il doit soumettre sa propre
          proposition de score, que le premier joueur devra à son tour valider (même logique de
          rappels).
        </li>
        <li>
          Si un joueur met la rencontre <strong>en litige</strong>, elle est marquée{" "}
          <strong>annulée</strong> et n&apos;est pas prise en compte dans le calcul du classement.
        </li>
      </ol>

      <h2>Défis</h2>
      <p>
        Vous pouvez avoir jusqu&apos;à 3 défis envoyés en attente simultanément. Le premier accepté
        annule automatiquement les deux autres. Un défi non traité par son destinataire est refusé
        automatiquement après 72h.
      </p>

      <h2>Tournois</h2>
      <p>
        Les tournois se jouent actuellement en mode <strong>poule</strong> (round-robin) : chaque
        joueur affronte tous les autres participants. Chaque match de tournoi suit la même logique
        de validation de score que les défis directs, et impacte le classement ELO de la même
        façon.
      </p>
    </div>
  );
}
