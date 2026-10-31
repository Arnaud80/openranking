import Link from "next/link";
import { formatPeriode } from "@/lib/format";
import { DELAI_SANS_MATCH_MOIS_DEFAUT } from "@/lib/inactivite";
import { canonique } from "@/lib/seo";
import { createPublicClient } from "@/lib/supabase/public";
import { CtaInscription } from "../cta";

export const metadata = {
  ...canonique("/tournois-tennis-amateur"),
  title: "Organiser un tournoi de tennis amateur",
  description:
    "Organiser ou rejoindre un tournoi de tennis amateur : formats poule et élimination directe, invitations, saisie des scores, classement ELO mis à jour automatiquement.",
};

export default async function TournoisAmateurPage() {
  // Client anonyme : cette page est identique pour tout le monde et ne liste
  // que les tournois ouverts, comme le voit un visiteur non connecté.
  const { data: tournois } = await createPublicClient()
    .from("tournaments")
    .select("id, nom, format, date_debut, date_fin")
    .eq("sport", "tennis")
    .eq("type", "ouvert")
    .order("created_at", { ascending: false })
    .limit(6);

  return (
    <div className="help-page">
      <h1>Organiser un tournoi de tennis amateur</h1>
      <p className="page-intro">
        Monter un tournoi entre joueurs demande surtout de la logistique : constituer les poules ou
        le tableau, prévenir tout le monde, récupérer les scores, tenir le tableau à jour. Openranking
        prend en charge cette partie-là, gratuitement, pour un tournoi de club comme pour une
        rencontre entre amis.
      </p>

      <section>
        <h2>Deux formats</h2>
        <p>
          <strong>Les poules.</strong> Les participants sont répartis en groupes de trois à cinq, et
          chacun rencontre tous les autres membres de sa poule. C&apos;est le format qui garantit à
          chaque inscrit plusieurs matchs, même en cas de défaite d&apos;entrée — le plus adapté
          quand l&apos;objectif est de faire jouer tout le monde. Par défaut, une phase finale suit les
          poules : les deux premiers de chaque poule (le premier seul si la poule compte trois
          joueurs ou moins) disputent ensuite un tableau à élimination directe. L&apos;organisateur
          peut préférer s&apos;arrêter au classement des poules, et changer d&apos;avis tant que les
          poules ne sont pas terminées.
        </p>
        <p>
          <strong>L&apos;élimination directe.</strong> Un tableau classique, où chaque défaite
          élimine. Le tableau est généré automatiquement à partir des inscrits, têtes de série et
          exemptions comprises, et se met à jour à mesure que les résultats tombent. Plus rapide,
          plus lisible, mais la moitié des joueurs ne dispute qu&apos;un match.
        </p>
      </section>

      <section>
        <h2>Inviter des joueurs</h2>
        <p>Trois façons de remplir un tournoi, combinables :</p>
        <ul>
          <li>
            <strong>Inviter un joueur déjà inscrit</strong> sur Openranking, en le cherchant par son
            nom. Il reçoit une notification par email.
          </li>
          <li>
            <strong>Inviter par email</strong> quelqu&apos;un qui n&apos;a pas encore de compte : il
            reçoit une invitation qui lui crée directement le sien.
          </li>
          <li>
            <strong>Partager un lien d&apos;inscription</strong>, à diffuser dans un groupe de
            messagerie ou par affichage au club. Le lien est régénérable à tout moment si vous
            voulez couper l&apos;accès.
          </li>
        </ul>
        <p>
          À la création, le tournoi est rattaché à un club ou à une ville. Ce lieu est indiqué
          publiquement. Les matchs n&apos;ont pas à s&apos;y dérouler : les joueurs conviennent
          de l&apos;endroit entre eux.
        </p>
        <p>
          Un tournoi peut être <strong>ouvert</strong> — visible de tous, inscription libre — ou{" "}
          <strong>privé</strong>, réservé aux personnes que vous invitez. Vous pouvez fixer une date
          limite d&apos;inscription : le tirage est alors généré automatiquement une fois cette date
          passée, sans que vous ayez à y penser. Si une date de fin est indiquée et qu&apos;aucun
          match n&apos;a été joué dans les {DELAI_SANS_MATCH_MOIS_DEFAUT} mois qui suivent, le
          tournoi est supprimé et les inscrits sont prévenus.
        </p>
      </section>

      <section>
        <h2>Pendant le tournoi</h2>
        <p>
          Les joueurs saisissent eux-mêmes leurs scores et se les valident mutuellement, exactement
          comme pour un défi. L&apos;organisateur peut aussi entrer directement un résultat, sans
          passer par la validation à deux — utile quand un match a été joué et que personne
          n&apos;a pensé à le saisir.
        </p>
        <p>
          Un rappel quotidien est envoyé aux joueurs ayant encore un match à disputer. Le tableau ou
          le classement des poules se met à jour tout seul à chaque score validé, et les résultats
          alimentent le <Link href="/classement">classement ELO général</Link> : un match de tournoi
          compte exactement comme un défi.
        </p>
      </section>

      {tournois && tournois.length > 0 && (
        <section>
          <h2>Tournois ouverts en ce moment</h2>
          <ul>
            {tournois.map((t) => (
              <li key={t.id}>
                <Link href={`/tournaments/${t.id}`}>{t.nom}</Link> —{" "}
                {t.format === "poule" ? "poules" : "élimination directe"}
                {formatPeriode(t.date_debut, t.date_fin)
                  ? ` · ${formatPeriode(t.date_debut, t.date_fin)}`
                  : ""}
              </li>
            ))}
          </ul>
          <p>
            <Link href="/tournaments">Voir tous les tournois →</Link>
          </p>
        </section>
      )}

      <section>
        <h2>Combien ça coûte</h2>
        <p>
          Rien. Créer un tournoi, inviter des joueurs, générer le tableau et saisir les résultats
          sont gratuits et sans publicité. Openranking est financé par des dons libres.
        </p>
        <p>
          Le détail du fonctionnement des tournois est décrit sur la{" "}
          <Link href="/aide#tournois">page d&apos;aide</Link>.
        </p>
      </section>

      <CtaInscription texte="Créez votre compte pour organiser votre premier tournoi, ou rejoignez un tournoi ouvert dès aujourd'hui." />
    </div>
  );
}
