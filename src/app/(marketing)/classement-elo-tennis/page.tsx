import Link from "next/link";
import { expectedScore, kFactorFor, ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { DELAI_SANS_MATCH_MOIS_DEFAUT } from "@/lib/inactivite";
import { canonique } from "@/lib/seo";
import { CtaInscription } from "../cta";

export const metadata = {
  ...canonique("/classement-elo-tennis"),
  title: "Le classement ELO au tennis",
  description:
    "Comment fonctionne un classement ELO appliqué au tennis amateur : principe, formule, K-factor, exemple chiffré et différences avec un classement fédéral.",
};

export default function ClassementEloTennisPage() {
  // Exemple calculé avec le moteur réel plutôt qu'écrit en dur : impossible
  // qu'il diverge du calcul appliqué aux vrais matchs.
  const eloFort = 1500;
  const eloFaible = 1300;
  const k = kFactorFor(0);
  const probaFort = expectedScore(eloFort, eloFaible);
  const gainSurprise = Math.round(k * (1 - (1 - probaFort)));
  const gainAttendu = Math.round(k * (1 - probaFort));

  return (
    <div className="help-page">
      <h1>Le classement ELO au tennis</h1>
      <p className="page-intro">
        L&apos;ELO est un système de classement conçu pour les échecs, puis adopté par le football,
        le jeu de go, les échecs en ligne et de nombreux sports individuels. Son principe tient en
        une phrase : votre classement est une estimation de votre niveau, révisée après chaque match
        selon que le résultat était attendu ou non.
      </p>

      <section>
        <h2>Le principe</h2>
        <p>
          Chaque joueur a un score. Avant un match, on calcule la probabilité que chacun
          l&apos;emporte, uniquement à partir de l&apos;écart entre les deux scores. Après le match,
          le vainqueur gagne des points et le perdant en perd — <strong>autant que le résultat
          était improbable</strong>.
        </p>
        <p>
          Battre un joueur nettement mieux classé rapporte beaucoup ; battre un joueur nettement
          moins bien classé ne rapporte presque rien, mais perdre contre lui coûte cher. Le système
          s&apos;autorégule : on ne peut pas gonfler son classement en ne jouant que des adversaires
          faibles.
        </p>
      </section>

      <section>
        <h2>La formule</h2>
        <p>
          La probabilité de victoire du joueur A contre le joueur B s&apos;écrit :
        </p>
        <p>
          <code>E = 1 / (1 + 10^((ELO_B − ELO_A) / 400))</code>
        </p>
        <p>
          Le 400 est une constante d&apos;échelle : 400 points d&apos;écart correspondent à environ
          91 % de chances de victoire pour le mieux classé. Le nouveau classement est ensuite :
        </p>
        <p>
          <code>ELO_A′ = ELO_A + K × (résultat − E)</code>
        </p>
        <p>
          où <code>résultat</code> vaut 1 en cas de victoire et 0 en cas de défaite. Tout tient
          dans le facteur <code>K</code>, qui fixe l&apos;amplitude maximale d&apos;une correction.
        </p>
      </section>

      <section>
        <h2>Le K-factor</h2>
        <p>
          Sur Openranking, le K-factor vaut <strong>{kFactorFor(0)}</strong> tant qu&apos;un joueur
          a disputé moins de vingt matchs, puis <strong>{kFactorFor(20)}</strong> ensuite. La raison
          est simple : au début, on ne sait pas grand-chose du niveau réel d&apos;un joueur, donc
          chaque résultat doit corriger fort et vite. Une fois le classement établi sur une vingtaine
          de matchs, il doit devenir stable et ne plus osciller à chaque rencontre.
        </p>
        <p>
          Ce K-factor est affiché publiquement à côté de chaque joueur dans le{" "}
          <Link href="/classement">classement</Link> : il n&apos;y a rien de caché dans le calcul.
        </p>
      </section>

      <section>
        <h2>Un exemple chiffré</h2>
        <p>
          Prenons un joueur à {eloFort} et un joueur à {eloFaible}, tous deux sous les vingt matchs
          joués (K = {k}). Le premier a environ{" "}
          <strong>{Math.round(probaFort * 100)} %</strong> de chances de gagner.
        </p>
        <ul>
          <li>
            S&apos;il gagne, comme prévu, il ne prend que <strong>+{gainAttendu} points</strong>.
          </li>
          <li>
            Si c&apos;est le joueur à {eloFaible} qui l&apos;emporte, il gagne{" "}
            <strong>+{gainSurprise} points</strong> — et le favori perd la même chose.
          </li>
        </ul>
        <p>
          L&apos;échange est toujours symétrique : ce que l&apos;un gagne, l&apos;autre le perd. Le
          total des points en circulation ne change jamais.
        </p>
      </section>

      <section>
        <h2>ELO et classement fédéral</h2>
        <p>
          Un classement fédéral est recalculé une fois par mois à partir des seuls matchs de
          compétition officielle. Un classement ELO bouge après chaque match, y compris entre deux
          joueurs qui se sont simplement donné rendez-vous.
        </p>
        <p>
          Sur Openranking, les deux s&apos;articulent : le classement fédéral que vous déclarez à
          l&apos;inscription détermine votre ELO de départ ({ELO_INITIAL_PAR_DEFAUT} si vous n&apos;en
          déclarez pas), puis vos résultats prennent le relais. Sans match validé, ce classement de
          départ reste visible {DELAI_SANS_MATCH_MOIS_DEFAUT} mois après l&apos;inscription, ou
          jusqu&apos;à {DELAI_SANS_MATCH_MOIS_DEFAUT} mois après la dernière demande de défi envoyée
          ou reçue. Passé ce délai, la fiche quitte le classement public. Une nouvelle demande de
          défi la fait revenir, et un match validé l&apos;y maintient.{" "}
          <Link href="/equivalence-classement-fft-elo">
            Voir le tableau de correspondance complet
          </Link>
          .
        </p>
      </section>

      <section>
        <h2>Ce qui compte, et ce qui ne compte pas</h2>
        <ul>
          <li>
            Un score n&apos;entre dans le calcul qu&apos;une fois <strong>validé par les deux
            joueurs</strong>. Sans réaction de l&apos;adversaire, il est validé automatiquement au
            bout de 72 heures.
          </li>
          <li>
            Un match <strong>contesté</strong> est totalement exclu du calcul tant que le litige
            n&apos;est pas résolu : il n&apos;affecte l&apos;ELO d&apos;aucun des deux joueurs.
          </li>
          <li>
            Un <strong>abandon</strong> est enregistré comme une victoire pour l&apos;adversaire,
            quel que soit le score au moment de l&apos;arrêt.
          </li>
          <li>
            Les matchs de tournoi comptent exactement comme les défis : c&apos;est un seul et même
            classement.
          </li>
        </ul>
        <p>
          Le détail complet des règles est sur la{" "}
          <Link href="/aide#classement-elo">page d&apos;aide</Link>.
        </p>
      </section>

      <CtaInscription texte="Créez votre compte, déclarez votre classement fédéral si vous en avez un, et lancez votre premier défi. Votre classement ELO se met à jour dès le premier match validé." />
    </div>
  );
}
