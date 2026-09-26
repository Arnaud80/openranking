import Link from "next/link";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";
import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { canonique } from "@/lib/seo";
import { CtaInscription } from "../cta";

export const metadata = {
  ...canonique("/equivalence-classement-fft-elo"),
  title: "Équivalence classement FFT / ELO",
  description:
    "Tableau de correspondance entre le classement fédéral français de tennis (de 40 à la 1ʳᵉ série) et le classement ELO d'Openranking, avec l'ELO de départ associé à chaque échelon.",
};

export default async function EquivalencePage() {
  // Même source que /aide et le sélecteur de /profile : la table
  // federal_ranking_elo_mapping. Une modification du barème côté admin est
  // donc répercutée ici automatiquement, sans édition de cette page.
  const bareme = await getBaremeClassementFederal();

  return (
    <div className="help-page">
      <h1>Équivalence classement FFT / classement ELO</h1>
      <p className="page-intro">
        Le classement fédéral français range les joueurs par échelons annuels (40, 30/5, 15/4, 2/6…).
        Le classement ELO, lui, est un score continu qui évolue après chaque match. Voici comment
        les deux se correspondent sur Openranking, et pourquoi ils ne mesurent pas tout à fait la
        même chose.
      </p>

      <section>
        <h2>Deux logiques différentes</h2>
        <p>
          Le classement fédéral est <strong>calculé une fois par mois</strong> par la fédération, à
          partir des matchs joués en compétition officielle. C&apos;est un échelon : on est
          « 30/2 », puis « 30/1 », et on y reste jusqu&apos;au prochain calcul, quels que soient les
          matchs joués entre-temps hors compétition officielle.
        </p>
        <p>
          Le classement ELO est un <strong>score continu, recalculé après chaque match</strong>. Il
          ne dépend d&apos;aucun calendrier : un match joué ce week-end entre deux amis, saisi et
          validé par les deux joueurs, fait bouger les deux classements le jour même. Un joueur qui
          progresse vite le voit immédiatement, sans attendre la fin de saison.
        </p>
        <p>
          Les deux systèmes se complètent plutôt qu&apos;ils ne s&apos;opposent : sur Openranking,
          le classement fédéral sert de <strong>point de départ</strong>, et l&apos;ELO prend le
          relais dès le premier match.
        </p>
      </section>

      <section>
        <h2>Tableau de correspondance</h2>
        <p>
          Chaque échelon fédéral correspond à un ELO de départ. C&apos;est la valeur attribuée à
          votre compte à l&apos;inscription si vous déclarez votre classement — rien de plus : ce
          n&apos;est ni un plafond, ni un plancher.
        </p>
        <div className="help-table-scroll">
          <table className="help-table">
            <caption className="text-note" style={{ captionSide: "bottom", textAlign: "left", paddingTop: 8 }}>
              Source : le barème appliqué par Openranking à l&apos;inscription.
            </caption>
            <thead>
              <tr>
                <th scope="col">Classement fédéral</th>
                <th scope="col">ELO de départ</th>
              </tr>
            </thead>
            <tbody>
              {bareme.map((ligne) => (
                <tr key={ligne.classement_federal}>
                  <td>{ligne.classement_federal}</td>
                  <td>{ligne.elo_initial}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Si vous ne déclarez pas de classement fédéral — parce que vous n&apos;êtes pas licencié,
          ou que vous préférez ne pas le renseigner — vous démarrez à{" "}
          <strong>{ELO_INITIAL_PAR_DEFAUT}</strong>. Vos premiers matchs corrigeront rapidement
          l&apos;écart : tant que vous avez joué moins de vingt matchs, chaque résultat pèse deux
          fois plus lourd qu&apos;ensuite, précisément pour que le classement d&apos;un nouveau
          joueur converge vite vers son vrai niveau.
        </p>
      </section>

      <section>
        <h2>Pourquoi votre ELO peut s&apos;écarter de votre classement fédéral</h2>
        <p>
          C&apos;est normal, et c&apos;est même l&apos;intérêt. Une fois votre premier match validé,
          votre ELO ne dépend plus que de vos résultats réels : modifier votre classement fédéral
          déclaré depuis « Mon profil » ne le réinitialise pas. Trois situations courantes :
        </p>
        <ul>
          <li>
            <strong>Vous progressez plus vite que votre classement.</strong> Le classement fédéral
            ne bougera qu&apos;à la prochaine mise à jour annuelle ; votre ELO, lui, suit vos
            victoires en temps réel.
          </li>
          <li>
            <strong>Vous jouez peu en compétition officielle.</strong> Un joueur très régulier hors
            compétition a un classement fédéral qui reflète mal son niveau. Son ELO le reflète.
          </li>
          <li>
            <strong>Vous reprenez après une interruption.</strong> Votre échelon fédéral est celui
            d&apos;avant l&apos;arrêt ; quelques matchs suffisent à recaler votre ELO.
          </li>
        </ul>
      </section>

      <section>
        <h2>Faut-il être licencié pour utiliser Openranking ?</h2>
        <p>
          Non. La licence et le classement fédéral sont facultatifs. Le classement Openranking est
          ouvert à tout joueur de tennis amateur, licencié ou non, et tous figurent dans le même
          classement — sans catégories séparées.
        </p>
        <p>
          Pour le détail du calcul, de la valeur des points gagnés à la gestion des litiges,{" "}
          <Link href="/aide#classement-elo">consultez la page d&apos;aide</Link> ou{" "}
          <Link href="/classement-elo-tennis">la présentation du classement ELO au tennis</Link>.
          Le <Link href="/classement">classement public</Link> est consultable librement, sans
          compte.
        </p>
      </section>

      <CtaInscription texte="Déclarez votre classement fédéral à l'inscription pour démarrer avec un ELO cohérent, puis laissez vos résultats faire le reste. C'est gratuit et sans publicité." />
    </div>
  );
}
