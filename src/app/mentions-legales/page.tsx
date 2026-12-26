import { canonique } from "@/lib/seo";
import { OppositionMesure } from "@/components/opposition-mesure";

export const metadata = {
  ...canonique("/mentions-legales"),
  title: "Mentions légales",
  description: "Éditeur, hébergement, données personnelles et dons via Ko-fi.",
};

export default function MentionsLegalesPage() {
  return (
    <div>
      <h1>Mentions légales</h1>

      <h2>Éditeur du site</h2>
      <p>
        Openranking est édité à titre non professionnel, au sens de l&apos;article 1-1 de la loi
        n° 2004-575 du 21 juin 2004 pour la confiance dans l&apos;économie numérique. À ce titre,
        l&apos;identité de l&apos;éditeur n&apos;est pas rendue publique, mais a été communiquée à
        l&apos;hébergeur du site. Pour toute question, contactez{" "}
        <a href="mailto:contact@openranking.fr">contact@openranking.fr</a>.
      </p>

      <h2>Directeur de la publication</h2>
      <p>
        Le directeur de la publication est l&apos;éditeur du site, dans les mêmes conditions
        d&apos;anonymat que ci-dessus.
      </p>

      <h2>Hébergement</h2>
      <p>
        Le site est hébergé par <strong>Vercel Inc.</strong>, 440 N Barranca Avenue #4133, Covina,
        CA 91723, États-Unis.
      </p>
      <p>
        La base de données et l&apos;authentification sont hébergées par{" "}
        <strong>Supabase, Inc.</strong>
      </p>

      <h2>Propriété intellectuelle</h2>
      <p>
        L&apos;ensemble du contenu et du code de ce site est protégé par le droit d&apos;auteur.
        Toute reproduction non autorisée est interdite.
      </p>

      <h2>Données personnelles</h2>
      <p>
        Vos préférences email et navigateur ainsi que les dates de relance, de pause et d’envoi sont
        conservées pour respecter vos choix et éviter les rappels en double. Vous pouvez modifier
        ces préférences dans Mon profil. Les emails d’accès au compte restent envoyés. Le suivi des
        relances et les abonnements sont retirés lors de la suppression du compte.
      </p>
      <p>
        La création d&apos;un compte implique la collecte de votre prénom, de votre nom, de votre
        email, et éventuellement de votre classement fédéral déclaré, afin de calculer votre
        classement ELO et de vous permettre de défier d&apos;autres joueurs. Vous pouvez également
        renseigner, de façon facultative, un numéro de téléphone, un contact WhatsApp et un profil
        Facebook, afin que vos partenaires de jeu puissent vous contacter. Vous indiquez aussi un
        lieu de jeu depuis « Mon profil » : le nom et le code postal de votre club de rattachement,
        ou, si vous n&apos;avez pas de club, le code postal de votre domicile (jamais une adresse de
        rue, jamais la position de votre téléphone). Ce lieu est nécessaire pour défier, déclarer
        un match ou rejoindre un tournoi. Ce code postal
        sert à retrouver la commune et un point approximatif, le centre de la commune. Les clubs
        proposés dans le profil sont ceux déjà enregistrés par les joueurs, pas un annuaire
        externe. La distance affichée
        entre deux joueurs est calculée à vol d&apos;oiseau à partir de ces points. Lorsque vous
        créez un tournoi, vous indiquez un club ou une ville de rattachement. Ce lieu (nom du club
        ou commune, et code postal) est public : ce n&apos;est pas une adresse de domicile, aucune
        coordonnée n&apos;est enregistrée pour le tournoi, et les matchs n&apos;ont pas à s&apos;y
        dérouler. Lorsqu&apos;un joueur invite
        quelqu&apos;un qui n&apos;a pas encore de compte (défi ou tournoi), l&apos;adresse email
        saisie est conservée le temps de l&apos;invitation, pour envoyer le lien d&apos;inscription
        et rattacher le compte une fois créé ; elle est ensuite liée au compte, ou n&apos;est plus
        utilisée si l&apos;invitation expire ou est annulée. Ces données sont traitées par les
        prestataires suivants :
      </p>
      <ul>
        <li>
          <strong>Supabase, Inc.</strong> — hébergement des données et authentification
        </li>
        <li>
          <strong>Google, Meta et X</strong> — authentification, si vous choisissez l&apos;un de ces
          comptes. Ces services reçoivent la demande de connexion et transmettent à Openranking
          votre adresse email et, lorsqu&apos;elle est disponible, votre nom et votre photo de
          profil. Openranking ne reçoit pas le mot de passe de ces comptes.
        </li>
        <li>
          <strong>Resend</strong> — envoi des emails transactionnels (notifications de défis,
          scores, invitations, et messages envoyés via le formulaire de contact)
        </li>
        <li>
          <strong>WhatsApp (Meta)</strong> — communauté d&apos;échange entre joueurs, uniquement
          si vous y consentez (case « Communauté WhatsApp » dans Mon profil ou à l&apos;inscription).
          Le lien d&apos;invitation vous est envoyé par email ; c&apos;est votre clic sur ce lien,
          dans WhatsApp, qui vous ajoute à la communauté, et Meta traite alors vos échanges dans ce
          groupe selon ses propres conditions. Décocher l&apos;option retire votre consentement ;
          quitter le groupe se fait depuis WhatsApp. Openranking ne vous ajoute jamais à un groupe
          sans votre action.
        </li>
        <li>
          <strong>Apple, Google et Mozilla</strong> — relais des notifications affichées sur votre
          téléphone ou votre ordinateur, si vous les activez. Le message est chiffré : ces services acheminent
          l&apos;abonnement technique et le texte chiffré, l&apos;appareil seul affiche le contenu.
          L&apos;abonnement est conservé dans Supabase et retiré quand vous désactivez les
          notifications ou supprimez votre compte.
        </li>
        <li>
          <strong>Direction interministérielle du numérique</strong> — géocodage public
          (geo.api.gouv.fr). Le code postal est comparé à une copie locale du référentiel
          des communes. Cette API n&apos;est appelée que tant que la copie n&apos;est pas
          importée, pour obtenir la ou les communes correspondantes et le centre de la
          commune retenue. Aucun identifiant de compte n&apos;est transmis.
        </li>
        <li>
          <strong>Vercel Inc.</strong> — hébergement, déploiement du site, et mesure
          d&apos;audience (voir ci-dessous)
        </li>
        <li>
          <strong>Cloudflare, Inc.</strong> — mesure d&apos;audience et performances des pages
          (voir ci-dessous)
        </li>
        <li>
          <strong>Ko-fi Labs Limited</strong> — traitement des dons (voir ci-dessous)
        </li>
      </ul>
      <h2>Visibilité publique de votre profil</h2>
      <p>
        Openranking est un classement public : votre profil de joueur (prénom et nom, photo
        si vous en avez ajouté une, nom du club s&apos;il est renseigné, commune du lieu de jeu,
        genre, classement ELO, date d&apos;inscription, date de
        dernière connexion et historique des matchs terminés)
        est consultable par toute personne visitant le site, sans compte, et{" "}
        <strong>peut être indexé par les moteurs de recherche</strong> — votre fiche joueur est donc
        susceptible d&apos;apparaître dans les résultats de recherche sur votre nom. C&apos;est la
        finalité même du service : permettre à d&apos;autres joueurs de situer votre niveau et de
        vous proposer une rencontre.
      </p>
      <p>
        Si aucun de vos matchs n&apos;est validé, et qu&apos;aucune demande de défi vous concernant
        (envoyée par vous ou par un autre joueur) n&apos;a été faite dans les trois mois, votre
        fiche quitte le classement public et le sitemap. Le délai court depuis votre inscription
        lorsqu&apos;il n&apos;y a jamais eu de demande. Votre compte reste ouvert, avec le même ELO
        de départ, et un email vous le signale. Une nouvelle demande de défi vous fait
        réapparaître. Dès qu&apos;un match est validé, vous restez dans le classement. La page de
        votre profil reste accessible par son lien.
      </p>
      <p>
        Vos coordonnées de contact (email, téléphone, WhatsApp, profil Facebook) ne sont en revanche{" "}
        <strong>jamais visibles sans être connecté</strong> et ne sont donc pas accessibles aux
        moteurs de recherche. Votre numéro de licence, le code postal de votre domicile, le code
        postal de votre club et les coordonnées géographiques ne sont jamais affichés, quel que
        soit le visiteur. Le code postal d&apos;un tournoi est public, lui : il désigne le club ou
        la ville de rattachement du tournoi, pas votre domicile. La distance arrondie (« à 12 km », « à moins d&apos;1 km ») n&apos;apparaît
        que pour un joueur connecté qui a lui-même indiqué un lieu de jeu : elle n&apos;est pas une
        adresse, et elle n&apos;est pas indexée.
      </p>
      <p>
        Lorsque vous envoyez un défi à un joueur déjà inscrit, la notification qu&apos;il reçoit a
        votre email de connexion comme adresse de réponse : lui répondre depuis sa boîte mail vous
        écrit directement. Il en va de même, dans les deux sens, pour les notifications d&apos;un
        match de tournoi qui concernent votre adversaire : le rappel tant que le match n&apos;est pas
        joué, puis le score saisi, la contre-proposition, la validation, le litige et le rappel de
        validation. Cette adresse est celle déjà visible sur votre fiche par un joueur connecté. La
        réponse ne passe pas par Openranking.
      </p>
      <p>
        Si vous ne souhaitez pas apparaître publiquement, écrivez à{" "}
        <a href="mailto:contact@openranking.fr">contact@openranking.fr</a> ou supprimez votre compte
        depuis la page « Mon profil » : votre nom est alors remplacé par « Joueur supprimé » et votre
        fiche est retirée du classement public et des moteurs de recherche.
      </p>

      <p>
        Conformément au Règlement Général sur la Protection des Données (RGPD), vous disposez d&apos;un
        droit d&apos;accès, de rectification et de suppression de vos données. Vous pouvez supprimer
        votre compte vous-même depuis la page « Mon profil » (vos données personnelles sont alors
        effacées ; votre historique de matchs et votre classement restent visibles pour les autres
        joueurs, affichés sous « Joueur supprimé », afin de préserver leur propre historique), ou
        contacter <a href="mailto:contact@openranking.fr">contact@openranking.fr</a> pour exercer
        vos autres droits.
      </p>

      <h2>Annuaire collaboratif des clubs</h2>
      <p>
        L’annuaire, la recherche et les fiches clubs sont publics et peuvent être indexés par les
        moteurs de recherche. Les fiches regroupent l’adresse du club, ses contacts publics,
        ses installations.
        Ne renseignez que des informations destinées à être publiques et concernant l’activité du club.
      </p>
      <p>
        Les joueurs dont l’email est confirmé et dont le prénom et le nom sont renseignés peuvent
        contribuer. Leur nom et la date de leur dernière contribution sont affichés publiquement.
        En contribuant, ils autorisent Openranking à publier, modifier et conserver leurs contributions
        pour le fonctionnement du service, dans le respect des droits des personnes et des licences
        des sources utilisées. Cette autorisation n’attribue pas à Openranking une propriété générale
        sur les faits, les données personnelles ou les données des référentiels publics.
      </p>
      <p>
        Openranking utilise les informations de l’annuaire pour faciliter la recherche de clubs,
        et les traces de contribution pour prévenir et corriger les abus. Le traitement de ces
        informations repose sur l’intérêt légitime au fonctionnement et à la modération de cet annuaire.
        Les révisions (valeurs avant et après modification, auteur et date) sont accessibles uniquement
        à l’administration et conservées douze mois. Les signalements sont enregistrés, transmis par
        email à contact@openranking.fr et conservés jusqu’à leur traitement, puis au maximum douze mois.
        Les informations courantes restent publiées tant que la fiche est utile et que leur publication
        reste justifiée. Les restrictions de contribution sont conservées tant qu’elles sont nécessaires
        à la prévention des abus et réexaminées par l’administration lors d’une demande de levée.
      </p>
      <p>
        Les données sont hébergées par Supabase et Vercel ; les notifications de signalement sont
        acheminées par Resend. Le texte saisi pour rechercher une adresse est transmis à l’IGN
        (Géoplateforme / Base Adresse Nationale), sans identifiant de compte. Les adresses sont issues
        de la Base Adresse Nationale, sous Licence Ouverte 2.0.
      </p>
      <p>
        Pour demander une information sur vos données, leur rectification, leur effacement ou vous
        opposer à leur utilisation, utilisez le signalement de la fiche ou écrivez à{" "}
        <a href="mailto:contact@openranking.fr">contact@openranking.fr</a>, même sans compte.
        Une demande portant sur une information personnelle est traitée également dans les révisions
        conservées. Vous pouvez saisir la CNIL si vous estimez que vos droits ne sont pas respectés.
      </p>

      <h2>Dons via Ko-fi</h2>
      <p>
        Le bouton « ☕ Payer un café » redirige vers Ko-fi, un service tiers indépendant
        d&apos;Openranking, exploité par <strong>Ko-fi Labs Limited</strong>, société de droit
        anglais et gallois immatriculée sous le n° 11087704. Le paiement et les données associées
        (email, moyen de paiement) sont traités exclusivement par Ko-fi, selon ses propres
        conditions d&apos;utilisation et sa propre politique de confidentialité. Openranking ne
        collecte, ne voit et ne stocke aucune donnée de paiement.
      </p>

      <h2>Mesure d&apos;audience</h2>
      <p>
        Vercel mesure les pages consultées sur openranking.fr : la page, la source de la visite,
        un pays approximatif et le navigateur. Aucun cookie n&apos;est déposé pour cela. Un
        visiteur est reconnu par un identifiant calculé sur la requête et jeté au bout de 24
        heures, sans suivi d&apos;un jour à l&apos;autre ni d&apos;un site à l&apos;autre. Ces
        statistiques agrégées sont traitées par Vercel Inc. aux États-Unis. Les adresses
        d&apos;invitation ne sont pas transmises à Vercel.
      </p>
      <p>
        Cloudflare Web Analytics mesure également la fréquentation et les performances des pages
        en production. Son beacon ne dépose pas de cookie et Cloudflare indique ne pas journaliser
        les query strings. Il suit les navigations SPA : le filtre des adresses /i/… et le choix
        d&apos;opposition ci-dessous ne s&apos;y appliquent pas ; ces adresses peuvent donc être
        mesurées par Cloudflare.
      </p>
      <p>Le bouton ci-dessous concerne uniquement Vercel.</p>
      <OppositionMesure />

      <h2>Cookies</h2>
      <p>
        Ce site utilise uniquement des cookies techniques nécessaires à
        l&apos;authentification (session Supabase). Aucun cookie publicitaire n&apos;est utilisé.
        Les mesures d&apos;audience ci-dessus n&apos;en déposent pas. Le navigateur mémorise aussi,
        sur cet appareil seulement, la dernière méthode de connexion (email, Google, Facebook ou X)
        pour l&apos;indiquer à la visite suivante, et le choix de ne pas être mesuré par Vercel. Ces
        indications restent dans le navigateur : elles ne sont pas envoyées au serveur.
      </p>

      <h2>Responsabilité</h2>
      <p>
        Openranking met en relation des joueurs et affiche un classement. Le site n&apos;organise pas
        les rencontres et n&apos;est pas présent sur le terrain. openranking.fr se décharge de toute
        responsabilité pour ce qui pourrait arriver pendant une partie, notamment une blessure, un
        accident, ou tout autre dommage.
      </p>

      <h2>Droit applicable</h2>
      <p>Les présentes mentions légales sont soumises au droit français.</p>
    </div>
  );
}
