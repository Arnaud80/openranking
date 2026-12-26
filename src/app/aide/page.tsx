import { canonique } from "@/lib/seo";
import { kFactorFor, expectedScore, ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import { DELAI_SANS_MATCH_MOIS_DEFAUT } from "@/lib/inactivite";
import { JsonLd } from "@/components/json-ld";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";

/**
 * Questions fréquentes — source unique du bloc visible et du JSON-LD `FAQPage`
 * plus bas. Le balisage schema.org n'est légitime que si la question et sa
 * réponse sont réellement affichées sur la page : garder les deux en phase en
 * ne les écrivant qu'une fois ici.
 */
const FAQ: { question: string; reponse: string }[] = [
  {
    question: "Openranking est-il gratuit ?",
    reponse:
      "Oui, entièrement, et sans publicité. Le site est financé par des dons libres, via le lien « Payer un café » en pied de page.",
  },
  {
    question: "Faut-il être licencié pour s'inscrire ?",
    reponse:
      "Non. La licence et le classement fédéral sont facultatifs. Déclarer votre classement fédéral sert uniquement à calculer un ELO de départ cohérent ; sans lui, vous démarrez à " +
      `${ELO_INITIAL_PAR_DEFAUT}.`,
  },
  {
    question: "Comment mon classement de départ est-il déterminé ?",
    reponse:
      "Il est déduit de votre classement fédéral si vous le déclarez, selon le tableau de correspondance publié sur cette page. Sans classement déclaré, votre ELO de départ est de " +
      `${ELO_INITIAL_PAR_DEFAUT}. Une fois votre premier match validé, votre ELO ne dépend plus que de vos résultats : modifier votre classement fédéral ne le réinitialise pas.`,
  },
  {
    question: "Combien de points rapporte une victoire ?",
    reponse:
      "Cela dépend de l'écart de niveau. Battre un adversaire mieux classé rapporte davantage que battre plus faible, et perdre contre plus faible coûte davantage. Le nombre de points en jeu est aussi proportionnel au K-factor : " +
      `${kFactorFor(0)} tant que vous avez joué moins de 20 matchs, ${kFactorFor(20)} ensuite.`,
  },
  {
    question: "Comment trouver des joueurs près de chez moi ?",
    reponse:
      "Le club ou la ville est demandé à l'inscription par email, et juste après une inscription Google, Facebook ou X. Vous pouvez le modifier ensuite depuis « Mon profil », carte « Lieu de jeu » : un club déjà enregistré par un joueur, ou le vôtre s'il n'est pas encore dans la liste — sa saisie crée alors une fiche publique dans l'annuaire des clubs, visible par tous les joueurs et complérable plus tard depuis sa fiche — ou, si vous n'en avez pas, le code postal de votre domicile. Dès que ce code compte 5 chiffres, la commune est recherchée. Une fois enregistré, le club ou la ville s'affiche seul : les champs restent cachés jusqu'à « Modifier ». Le nom du club et la commune sont visibles dans le classement. Le code postal et les coordonnées ne le sont pas. La distance, arrondie et à vol d'oiseau, n'apparaît que pour un joueur connecté qui a lui aussi indiqué un lieu. Sur l'accueil, une liste propose le classement national ou un rayon de 10, 25, 50 ou 100 km, et un champ cherche une ville ou un club, et un autre un joueur par son prénom, son nom ou les deux à la suite : les suggestions apparaissent dès le premier caractère et indiquent s'il s'agit d'une ville, d'un club, ou du club ou de la ville du joueur. Chaque choix est un classement : national, dans un rayon (« Classement dans un rayon de 10 km », par exemple), celui d'une ville ou d'un club (« Classement de Croix », « Classement de TC Croix »), ou la place nationale d'un joueur (« Classement de Camille Martin »). Choisir une ville, un club ou un joueur retire les autres filtres. L'ordre reste l'ELO. Dans une ville, un club ou un rayon, le numéro recommence à 1 : un 15e national peut être 1er de son club et 7e à 10 km. Le joueur cherché garde son numéro national. Vous apparaissez dans le rayon autour de vous. Sur « Lancer un défi », les mêmes filtres servent à choisir l'adversaire : classement national, rayon, ville ou club, ou un joueur par son prénom ou son nom, toujours dans l'ordre de l'ELO. Ce lieu est obligatoire, comme le prénom, le nom et le genre. Il n'est pas exigé pour apparaître dans le classement ELO.",
  },
  {
    question: "Où se déroulent les matchs ?",
    reponse:
      "Le lieu du match se décide entre les deux joueurs. Pour un tournoi, le club ou la ville indiqué à la création sert de rattachement : les matchs n'ont pas à se jouer dans ce club.",
  },
  {
    question: "Femmes et hommes sont-ils classés ensemble ?",
    reponse:
      "Oui, tout le monde figure dans un classement unique, sans catégories séparées. Un vivier unique rend beaucoup plus facile la recherche d'un adversaire de son niveau. Chacun peut néanmoins indiquer dans son profil ne vouloir jouer que des rencontres non mixtes : les défis et inscriptions incompatibles sont alors bloqués.",
  },
  {
    question: "Puis-je être prévenu sur mon téléphone ou mon ordinateur ?",
    reponse:
      "Oui. Depuis votre profil, section « Notifications », ou depuis le bandeau en haut du site, activez les notifications de ce navigateur. Vous recevez alors la même alerte que par email : défi, score, tournoi. Sur iPhone, les notifications ne partent qu'une fois l'icône ajoutée à l'écran d'accueil et l'application ouverte depuis cette icône. Un compte peut enregistrer jusqu'à 10 appareils.",
  },
  {
    question: "Que se passe-t-il si mon adversaire ne valide pas le score ?",
    reponse:
      "Un rappel lui est envoyé, puis le score proposé est validé automatiquement au bout de 72 heures sans réaction de sa part.",
  },
  {
    question: "Et si nous ne sommes pas d'accord sur le score ?",
    reponse:
      "Votre adversaire peut contre-proposer un autre score, ou déclarer un litige. Un match en litige est annulé et exclu du calcul du classement : il n'affecte l'ELO d'aucun des deux joueurs.",
  },
  {
    question: "Combien de défis puis-je avoir en cours ?",
    reponse:
      "Jusqu'à 3 défis envoyés en attente de réponse, et jusqu'à 3 matchs en cours en parallèle (nés d'un défi ou déclarés directement). Ces deux plafonds sont indépendants. Un défi sans réponse expire au bout de 72 heures.",
  },
  {
    question: "Puis-je annuler un défi déjà accepté ?",
    reponse:
      "Oui, tant qu'aucun score n'a été saisi. Le joueur qui a envoyé le défi et celui qui l'a accepté peuvent tous les deux l'annuler, depuis l'accueil ou la page Défis. Le match est retiré pour les deux, l'autre joueur est prévenu, et vous pouvez vous défier à nouveau. Une fois un score proposé, le défi ne s'annule plus ainsi : il se valide, se contre-propose, ou part en litige.",
  },
  {
    question: "J'ai joué sans passer par un défi Openranking, puis-je quand même l'enregistrer ?",
    reponse:
      "Oui : depuis la page Défis, « + Match déjà joué » demande l'adversaire et le score sur le même écran. S'il n'a pas encore de compte, indiquez-le à côté de la recherche : le champ email remplace la recherche, et le format, le vainqueur, le score et le message se saisissent pareil. Un joueur déjà inscrit reçoit le score à valider. Un joueur pas encore inscrit reçoit le score et un lien pour créer son compte, puis valider (l'ELO utilise sa cote de départ : classement fédéral déclaré, ou 1100). Sans réponse sous 7 jours, l'invitation expire et rien n'est enregistré.",
  },
  {
    question: "Comment apparaître dans le classement ?",
    reponse:
      "Il faut au moins un match validé pour apparaître dans le classement. Ensuite, vous y restez tant que votre compte reste ouvert, même si vous ne jouez plus pendant un certain temps. Les joueurs sans match restent trouvables pour leur lancer un défi.",
  },
  {
    question: "Qu’est-ce qu’un joueur fantôme ?",
    reponse:
      "Sans premier match validé, vous recevez des encouragements à J+7, 30, 51, 65, 72 et 79. Chaque défi envoyé ou reçu redémarre ce calendrier. Après trois mois, un dernier message vous explique que les relances cessent définitivement : votre compte reste ouvert et vous êtes le bienvenu à tout moment. Un premier match validé vous fera rejoindre le classement. L’attente de validation d’un premier score met le calendrier en pause. Les inscrits déjà présents au lancement de ce programme bénéficient d’un nouveau calendrier complet.",
  },
  {
    question: "Comment choisir mes notifications ?",
    reponse:
      "Dans Mon profil, la carte Notifications permet de choisir indépendamment les emails et les notifications navigateur, ou de désactiver les deux. Ce choix s’applique aux défis, scores, tournois et relances, y compris le dernier message. Chaque appareil doit aussi autoriser les notifications. Les emails d’accès au compte restent envoyés. Après votre premier match, un rappel mensuel vous encourage à rejouer si vous n’avez pas joué depuis 30 jours ; ce rappel est suspendu lorsqu’un score attend sa validation.",
  },
  {
    question: "Comment rejoindre la communauté WhatsApp Openranking ?",
    reponse:
      "C’est facultatif et sur consentement : cochez « Communauté WhatsApp » dans la carte Notifications de Mon profil (ou la case de même nom à l’inscription par email). Le lien d’invitation vous est alors envoyé par email, et reste affiché sur votre profil tant que l’option est cochée. Vous pouvez quitter la communauté à tout moment depuis WhatsApp, et décocher l’option pour retirer votre consentement. Openranking ne vous ajoute jamais à un groupe WhatsApp sans votre action.",
  },
  {
    question: "Un tournoi sans match est-il conservé indéfiniment ?",
    reponse:
      "Non. Si le tournoi a une date de fin et qu'aucun match n'y a été joué dans les " +
      `${DELAI_SANS_MATCH_MOIS_DEFAUT} mois qui suivent, il est supprimé, qu'il soit public ou privé. L'organisateur et les joueurs inscrits reçoivent un email. Un tournoi sans date de fin n'est pas supprimé tout seul.`,
  },
  {
    question: "Puis-je supprimer mon compte ?",
    reponse:
      "Oui, depuis « Mon profil », sans passer par le support. Vos données personnelles sont effacées et votre nom est remplacé par « Joueur supprimé ». Les matchs déjà validés restent visibles pour vos adversaires : ils font partie de leur propre historique de classement.",
  },
];

export const metadata = {
  ...canonique("/aide"),
  title: "Aide",
  description:
    "Toute l'aide Openranking : calcul du classement ELO, défis, validation des scores, tournois, profil et notifications.",
};

export default async function AidePage() {
  const bareme = await getBaremeClassementFederal();

  // Exemple chiffré pour la section ELO : un joueur à 1200 face à un joueur
  // à 1400, tous deux sous les 20 matchs joués (K = 32).
  const eloOutsider = 1200;
  const eloFavori = 1400;
  const kExemple = kFactorFor(0);
  const probaFavori = expectedScore(eloFavori, eloOutsider);
  const gainFavoriAttendu = Math.round(kExemple * (1 - probaFavori));
  const perteFavoriSurprise = Math.round(kExemple * (0 - probaFavori));
  const gainOutsiderSurprise = Math.round(kExemple * (1 - (1 - probaFavori)));
  const perteOutsiderAttendue = Math.round(kExemple * (0 - (1 - probaFavori)));

  return (
    <div className="help-page">
      <h1>Aide</h1>
      <p className="page-intro">
        Tout ce qu&apos;il faut savoir pour utiliser Openranking : calcul du classement, défis,
        validation des scores, tournois, profil et notifications.
      </p>

      <nav className="help-toc" aria-label="Sommaire">
        <ul>
          <li>
            <a href="#classement-elo">Comment fonctionne le classement ELO</a>
          </li>
          <li>
            <a href="#classement-mixte">Un classement mixte</a>
          </li>
          <li>
            <a href="#defis">Défis</a>
          </li>
          <li>
            <a href="#match-non-planifie">Déclarer un match déjà joué</a>
          </li>
          <li>
            <a href="#scores">Saisie et validation d&apos;un score</a>
          </li>
          <li>
            <a href="#tournois">Tournois</a>
          </li>
          <li>
            <a href="#profil">Mon profil</a>
          </li>
          <li>
            <a href="#notifications">Notifications</a>
          </li>
          <li>
            <a href="#faq">Questions fréquentes</a>
          </li>
          <li>
            <a href="#contact">Besoin d&apos;aide ?</a>
          </li>
        </ul>
      </nav>

      <section id="classement-elo">
        <h2>Comment fonctionne le classement ELO</h2>
        <p>
          Openranking utilise le système <strong>ELO</strong>, popularisé aux échecs : après
          chaque match, les deux joueurs échangent des points de classement. Avant le match,
          l&apos;écart entre les deux ELO permet de calculer un pronostic — la probabilité de
          victoire attendue de chaque joueur. Le nombre de points échangés dépend ensuite de ce
          que le résultat confirme ou contredit ce pronostic :
        </p>
        <ul>
          <li>Une victoire attendue (vous étiez favori) ne rapporte que peu de points.</li>
          <li>Une victoire surprise (vous étiez outsider) en rapporte beaucoup.</li>
          <li>Symétriquement, une défaite surprise coûte cher, une défaite attendue coûte peu.</li>
        </ul>

        <h3>Exemple concret</h3>
        <p>
          Un joueur à {eloOutsider} ELO affronte un joueur à {eloFavori} ELO, tous deux avec moins
          de 20 matchs joués (K = {kExemple}). Le joueur à {eloFavori} est favori, avec environ{" "}
          {Math.round(probaFavori * 100)}% de chances de gagner calculées par la formule :
        </p>
        <ul>
          <li>
            S&apos;il gagne comme prévu, il ne gagne que <strong>{gainFavoriAttendu} points</strong>.
          </li>
          <li>
            S&apos;il perd contre l&apos;outsider, il en perd <strong>{Math.abs(perteFavoriSurprise)} points</strong>.
          </li>
          <li>
            Le joueur à {eloOutsider}, lui, gagne <strong>{gainOutsiderSurprise} points</strong> en cas de
            victoire surprise, et n&apos;en perd que <strong>{Math.abs(perteOutsiderAttendue)}</strong>{" "}
            en cas de défaite attendue.
          </li>
        </ul>
        <p className="text-note">
          Formule utilisée pour la probabilité de victoire de A face à B :
        </p>
        <div className="formula">E = 1 / (1 + 10^((Rb−Ra)/400))</div>

        <h3>Le K-factor</h3>
        <p>
          Le K-factor règle l&apos;ampleur des variations de points, et dépend de
          l&apos;expérience de chaque joueur (calculé indépendamment pour chacun des deux
          adversaires) :
        </p>
        <ul>
          <li>
            <strong>K = {kFactorFor(0)}</strong> pour un joueur ayant joué moins de 20 matchs — le
            temps de trouver rapidement son vrai niveau.
          </li>
          <li>
            <strong>K = {kFactorFor(20)}</strong> au-delà de 20 matchs joués — le classement
            devient plus stable.
          </li>
        </ul>
        <p>
          La colonne Δ du classement public montre les points gagnés ou perdus au dernier match
          validé. Elle est renseignée dès le premier : c&apos;est l&apos;écart avec l&apos;ELO que
          vous aviez juste avant ce match. Tant qu&apos;aucun match n&apos;est validé, la colonne
          affiche « — ».
        </p>

        <h3>ELO de départ</h3>
        <p>
          À l&apos;inscription (ou depuis « Mon profil » tant que vous n&apos;avez encore joué
          aucun match), votre ELO initial est calculé à partir de votre{" "}
          <strong>classement fédéral déclaré</strong> (FFT), choisi dans une liste, via le tableau
          de correspondance ci-dessous. Si vous ne communiquez pas de classement fédéral, l&apos;ELO
          de départ par défaut est de <strong>1100</strong> points (équivalent à « 30/4 »). Une fois
          votre premier match validé, votre ELO ne suit plus que vos résultats — déclarer ou modifier
          votre classement fédéral après coup n&apos;y change plus rien.
        </p>
        <p>
          Un compte dont l&apos;adresse email n&apos;est pas encore confirmée n&apos;apparaît pas
          dans le classement. Il n&apos;est pas supprimé : la confirmation le fait apparaître.
          Tant que vous n&apos;avez aucun match validé, vous figurez ensuite dans le classement
          public pendant <strong>{DELAI_SANS_MATCH_MOIS_DEFAUT} mois</strong> à compter de votre
          inscription. Une demande de défi, envoyée par vous ou par un autre joueur, repousse
          cette échéance à la date de cette demande. Passé ce délai, vous en sortez et un email
          vous le signale. Votre compte et votre ELO de départ restent en place. Une nouvelle
          demande de défi vous fait réapparaître. Dès qu&apos;un match est validé, vous restez
          dans le classement.
        </p>

        <h3>Tableau de correspondance classement fédéral / ELO de départ</h3>
        <div className="help-table-scroll">
          <table className="help-table">
            <thead>
              <tr>
                <th>Classement fédéral</th>
                <th>ELO de départ</th>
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
      </section>

      <section id="classement-mixte">
        <h2>Un classement mixte</h2>
        <p>
          Openranking ne sépare pas les joueurs en catégories : tout le monde est classé ensemble,
          dans un seul et même classement, selon son seul niveau de jeu, mesuré par son ELO.
        </p>
        <p>
          Ce choix n&apos;est pas qu&apos;une simplification : le système ELO calcule à chaque match
          un pronostic à partir du seul écart de points entre les deux joueurs. Défier ou être défié
          par un adversaire d&apos;ELO proche du vôtre garantit donc un match équilibré.
        </p>
        <p>
          Ce classement unique a aussi un avantage très concret : en réunissant tous les joueurs dans
          le même vivier, il est beaucoup plus facile de trouver un adversaire de niveau proche du
          vôtre — plutôt que de chercher dans une catégorie restreinte, vous avez accès à
          l&apos;ensemble de la communauté Openranking.
        </p>
      </section>

      <section id="defis">
        <h2>Défis</h2>
        <p>
          Vous pouvez défier directement n&apos;importe quel autre joueur du classement : depuis la
          page « Lancer un défi », depuis la carte qui s&apos;affiche au survol du nom d&apos;un
          joueur (bouton « Défier »), ou depuis sa page de profil.
        </p>
        <ul>
          <li>Jusqu&apos;à 3 défis envoyés en attente de réponse simultanément.</li>
          <li>
            Jusqu&apos;à 3 matchs actifs en même temps (à jouer ou en attente de validation du
            score), qu&apos;ils soient nés d&apos;un défi ou déclarés directement (voir plus bas) —
            les matchs de tournoi ne comptent pas dans ce plafond.
          </li>
          <li>
            Impossible de défier un joueur avec qui vous avez déjà un défi en attente ou un match
            actif en cours, dans un sens comme dans l&apos;autre.
          </li>
          <li>
            Sur « Lancer un défi », les filtres sont ceux du classement : distance (nationale, 10,
            25, 50 ou 100 km), ville ou club, et un joueur par son prénom ou son nom. L&apos;ordre
            reste l&apos;ELO. Le numéro recommence à 1 pour une ville, un club ou un rayon ; un joueur
            garde son numéro national. Un clic sur une ligne choisit l&apos;adversaire. La recherche
            par nom reste disponible. La distance est approximative, à vol d&apos;oiseau.
          </li>
          <li>
            Si vous (ou l&apos;adversaire) avez choisi de ne participer qu&apos;à des rencontres
            non-mixtes depuis « Mon profil », le défi n&apos;est possible qu&apos;entre personnes
            du même genre.
          </li>
          <li>
            L&apos;adversaire peut accepter ou refuser votre défi ; en cas d&apos;acceptation, un
            match est créé. Vous pouvez annuler vous-même un défi que vous avez envoyé tant
            qu&apos;il est encore en attente. Une fois accepté, et tant qu&apos;aucun score n&apos;a
            été saisi, vous et votre adversaire pouvez l&apos;annuler l&apos;un comme l&apos;autre
            (accueil, carte « Matchs à jouer », ou page Défis). L&apos;autre joueur est prévenu, et
            le créneau est libéré.
          </li>
          <li>
            Vous pouvez joindre un message personnel facultatif à votre défi (500 caractères max) :
            il est repris dans l&apos;email de notification et affiché avec le défi, chez vous comme
            chez votre adversaire. Les trois chemins (page Défis, fiche joueur, carte de survol)
            proposent ce champ.
          </li>
          <li>
            Vous pouvez aussi défier quelqu&apos;un qui n&apos;est pas encore inscrit : saisissez
            son email (Openranking lui envoie un lien) ou créez un lien à lui envoyer vous-même
            (WhatsApp, SMS, etc.). Le lien est à usage unique. Ce défi expire après 7 jours, le
            temps de créer un compte ; une fois l&apos;email confirmé, un message remercie de la
            validation du compte et propose d&apos;accepter (ou de refuser) le défi. Un défi entre
            deux joueurs déjà inscrits expire toujours après 72h.
          </li>
          <li>Un défi non traité par un destinataire déjà inscrit expire après 72h.</li>
          <li>
            Un match issu d&apos;un défi accepté mais dont le score n&apos;a jamais été saisi
            (rappels à J+7, 14, 21, 28, 29 et 30 après l&apos;acceptation) est automatiquement
            annulé au bout de 30 jours — il libère alors la possibilité de défier à nouveau le même
            adversaire.
          </li>
        </ul>
      </section>

      <section id="match-non-planifie">
        <h2>Déclarer un match déjà joué</h2>
        <p>
          Vous avez joué un match sans passer par un défi Openranking — au club, entre deux
          entraînements, sans y avoir pensé avant ? Vous pouvez tout de même le faire compter dans
          le classement ELO, depuis « + Match déjà joué » sur la page Défis :
        </p>
        <ul>
          <li>
            Choisissez un adversaire déjà inscrit (les mêmes règles de compatibilité que pour un défi
            s&apos;appliquent : mixité, compte non supprimé…). S&apos;il n&apos;a pas encore de compte,
            sélectionnez « Pas encore inscrit » à côté de la recherche : le champ est remplacé par son
            email.
          </li>
          <li>
            Dans les deux cas, le format, le vainqueur, le score, la date et un petit message se
            saisissent sur le même écran.
          </li>
          <li>
            Adversaire déjà inscrit : il reçoit le score et peut le valider, le contester ou le mettre
            en litige. Sans réaction sous 72 h, le score est validé automatiquement.
          </li>
          <li>
            Adversaire pas encore inscrit : il reçoit le score et un lien pour créer son compte, puis
            valider. L&apos;ELO est calculé à partir de sa cote de départ (classement fédéral déclaré à
            l&apos;inscription, ou 1100 par défaut). Il peut aussi refuser : rien n&apos;est alors
            enregistré. L&apos;invitation expire au bout de 7 jours. Si l&apos;email correspond déjà à un
            compte, le score lui est proposé directement.
          </li>
          <li>
            Le match (ou l&apos;invitation de score encore en attente) compte dans le même plafond de
            « 3 matchs actifs » qu&apos;un défi.
          </li>
        </ul>
      </section>

      <section id="scores">
        <h2>Saisie et validation d&apos;un score</h2>
        <p>
          Après un match — issu d&apos;un défi ou d&apos;un tournoi — le score doit être saisi
          puis validé avant d&apos;impacter le classement ELO :
        </p>
        <ol>
          <li>
            Un des deux joueurs saisit le score et désigne qui a gagné. Le champ s&apos;appelle
            « Score du vainqueur » : ses jeux d&apos;abord, puis ceux de son adversaire (ex.{" "}
            <strong>6-4 3-6 7-5</strong>). Le tiret et la barre sont acceptés (<strong>6-4</strong>{" "}
            ou <strong>6/4</strong>) ; le score enregistré est toujours écrit avec un tiret. Le score du
            tie-break d&apos;un set à 7-6 ne se saisit pas, seul le résultat du set compte (ex.{" "}
            <strong>7-6</strong>, pas <strong>7-6(4)</strong>).
            L&apos;application vérifie que le score saisi correspond bien au vainqueur déclaré.
          </li>
          <li>
            Deux formats de jeu existent : <strong>2 sets gagnants classiques</strong> (par défaut)
            ou <strong>2 sets gagnants avec super tie-break</strong> — dans ce second format, le 3e
            set (s&apos;il est nécessaire) se joue en super tie-break à 10 points (2 points
            d&apos;écart minimum), indiqué directement en points sans parenthèses (ex.{" "}
            <strong>6-4 3-6 10-6</strong>). Pour un match issu d&apos;un défi ou déclaré directement,
            c&apos;est le premier joueur à saisir un score qui choisit le
            format — classique par défaut — et ce choix est ensuite figé pour ce match (contre-
            proposition et validation automatique le réutilisent tel quel). Pour un match de
            tournoi, le format vient du tournoi (choisi à sa création, voir ci-dessous). Sur un
            tournoi en sets classiques, une case « 3e set joué en super tie-break » permet
            d&apos;enregistrer un 3e set joué ainsi, d&apos;un commun accord : celui qui saisit coche,
            l&apos;autre valide ou contre-propose. L&apos;organisateur peut cocher la même case
            quand il saisit le score. Le format du tournoi ne change pas. Un score en deux sets
            ignore la case. Le format utilisé est aussi indiqué sur chaque match dans « Mes derniers
            matchs ».
          </li>
          <li>
            La date réelle du match est demandée en même temps (pré-remplie à aujourd&apos;hui,
            jamais dans le futur) — elle sert à afficher la vraie date de la rencontre, distincte
            de la date de validation du score. Un petit message personnel facultatif peut aussi
            être joint : il est repris dans l&apos;email de notification envoyé à
            l&apos;adversaire et reste visible uniquement des participants au match.
          </li>
          <li>L&apos;adversaire est notifié et peut valider ce score, le contester en soumettant sa propre proposition, ou le mettre en litige. Le joueur qui a saisi un score ne peut pas le valider lui-même.</li>
          <li>Si l&apos;adversaire ne réagit pas sous 72h, le score est validé automatiquement.</li>
          <li>
            Tant qu&apos;il n&apos;est pas validé, ce score déjà proposé apparaît dans « Mes derniers
            matchs » avec un badge <strong>« ⏳ En attente »</strong> plutôt que le badge habituel
            victoire/défaite — il reste provisoire et n&apos;est pas encore comptabilisé au
            classement ELO tant que l&apos;adversaire (ou la validation automatique après 72h) ne
            l&apos;a pas confirmé.
          </li>
          <li>
            Un match mis <strong>en litige</strong> est annulé : il n&apos;est comptabilisé dans
            le classement ELO d&apos;aucun des deux joueurs.
          </li>
          <li>
            Un match <strong>validé</strong> (ou validé automatiquement) et un match
            <strong>annulé</strong> sont définitifs : leur score et leur statut ne peuvent plus
            être modifiés.
          </li>
          <li>
            En cas d&apos;abandon en cours de match, cochez « Abandon en cours de match » : le
            vainqueur est alors automatiquement l&apos;autre joueur, quel que soit le score au
            moment de l&apos;abandon.
          </li>
        </ol>
      </section>

      <section id="tournois">
        <h2>Tournois</h2>
        <p>Deux formats de tournoi sont proposés :</p>
        <ul>
          <li><strong>Poule</strong> (round-robin) : chaque participant affronte tous les autres.</li>
          <li><strong>Élimination directe</strong> : tableau à élimination directe.</li>
        </ul>
        <p>
          À la création, l&apos;organisateur choisit si le tournoi est <strong>Mixte</strong>{" "}
          (par défaut), <strong>Masculin</strong> ou <strong>Féminin</strong> — ce choix est
          définitif. Un tournoi mixte est ouvert à tous les joueurs qui n&apos;ont pas choisi
          « uniquement non-mixtes » ; ce choix personnel exclut donc les tournois déclarés mixtes.
          Pour un tournoi masculin ou féminin, seul le genre correspondant peut s&apos;y inscrire
          ou y être invité, ce qui respecte aussi la préférence non-mixte.
        </p>
        <p>
          L&apos;organisateur choisit aussi le <strong>format de jeu</strong> des matchs du
          tournoi — <strong>2 sets gagnants classiques</strong> (par défaut) ou{" "}
          <strong>2 sets gagnants avec super tie-break</strong> au 3e set (voir la section{" "}
          <a href="#scores">Saisie et validation d&apos;un score</a> ci-dessus). Ce choix reste
          celui du tournoi. Sur un tournoi classique, un match peut tout de même se terminer par
          un 3e set en super tie-break, coché à la saisie du score.
        </p>
        <p>
          L&apos;organisateur indique aussi un <strong>club ou une ville de rattachement</strong>.
          La commune est recherchée dès que le code postal compte 5 chiffres. Ce lieu est public
          (nom du club ou commune, et code postal). Il ne fixe pas l&apos;endroit
          des matchs : ceux-ci se décident entre les joueurs, et n&apos;ont pas à se jouer dans ce
          club.
        </p>
        <p>
          L&apos;organisateur peut inviter des joueurs déjà inscrits sur Openranking, inviter par
          email un joueur qui n&apos;a pas encore de compte (lien d&apos;inscription Openranking,
          le destinataire crée son compte normalement), ou partager un lien d&apos;inscription
          réutilisable. Pour un tournoi privé, ce lien n&apos;est affiché qu&apos;à son organisateur ;
          il se transmet ensuite au destinataire. « Générer les poules » (ou « Générer le tableau ») calcule le tirage
          tout de suite : les poules ou le tableau s&apos;affichent sur la page, et les inscriptions
          sont verrouillées. Sur la page du tournoi, chaque participant porte « Inscrit » une fois
          l&apos;invitation validée (ou dès qu&apos;il rejoint un tournoi ouvert), et « En attente »
          tant qu&apos;il ne l&apos;a pas fait. Une date limite d&apos;inscription optionnelle peut être définie :
          une fois passée, le tableau ou les poules sont générés dès que l&apos;organisateur
          revisite la page du tournoi. Une fois généré, les inscriptions sont verrouillées.
          On peut refuser une invitation ou se désinscrire tant qu&apos;aucun match validé ne vous
          concerne ; les matchs encore non terminaux sont alors annulés.
        </p>
        <p>
          Chaque match de tournoi suit la même logique de score que les défis directs (voir
          ci-dessus), à une différence près : l&apos;organisateur peut saisir et valider
          directement un score au nom des deux joueurs, sans étape de validation par
          l&apos;adversaire.
        </p>
        <p>
          Dans un tournoi en poules, dès que <strong>tous les matchs d&apos;une poule ont été
          joués</strong>, la poule est marquée « Terminée » et son <strong>classement final</strong>{" "}
          est figé et affiché sur la page du tournoi, vainqueur en tête. Les joueurs sont départagés
          par : nombre de victoires, puis confrontation directe (en cas d&apos;égalité entre deux
          joueurs), puis différence de sets, puis différence de jeux. Un 3e set joué en super
          tie-break compte 1 set et 1 jeu, pour ne pas peser plus qu&apos;un set serré. Tous les
          joueurs de la poule
          (et l&apos;organisateur) reçoivent le classement final par email. Le vainqueur débloque
          un trophée <strong>Victoire de poule</strong> et les trois premiers un trophée{" "}
          <strong>Podium de poule</strong> — visibles sur « Mon profil », avec des paliers
          (1, 5, 10… poules gagnées ou podiums) comme les autres trophées.
        </p>
        <p>
          À la création d&apos;un tournoi en poules, une <strong>phase finale</strong> à élimination
          directe est proposée en premier, et c&apos;est le choix par défaut. Une fois toutes les
          poules terminées, les qualifiés jouent un tableau. Les <strong>2 premiers</strong> de
          chaque poule sont qualifiés ; une poule de <strong>3 joueurs ou moins</strong> n&apos;envoie
          que son 1er. Un 1er rencontre un 2e d&apos;une autre poule, et deux joueurs de la même poule
          ne se retrouvent pas avant la finale. S&apos;il n&apos;y a pas au moins deux qualifiés, il
          n&apos;y a pas de tableau. L&apos;organisateur peut aussi s&apos;arrêter au classement de
          chaque poule. Ce choix se change depuis « Modifier » sur la page du tournoi, tant que les
          poules ne sont pas terminées.
        </p>
        <p>
          L&apos;organisateur peut à tout moment supprimer définitivement son tournoi (bouton
          « Supprimer le tournoi » dans la zone dangereuse du mode édition). Les participants
          inscrits en sont informés par email. Les matchs déjà validés restent dans l&apos;historique
          et le classement des joueurs concernés, seul leur rattachement à ce tournoi disparaît ; les
          matchs encore en attente d&apos;un résultat sont annulés.
        </p>
        <p>
          Un tournoi, public ou privé, qui a une date de fin et dont aucun match n&apos;a été joué
          est supprimé automatiquement {DELAI_SANS_MATCH_MOIS_DEFAUT} mois après cette date.
          L&apos;organisateur et les joueurs inscrits reçoivent un email. Un tournoi sans date de
          fin n&apos;est pas concerné.
        </p>
      </section>

      <section id="profil">
        <h2>Mon profil</h2>
        <p>Depuis « Mon profil », vous pouvez :</p>
        <ul>
          <li>
            Modifier votre prénom, votre nom et votre classement fédéral déclaré — chaque champ
            s&apos;enregistre automatiquement, sans bouton « Enregistrer ». Le prénom et le nom sont
            obligatoires et visibles dans le classement.
          </li>
          <li>
            Ajouter une photo de profil (recadrable, affichée en cercle) : si vous vous êtes
            inscrit(e) via Google, Facebook ou X, votre photo est reprise automatiquement à la
            première connexion. Vous pouvez à tout moment la remplacer par un fichier de votre
            choix, ou reprendre la photo d&apos;un autre compte Google, Facebook ou X lié.
          </li>
          <li>
            Indiquer votre genre (Féminin/Masculin) — demandé à l&apos;inscription par email et juste
            après une inscription Google, Facebook ou X, obligatoire, utilisé uniquement pour
            signaler à vos partenaires si une rencontre est mixte ou non — et choisir si vous
            souhaitez participer à des rencontres mixtes ou uniquement non-mixtes (voir « Défis » et
            « Tournois » ci-dessus).
          </li>
          <li>
            Indiquer votre lieu de jeu, demandé en même temps que le genre : votre club de
            rattachement (un club déjà enregistré par un joueur, ou le nom et le code postal du vôtre
            s&apos;il n&apos;y figure pas encore) ou, sans club, le code postal de votre domicile. Dès que
            ce code compte 5 chiffres, la commune est recherchée, sans bouton supplémentaire. Le nom du
            club et la commune sont publics. Le code postal
            et les coordonnées restent privés. Une fois le lieu enregistré, il s&apos;affiche clairement
            et les champs de saisie restent cachés jusqu&apos;à « Modifier ». On peut le remplacer, pas
            le retirer. La distance affichée aux autres joueurs connectés est approximative, à vol
            d&apos;oiseau. Depuis l&apos;accueil, la liste propose le classement national, un rayon de 10, 25, 50
            ou 100 km (« Classement dans un rayon de x km »), une ville ou un club
            (« Classement de … »), ou un joueur par son prénom ou son nom. Choisir une ville, un club
            ou un joueur retire les autres filtres. L&apos;ordre reste l&apos;ELO. Le numéro recommence
            à 1 dans une ville, un club ou un rayon ; un joueur garde son numéro national. Vous figurez
            dans le rayon autour de vous. « Lancer un défi » reprend ces mêmes filtres pour choisir un adversaire.
          </li>
          <li>
            Renseigner vos coordonnées de contact (téléphone, WhatsApp, Facebook) et choisir votre
            moyen de contact préféré, visible par les autres joueurs connectés. L&apos;email de
            contact reprend toujours votre email de connexion, synchronisé automatiquement et non
            modifiable indépendamment ici.
          </li>
          <li>
            Modifier votre mot de passe : le mot de passe actuel est demandé. Si votre compte
            utilise seulement Google, Facebook ou X, l&apos;ajout d&apos;un premier mot de passe
            exige une connexion avec ce fournisseur datant de moins de 24 heures.
          </li>
          <li>Renseigner votre numéro de licence fédérale, qui n&apos;est jamais visible publiquement.</li>
          <li>
            Supprimer votre compte : vos données personnelles sont effacées et vous disparaissez du
            classement public (vous n&apos;êtes plus compté dans le nombre total de joueurs
            Openranking), mais votre historique de matchs déjà validés reste visible dans celui des
            autres joueurs (affiché sous « Joueur supprimé ») afin de préserver leur classement et
            leur historique.
          </li>
        </ul>
      </section>

      <section id="notifications">
        <h2>Notifications</h2>
        <p>
          Openranking vous envoie un email lors des principales actions qui vous concernent :
          réception d&apos;un défi ou réponse à celui-ci, proposition ou validation d&apos;un
          score, invitation à un tournoi, fin d&apos;une poule (avec son classement final), lancement
          d&apos;une phase finale, sortie
          du classement public faute de match et de défi récent, et suppression d&apos;un tournoi resté sans match
          après sa date de fin. Ces emails contiennent un lien direct vers l&apos;action à
          effectuer. Répondre à l&apos;email d&apos;un nouveau défi, ou à celui d&apos;un match de
          tournoi (rappel pour le jouer, score saisi, contre-proposition, validation, litige ou
          rappel de validation), écrit directement à l&apos;autre joueur. L&apos;expéditeur affiché
          reste Openranking.
        </p>
        <p>
          Le même message peut arriver dans ce navigateur, sur votre ordinateur ou votre
          téléphone, si vous activez les notifications depuis le bandeau ou votre profil.
          L&apos;installation n&apos;est pas nécessaire, sauf sur iPhone : touchez Partager puis
          « Sur l&apos;écran d&apos;accueil », ouvrez Openranking depuis cette icône, puis activez
          les notifications (à partir d&apos;iOS 16.4). Sur Android, le site peut aussi proposer
          « Installer » pour créer une icône. L&apos;appui sur la notification ouvre la même page
          que le bouton de l&apos;email.
        </p>
        <p>
          Openranking anime aussi une communauté WhatsApp, facultative et sur consentement :
          cochez « Communauté WhatsApp » dans la carte Notifications de Mon profil (ou à
          l&apos;inscription par email) pour recevoir le lien d&apos;invitation par email. Le lien
          reste affiché sur votre profil tant que l&apos;option est cochée. Vous pouvez quitter la
          communauté à tout moment depuis WhatsApp ; décocher l&apos;option retire votre
          consentement. Openranking ne vous ajoute jamais à un groupe sans votre action.
        </p>
      </section>

      <section id="faq">
        <h2>Questions fréquentes</h2>
        {FAQ.map((item) => (
          <div key={item.question}>
            <h3>{item.question}</h3>
            <p>{item.reponse}</p>
          </div>
        ))}
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQ.map((item) => ({
              "@type": "Question",
              name: item.question,
              acceptedAnswer: { "@type": "Answer", text: item.reponse },
            })),
          }}
        />
      </section>

      <section id="contact">
        <h2>Besoin d&apos;aide ?</h2>
        <p>
          Vous ne trouvez pas de réponse à votre question ? Utilisez le{" "}
          <a href="/contact">formulaire de contact</a> (signalement de bug, feedback, partenariat ou
          toute autre demande) ou écrivez directement à{" "}
          <a href="mailto:contact@openranking.fr">contact@openranking.fr</a>. Pour toute question
          sur les données personnelles ou les mentions légales, consultez la page{" "}
          <a href="/mentions-legales">Mentions légales</a>.
        </p>
        <p>
          Pour aller plus loin :{" "}
          <a href="/classement-elo-tennis">le classement ELO au tennis</a>,{" "}
          <a href="/equivalence-classement-fft-elo">l&apos;équivalence avec le classement FFT</a>,{" "}
          <a href="/trouver-un-partenaire-de-tennis">trouver un partenaire de jeu</a> et{" "}
          <a href="/tournois-tennis-amateur">organiser un tournoi amateur</a>.
        </p>
      </section>
    </div>
  );
}
