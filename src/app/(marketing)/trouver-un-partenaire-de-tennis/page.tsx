import Link from "next/link";
import { canonique } from "@/lib/seo";
import { CtaInscription } from "../cta";

export const metadata = {
  ...canonique("/trouver-un-partenaire-de-tennis"),
  title: "Trouver un partenaire de tennis",
  description:
    "Trouver un adversaire de son niveau au tennis : comment fonctionnent les défis Openranking, pourquoi un classement unique facilite la recherche, et comment se mettre d'accord sur un match.",
};

export default function TrouverPartenairePage() {
  return (
    <div className="help-page">
      <h1>Trouver un partenaire de tennis à son niveau</h1>
      <p className="page-intro">
        Le problème n&apos;est presque jamais de trouver quelqu&apos;un qui veut jouer. C&apos;est
        de trouver quelqu&apos;un dont le niveau rend le match intéressant pour les deux. Un set
        gagné 6-0 n&apos;amuse personne, ni celui qui gagne, ni celui qui perd.
      </p>

      <section>
        <h2>Pourquoi c&apos;est difficile</h2>
        <p>
          Un classement fédéral donne une indication, mais il est recalculé une fois par mois et ne
          concerne que les licenciés jouant en compétition officielle. Beaucoup de joueurs réguliers
          n&apos;en ont pas, ou en ont un qui ne reflète plus leur niveau réel. Résultat : on en est
          réduit à essayer, et à découvrir l&apos;écart au bout de trois jeux.
        </p>
        <p>
          Le second obstacle est la taille du vivier. Si vous ne pouvez chercher que parmi les
          joueurs de votre club, de votre catégorie et de votre créneau horaire, il ne reste pas
          grand monde à votre niveau exact.
        </p>
      </section>

      <section>
        <h2>Un classement continu, lisible d&apos;un coup d&apos;œil</h2>
        <p>
          Openranking attribue à chaque joueur un score ELO, mis à jour après chaque match validé.
          Deux joueurs séparés de quelques dizaines de points sont, par construction, très proches :
          l&apos;écart de score <em>est</em> une estimation de l&apos;écart de niveau.
        </p>
        <p>
          Le <Link href="/classement">classement public</Link> est consultable librement, sans
          compte. Le nombre de matchs joués et le K-factor y figurent aussi, ce qui permet de
          distinguer un classement bien établi d&apos;un classement encore en train de se caler.{" "}
          <Link href="/classement-elo-tennis">Comment le score est calculé</Link>.
        </p>
      </section>

      <section>
        <h2>Des joueurs à une distance raisonnable</h2>
        <p>
          Le niveau ne suffit pas si le trajet est trop long. Depuis « Mon profil », chaque joueur
          peut indiquer son club de rattachement, ou simplement le code postal de son domicile
          s&apos;il n&apos;a pas de club. Le{" "}
          <Link href="/classement">classement</Link> affiche alors, pour un joueur connecté qui a
          lui-même indiqué un lieu, une distance approximative à vol d&apos;oiseau, et propose des
          rayons de 10, 25, 50 et 100 km.
        </p>
        <p>
          Le nom du club et la commune sont publics. Le code postal du domicile et les coordonnées
          ne le sont pas : la distance ne donne pas une adresse. Ce lieu reste facultatif. Un joueur
          sans ancrage peut toujours défier et apparaître dans le classement ELO.
        </p>
      </section>

      <section>
        <h2>Un vivier unique, sans catégories séparées</h2>
        <p>
          Tous les joueurs figurent dans <strong>le même classement</strong>. Ce choix a une
          conséquence très concrète : un vivier unique est mécaniquement plus grand que plusieurs
          viviers séparés, donc il est bien plus facile d&apos;y trouver quelqu&apos;un exactement à
          son niveau.
        </p>
        <p>
          Chacun garde la main sur ses préférences : il est possible d&apos;indiquer dans son profil
          ne vouloir disputer que des rencontres non mixtes. Les défis et inscriptions incompatibles
          sont alors bloqués automatiquement, dans les deux sens.{" "}
          <Link href="/aide#classement-mixte">En savoir plus</Link>.
        </p>
      </section>

      <section>
        <h2>Comment se déroule un défi</h2>
        <ol>
          <li>
            <strong>Vous choisissez un adversaire</strong> dans le classement et lui envoyez un
            défi. Il reçoit une notification par email.
          </li>
          <li>
            <strong>Il accepte ou refuse</strong> sous 72 heures. Sans réponse, le défi expire de
            lui-même — personne ne reste bloqué dans l&apos;attente.
          </li>
          <li>
            <strong>Vous convenez du lieu et de l&apos;horaire</strong> directement entre vous. Les
            coordonnées de contact que chacun a choisi de renseigner (email, téléphone, WhatsApp,
            Facebook) sont visibles sur sa fiche, pour les joueurs connectés uniquement.
          </li>
          <li>
            <strong>Après le match, l&apos;un saisit le score</strong> et l&apos;autre le valide.
            Les deux classements sont mis à jour immédiatement. En cas de désaccord, on peut
            contre-proposer un score ou déclarer un litige — un match en litige ne compte pas.
          </li>
        </ol>
        <p>
          Vous pouvez avoir jusqu&apos;à trois défis en attente de réponse et trois matchs en cours
          en parallèle. Ces deux plafonds sont indépendants, et existent pour éviter qu&apos;un
          joueur bloque une partie du vivier sans jouer. Une fois le défi accepté, tant qu&apos;aucun
          score n&apos;a été saisi, chacun des deux joueurs peut l&apos;annuler : le match est retiré
          pour les deux.
        </p>
      </section>

      <section>
        <h2>Et si vous préférez le format compétition</h2>
        <p>
          Les défis directs ne sont pas la seule option : Openranking permet aussi
          d&apos;organiser et de rejoindre des{" "}
          <Link href="/tournois-tennis-amateur">tournois entre amateurs</Link>, en poules ou en
          élimination directe. Les matchs de tournoi alimentent exactement le même classement.
        </p>
      </section>

      <CtaInscription texte="Créez votre compte, consultez le classement et envoyez votre premier défi. C'est gratuit, sans publicité, et sans obligation de licence." />
    </div>
  );
}
