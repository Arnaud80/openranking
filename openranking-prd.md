# PRD — Openranking

## 1. Résumé exécutif

**Openranking** est une application web (responsive desktop/mobile) permettant aux amateurs de tennis, badminton et ping-pong de se classer entre eux selon un système ELO, d'organiser des tournois amicaux, et de se défier directement. L'objectif est de créer une alternative gratuite et communautaire aux classements fédéraux, en simplifiant l'organisation de rencontres sportives entre joueurs de niveau comparable.

**Proposition de valeur** : accès gratuit à une communauté de compétiteurs + organisation simplifiée de tournois + classement ELO mixte et transparent.

**Modèle économique** : don libre ("payer un café"), publicité display à des moments clés, potentiel de sponsoring de tournois à terme.

---

## 2. Objectifs produit

| Objectif | Indicateur de succès (KPI) |
|---|---|
| Créer une communauté active de joueurs | Nombre d'utilisateurs actifs mensuels (MAU) |
| Simplifier l'organisation de tournois amicaux | Nombre de tournois créés / complétés |
| Favoriser la rencontre de joueurs de niveau équivalent | Taux d'acceptation des défis, écart ELO moyen entre adversaires |
| Générer un revenu minimal viable | Revenus pub + dons mensuels |
| Fidéliser via la gamification | Taux de rétention à 30/90 jours, trophées débloqués/utilisateur |

**Hors périmètre v1** (à clarifier/reporter) : sponsors créant leurs propres tournois avec lots, extension à d'autres disciplines (padel, pétanque). Ces points sont conservés en Vision long terme (section 10).

---

## 3. Personas

- **Le compétiteur régulier** : joueur de club, licencié, veut un classement parallèle plus vivant que le classement fédéral.
- **L'organisateur amateur** : veut monter un tournoi entre amis/collègues sans logiciel complexe (tableur, papier).
- **Le joueur loisir** : pas licencié, cherche simplement des adversaires de son niveau près de chez lui.

---

## 4. Périmètre fonctionnel

### 4.1 Authentification & Compte
- Connexion via OAuth (Google, Facebook, X) ou par email/mot de passe. L'inscription par email exige
  le prénom, le nom, le genre, le club ou la ville, l'email et le mot de passe, une confirmation d'adresse email obligatoire avant de pouvoir se
  connecter, et une politique de mot de passe moderne (12+ caractères, majuscule, minuscule, chiffre,
  caractère spécial). Le changement de mot de passe exige le mot de passe actuel ; l'ajout d'un
  premier mot de passe à un compte OAuth exige une connexion OAuth de moins de 24 h. Google reprend
  le prénom et le nom (`given_name` / `family_name`) puis impose les mêmes champs manquants (genre,
  lieu, et le nom s'il manque) sur « Terminer l'inscription » avant le reste du site. Le numéro de
  téléphone reste stocké dans le profil (contact WhatsApp) mais n'est plus utilisé comme moyen
  d'authentification. `auth.users.email` est la source de vérité de l'email, synchronisée par trigger
  vers `public.users.email` ; cette copie n'est pas modifiable directement et pilote les claims.
- Données de profil : nom, prénom, email, téléphone, WhatsApp, Facebook, sports pratiqués, club, numéro de licence, classement fédéral (récupération automatique **à évaluer par fédération** — FFT expose des données publiques, à confirmer pour badminton/tennis de table). Le prénom et le nom sont obligatoires et constituent l'identité publique du classement. Le téléphone, WhatsApp, Facebook, le moyen de contact préféré et le numéro de licence restent facultatifs. `pseudo` est un identifiant technique unique, jamais affiché. Un défi, un match déclaré ou une inscription à un tournoi exige aussi un lieu de jeu.
- **Photo de profil**, affichée en cercle partout où un joueur apparaît : reprise automatiquement du
  compte OAuth (Google, Facebook ou X) à la première connexion, ou téléversée par le joueur (compte
  email/mot de passe, ou remplacement d'une photo tierce) avec recadrage circulaire et
  redimensionnement systématique avant enregistrement (jamais de fichier volumineux stocké). Un
  joueur ayant lié plusieurs comptes OAuth peut resynchroniser sa photo depuis celui de son choix,
  à tout moment.
- **Genre** (Féminin/Masculin) — obligatoire, utilisé uniquement pour indiquer aux partenaires si une
  rencontre est mixte ou non, jamais pour scinder le classement (cf. "classement mixte" ci-dessous,
  positionnement inchangé) — et **préférence de mixité** ("mixtes ou non-mixtes" par défaut, ou
  "uniquement non-mixtes"). Un défi ou une inscription à un tournoi qui violerait la préférence de
  l'un des deux joueurs est bloqué (cf. sections 4.3/4.4) : ce choix exclut notamment les tournois
  déclarés « mixtes », mais reste compatible avec un tournoi masculin/féminin correspondant au genre.
- Moyen de contact préféré : un choix unique parmi email / téléphone / WhatsApp / Facebook, visible par les autres joueurs connectés (pas par un visiteur anonyme). Remplace une précédente intention de confidentialité granulaire par champ (privé / amis / public), jamais implémentée et abandonnée au profit de ce modèle plus simple.
- **Lieu de jeu** (obligatoire, demandé à l'inscription par email et juste après Google, Facebook ou X, modifiable ensuite depuis « Mon profil ») : club de rattachement choisi dans le catalogue interne (clubs déjà enregistrés par les joueurs ; un club absent est ajouté par son nom et son code postal, et y reste même si le compte qui l'a créé est ensuite supprimé) ou, à défaut de club, code postal du domicile. Pas d'adresse de rue, pas de GPS du téléphone, pas d'annuaire externe. Le serveur recalcule le point (centre de la commune, lu dans une copie locale du référentiel public ; geo.api.gouv.fr seulement tant que cette copie n'est pas importée) ; le navigateur n'envoie jamais de latitude. Publics : nom du club et commune. Privés : code postal et coordonnées. Une fois le lieu enregistré, la carte affiche le club ou la ville et un bouton « Modifier » ; les champs de saisie restent cachés. On peut remplacer le lieu, pas le retirer. La distance arrondie, à vol d'oiseau, n'est montrée qu'à un visiteur connecté qui a lui-même un lieu. Sur l'accueil, le classement national, celui d'un rayon de 10, 25, 50 ou 100 km, ou celui d'une ville ou d'un club : l'ordre reste l'ELO et le numéro est celui de la liste affichée. « Lancer un défi » reprend ces mêmes filtres pour choisir un adversaire. L'absence de lieu n'empêche pas de figurer au classement ELO, mais le joueur reste sur « Terminer l'inscription » tant que le prénom, le nom, le genre ou le lieu manque.
- Page de profil public par joueur (`/players/[id]`) et carte d'identification au survol du nom d'un
  joueur partout où il apparaît (classement, tournois, défis) : identité, club, ELO (avec classement
  fédéral en infobulle), bilan victoires/défaites, et **toutes** les coordonnées de contact
  déclarées (pas seulement le moyen préféré) avec lien cliquable (mailto/tel/wa.me/Messenger) et
  picto pour copier directement dans le presse-papier — gated de la même façon que le reste des
  coordonnées (visible pour les joueurs connectés uniquement).
- Suppression de compte en libre-service depuis "Mon profil" : anonymisation des données personnelles + bannissement du compte, jamais une suppression physique de la ligne — l'historique de matchs/défis/tournois des autres joueurs reste intact (affiché sous "Joueur supprimé"). Bloquée tant que le joueur organise un tournoi non terminé ; ses défis en attente et matchs en cours sont annulés/refusés automatiquement à la suppression. Le compte supprimé disparaît du classement public et n'est plus compté dans le total de joueurs Openranking (`get_classement_tennis`/`count_active_players`, RPC security definer, cf. `supabase/schema.sql`) — seul son historique de matchs déjà validés reste visible chez ses anciens adversaires.

### 4.2 Système de classement ELO
- Un ELO indépendant par sport (tennis en v1 ; badminton / ping-pong en v2).
- **Classement mixte** : tous les joueurs sont classés ensemble, sans catégorie séparée, selon leur
  seul ELO — expliqué aux joueurs sur `/aide`. Un vivier unique de joueurs facilite aussi la
  recherche d'un adversaire de niveau proche.
- Le classement ELO est **public**, ainsi que la formule et le **K-factor**, affichés sur la page
  d'aide centralisée (`/aide#classement-elo`). Il est sur l'accueil, paginé par 10. Quatre vues, même ordre ELO : classement national, classement dans un rayon (10/25/50/100 km), classement d'une ville ou d'un club (le numéro repart de 1), et la place nationale d'un joueur cherché par son prénom ou son nom. Choisir une ville, un club ou un joueur retire les autres filtres. Sans numéro de page, le joueur connecté est centré dans le national et dans son rayon ; « Ma position » y ramène. Une ville ou un club seuls partent du premier. `/classement` redirige vers l'accueil.
- Formule ELO standard (K-factor à définir, ex. K=32 pour nouveaux joueurs, K=16 au-delà de N matchs).
- **ELO initial calculé à partir du classement fédéral déclaré** par le joueur, choisi dans une liste
  déroulante (à l'inscription, ou depuis "Mon profil" tant qu'aucun match n'a encore été joué), via
  une table de correspondance classement fédéral → ELO de départ. Si le joueur ne communique pas de
  classement fédéral (email ou OAuth), l'ELO de départ par défaut est **1100** (≈ "30/4").
- Historique de progression (graphique). La colonne Δ du classement public montre l'écart du
  dernier match validé, y compris le premier (`elo_history.elo_avant`).
- Le classement public inclut uniquement les comptes ouverts et confirmés ayant au moins un match validé. Aucune exclusion pour inactivité après ce premier match. Les nouveaux inscrits restent accessibles dans la recherche d’adversaires.
- Sans premier match : relances à J+7/30/51/65/72/79 puis arrêt définitif à trois mois après le dernier défi envoyé ou reçu (inscription à défaut). Le dernier message laisse la porte ouverte. Un score en attente suspend et décale le calendrier ; un premier match validé l’arrête. Au lancement, tous les inscrits sans match bénéficient d’un nouveau calendrier.
- Après un premier match : rappel mensuel à partir de 30 jours sans jouer, suspendu pendant l’attente de validation d’un nouveau score.
- Le profil comporte deux préférences globales, email et navigateur. Toutes les notifications applicatives les respectent ; les emails d’accès au compte restent indépendants. Le rapport du batch distingue les campagnes, les canaux, les pauses et les échecs, et compte les inscriptions de la veille en Europe/Paris.

### 4.3 Défis (matchmaking direct)
- Un joueur peut défier un autre compte ouvert et confirmé, même avant son premier match.
- Recherche par : classement ELO proche, et proximité géographique (distance à vol d'oiseau sous le nom dans le classement, la fiche et la recherche d'adversaire ; sur l'accueil, liste Distance (Nationale, 10/25/50/100 km) plus un champ ville ou club : chaque liste a son propre numéro, l'ordre reste l'ELO ; « Lancer un défi » reprend la même liste (national, rayon, ville ou club) pour choisir l'adversaire ; un clic sur soi-même est refusé, cf. lieu de jeu en 4.1). La proximité ne filtre pas le top ELO tant qu'aucune distance, ville ou club n'est choisi.
- Deux plafonds indépendants, tous deux fixés à 3 par défaut (configurable en back-office) :
  maximum de défis **envoyés en attente de réponse**, et maximum de **matchs de défi en attente de
  résultat** (score pas encore validé). Accepter un défi n'annule plus les autres défis en attente du
  même challenger (règle « le premier accepté annule les autres » retirée) : un joueur peut gérer
  jusqu'à 3 défis et 3 matchs en parallèle, chacun de son côté devant rester sous son propre plafond
  de matchs actifs pour qu'une acceptation soit possible.
- Un joueur ne peut pas avoir plus d'un défi/match actif à la fois avec la même personne (pas de
  double invitation tant que le premier n'est pas résolu).
- Un défi entre deux joueurs de genre différent est **bloqué** si l'un des deux a choisi "uniquement
  non-mixtes" dans son profil (aussi revérifié à l'acceptation, au cas où la préférence aurait changé
  entre l'envoi et la réponse).
- Le challenger peut joindre un **message personnel facultatif** (500 caractères max) à son défi :
  repris dans l'email de notification envoyé à l'adversaire et affiché avec le défi des deux côtés
  (accueil et page Défis).
- Un défi peut être lancé depuis la page « Lancer un défi », la page de profil d'un joueur, ou
  depuis la carte affichée au survol de son nom (message personnel facultatif dans les trois cas ;
  un champ vide depuis la carte de survol envoie toujours en un clic).
- Un joueur non encore inscrit peut être invité à un défi par **saisie de son email** (mail
  Openranking contenant un lien) ou par **lien copiable** à envoyer sur le canal de son choix
  (WhatsApp, SMS, etc.). Le lien est à **usage unique**. Aucun compte n'est créé tant que la
  personne ne s'est pas inscrite elle-même. Le défi pending consomme un slot dès l'envoi et expire
  après **7 jours**. Après confirmation de l'email, la landing `/i/[token]` remercie de la
  validation du compte et propose d'accepter ou de refuser le défi. Si l'email saisi correspond
  déjà à un compte, le flux classique s'applique.
- Un match déjà joué se déclare depuis « + Match déjà joué », sur un seul écran, que l'adversaire
  ait déjà un compte ou non. Un sélecteur à côté de la recherche (« Pas encore inscrit ») remplace
  celle-ci par un champ email. Le format, le vainqueur, le score, la date et le message se
  saisissent dans les deux cas. Un inscrit reçoit le score à valider (contre-proposition ou litige
  possibles, validation automatique sous 72 h). Un non-inscrit reçoit le score et un lien pour
  créer son compte, puis **valider** (l'ELO utilise sa cote de départ : classement fédéral à
  l'inscription, sinon 1100) ou **refuser de s'inscrire**. Pas de contre-proposition sur cette
  landing. Sans réponse sous 7 jours, rien n'est enregistré. Si l'email appartient déjà à un
  compte, le flux inscrit (score à valider) s'applique.
- Le challenger peut annuler lui-même un défi envoyé tant qu'il est encore en attente de réponse.
- Une fois le défi accepté, et tant qu'aucun score n'a été saisi, **l'un ou l'autre joueur** peut
  l'annuler (accueil « Matchs à jouer », page Défis « Mes matchs à jouer », et pour l'émetteur la
  carte « Défis en attente de validation »). Le match passe à `annule` (le défi reste `accepted`) :
  le plafond et le blocage avec cet adversaire sont libérés, l'autre joueur est prévenu par email.
  Un score déjà proposé ne s'annule pas par ce chemin (validation, contre-proposition ou litige).
- Délai de réponse : 72h, refus automatique passé ce délai.
- Saisie du score après le match, validation par les deux joueurs. Format unique : match en 2 sets
  gagnants (best of 3, pas de super tie-break), avec validation d'un vrai score de tennis (sets
  légaux uniquement, tie-break précisé entre parenthèses si nécessaire). **La saisie demande d'abord
  qui a gagné le match**, puis le score se saisit dans l'ordre vainqueur-perdant (identique à
  l'affichage) ; le score entré est revérifié par rapport au vainqueur désigné et refusé s'il ne
  correspond pas à une victoire de ce joueur — n'importe quel joueur peut donc désigner l'un ou
  l'autre comme vainqueur, y compris pour rapporter sa propre défaite. Logique de validation :
  1. Un joueur désigne le vainqueur puis saisit le score (vainqueur en premier) ; l'adversaire est
     notifié.
  2. Si l'adversaire ne réagit pas sous 72h, le score est **validé automatiquement**.
  3. Si l'adversaire **invalide** le résultat, il doit soumettre sa propre proposition de score, que le premier joueur devra à son tour valider (même délai de 72h).
  4. Si un joueur met la rencontre **en litige**, celle-ci est marquée **annulée** et n'est pas prise en compte dans le calcul du classement ELO.
  5. **Abandon en cours de match** : le score peut être incomplet (ex. 6-2 2-0) si un joueur abandonne
     avant la fin ; le vainqueur est alors l'autre joueur, quel que soit le score déjà joué.
  Les statuts `valide`, `valide_auto` et `annule` sont immuables. Le proposant ne peut pas valider son
  propre score. Depuis 1.13.2, la RPC service-role `close_match_with_elo` revérifie acteur, score,
  délai et anciennes cotes sous verrous, puis écrit les deux profils, les deux historiques et le
  statut terminal dans une seule transaction ; les messages de score restent visibles uniquement des
  participants via une RPC dédiée.
- Page "Défis" : indicateur % de victoires / nombre de victoires / défaites, et historique des 5
  derniers matchs terminés (victoires et défaites), quel que soit le sens du défi (envoyé ou reçu).
- **Affichage du score : toujours du point de vue du vainqueur du match**, identique quel que soit le
  joueur (ou visiteur) qui le consulte — un match ne s'affiche jamais différemment selon qui le
  regarde. Le résultat individuel est indiqué par un badge compact séparé : **V** (victoire), **D**
  (défaite), avec un **a** en suffixe en cas d'abandon (**Va** / **Da**). Appliqué partout où un score
  de match est affiché (page "Défis", tableaux et poules de tournoi).

### 4.4 Tournois
- Création : nom, type (privé/ouvert), mixité (mixte/masculin/féminin — mixte par défaut, choix
  définitif une fois le tournoi créé), club ou ville de rattachement (public : nom et code postal ;
  les matchs n'ont pas à se jouer dans ce club ; pas de coordonnées stockées, la table est publique),
  invitation par liste de contacts, par email (jeton +
  inscription normale, sans création de compte Auth à l'avance) ou lien partageable réutilisable, dates
  début/fin, nombre max d'inscrits, date limite d'inscription optionnelle. Un tournoi masculin ou
  féminin ne peut recevoir d'inscription ou d'invitation que de joueurs du genre correspondant — pas
  d'impact sur l'algorithme de tirage lui-même, qui continue de s'appliquer à la liste des inscrits
  telle quelle. Le jeton `lien_invitation` d'un tournoi privé est exclu des SELECT navigateur et lu
  uniquement par l'organisateur via une RPC ; sa possession reste nécessaire pour rejoindre par lien.
  Les invitations sont liées à leur ressource et à leur destinataire dans la transaction. Un refus ou
  une désinscription est impossible après un match validé ; avant cela, les matchs non terminaux sont
  annulés dans la même transaction.
- Deux formats : poule (round-robin) et élimination directe.
- Pour l'élimination directe : clôture des inscriptions par l'organisateur, génération du tableau selon classement fédéral puis ELO Openranking en fallback.
- Si une date limite d'inscription est définie, le tirage (tableau ou poules) et les premiers matchs
  sont générés automatiquement une fois cette date dépassée — au prochain chargement de la page par
  l'organisateur, et désormais aussi via le job planifié quotidien (cf. section 10), qui ne dépend
  plus d'une visite organisateur.
- L'organisateur peut saisir et clôturer directement le résultat d'un match de son tournoi, sans
  passer par la validation à deux joueurs (utile en cas d'arbitrage sur place).
- L'organisateur peut s'inscrire à son propre tournoi.
- L'organisateur peut supprimer définitivement son tournoi (« Zone dangereuse » sur la page du
  tournoi) : les participants inscrits sont prévenus par email, les matchs en attente d'un résultat
  sont annulés, et les matchs déjà validés restent dans l'historique/le classement des joueurs
  concernés (seul le rattachement au tournoi disparaît).
- Un tournoi public ou privé qui a une date de fin et dont aucun match n'a été joué est supprimé
  automatiquement 3 mois après cette date (`delai_sans_match_mois`). L'organisateur et les joueurs
  inscrits sont prévenus par email. Un tournoi sans date de fin n'est pas supprimé tout seul.
- Rappels quotidiens automatiques aux joueurs ayant un match à jouer (job planifié, cf. section 10).
- Clôture automatique d'une poule dès que tous ses matchs sont terminés : le classement final est
  figé (départage : victoires, puis confrontation directe entre deux joueurs à égalité, puis
  différence de sets, puis différence de jeux), affiché sur la page du tournoi avec le vainqueur mis
  en avant, et envoyé par email à tous les joueurs de la poule et à l'organisateur. Alimente les
  trophées "victoire de poule" (1er) et "podium de poule" (top 3), cf. section 4.6.
- Phase finale d'un tournoi en poules, élimination directe par défaut. L'organisateur peut la
  changer tant que les poules ne sont pas terminées. Une fois toutes les poules terminées, les
  qualifiés jouent un tableau à élimination directe. Une poule de
  3 joueurs classés ou moins n'envoie que son 1er ; une poule de 4 ou 5 envoie ses 2 premiers.
  Les 1ers sont protégés (un 1er rencontre un 2e d'une autre poule, deux joueurs de la même poule
  ne se retrouvent pas avant la finale). Moins de deux qualifiés : pas de tableau. Sans cette
  option, le classement de chaque poule reste le résultat du tournoi.
- Page tournoi : liste des joueurs, tableau/poules, résultats.

### 4.5 Page d'accueil (Home)
- Palmarès et progression sur le sport favori.
- Calendrier des rencontres à venir.
- Classement global public + classement des tournois en cours.
- Carrousel manuel des 5 derniers matchs validés du site maximum, visible pour les visiteurs connectés et non connectés, avec date du match, navigation bornée, grille de compteurs à 3 colonnes avec carrousel seul sur la dernière ligne pleine largeur, et respect de `prefers-reduced-motion`.
- Sélecteur de sport avec changement de thème visuel associé.

### 4.6 Gamification — Trophées
- Paliers : défis (1, 5, 10, 20, 50, 100), victoires (1, 5→100), tournois créés (1, 5→100), participations à un tournoi (1, 5→100), défis longue distance (5, 10, 50, 100, 200, 500, 1000 km), victoires de poule (1, 5→100 — classé 1er au classement final d'une poule) et podiums de poule (1, 5→100 — classé dans les 3 premiers).

### 4.7 Administration
Prévu en v2. Les réglages existent déjà dans `admin_settings` ; il n'y a pas encore d'écran.
- Back-office de configuration (ex. nombre de défis simultanés par sport).
- Modération : blocage d'utilisateur avec message d'avertissement affiché.

### 4.8 Monétisation
- Bouton "Payer un café" (don libre) : **implémenté** via Ko-fi (0% de commission plateforme,
  contrairement à Buy Me a Coffee/Stripe envisagés initialement), lien dans le footer de toutes
  les pages. Une page `/mentions-legales` accompagne cette fonctionnalité (obligation légale liée
  à la publication d'un lien de paiement tiers).
- Google Ads affichée à 4 moments clés : création de défi, création de tournoi, saisie de score, validation de résultat. Prévu en v2.

### 4.9 Design
- Style sportif, moderne, épuré.
- Thématisation dynamique de l'UI selon le sport sélectionné (couleurs, iconographie).

### 4.10 Notifications par email
- Un email est envoyé à l'action pour les principaux événements du cycle de vie d'un défi, d'un
  match ou d'un tournoi : nouveau défi reçu, défi accepté / refusé / annulé (par l'émetteur tant
  qu'il est en attente, ou par l'un ou l'autre joueur une fois accepté et avant tout score), score
  proposé / validé / contesté, résultat saisi par l'organisateur, invitation à un tournoi.
- Distinct des emails d'authentification (Supabase Auth) : ceux-ci partent directement depuis le
  code applicatif via l'API Resend.
- Couvre aussi, depuis la mise en place du job planifié (cf. section 10), les mécanismes différés :
  refus auto d'un défi à 72h, relance puis validation auto d'un score, tirage automatique dépassé la
  date limite d'inscription, expiration des invitations de tournoi non traitées, rappel quotidien
  d'un match de tournoi à jouer.
- Communauté WhatsApp facultative (issue #285, 1.12.0) : consentement explicite (case décochée par
  défaut, à l'inscription email et dans la carte Notifications de `/profile`) ; le lien d'invitation
  est envoyé par email à l'activation et reste affiché sur le profil tant que l'option est cochée.
  Pas d'API Meta, pas d'ajout automatique à un groupe.

### 4.11 Contact et support
- Page `/contact` (lien dans le pied de page) permettant d'écrire à l'équipe
  (contact@openranking.fr) selon quatre types de demande :
  - **Signaler un bug** (joueurs connectés uniquement) : système d'exploitation, navigateur et page
    concernée pré-remplis automatiquement (modifiables), description avec captures d'écran jointes
    par sélection de fichier ou collage direct (3 max, redimensionnées avant envoi), message de
    remerciement en tête de formulaire.
  - **Feedback** (joueurs connectés uniquement) : retour libre, message de remerciement en tête.
  - **Demande de partenariat** (public) : prénom, nom, société, email, message.
  - **Autre** (public) : prénom, nom, email, message.
- Les types publics sont protégés contre le spam (champ piège invisible, délai minimal de
  soumission, quota de 5/h/IP) sans captcha tiers. L'IP est lue dans `x-vercel-forwarded-for` validé,
  avec échec fermé en production si cet en-tête de confiance manque ; le quota reste une Map
  best-effort par instance serverless. Les types connectés ont un quota distinct de 5/h/compte et
  l'expéditeur est identifié par sa session (prénom et nom, email Auth, lien vers son profil) — jamais
  par un champ du formulaire. L'email part avec un Reply-To sur l'adresse de l'expéditeur pour
  permettre une réponse directe.

---

## 5. Modèle de données (entités principales)

- **User** : id, nom, prénom, pseudo technique (jamais affiché), email, téléphone, whatsapp, facebook, contact_prefere, provider(s) OAuth, club, ancre géographique (club ou domicile), code postal, commune, latitude, longitude, licence, genre, is_deleted, deleted_at. Le code postal et les coordonnées ne sortent pas des RPC publiques. Le prénom, le nom, le genre et l'ancre sont exigés par l'application avant de quitter l'inscription ; ils restent nullables en base le temps de compléter le profil.
- **SportProfile** : user_id, sport, elo_rating, elo_history, club, licence, classement_federal.
- **Challenge** : challenger_id, opponent_id, sport, statut (pending/accepted/refused/expired/cancelled), date_creation, date_limite_reponse, score, distance_km, match_id.
- **Tournament** : id, nom, organisateur_id, type (privé/ouvert), format (poule/élimination), date_debut, date_fin, date_limite_inscription (optionnelle), max_participants, lien_invitation (secret exclu des SELECT navigateur, lu via RPC).
- **TournamentParticipant** : tournament_id, user_id, statut.
- **Match** : tournament_id (nullable si défi direct), joueur1_id, joueur2_id, score_propose, propose_par_id, vainqueur_id (déduit du score à la validation), abandon_par_id (renseigné si le match s'est terminé par abandon), statut (en_attente/validé_auto/validé/contre-proposition/litige/annulé), nb_rappels_envoyes, message_score (personnel, exclu des SELECT publics et lu via RPC par les participants).
- **Trophy** / **UserTrophy** : catalogue de trophées + trophées débloqués par utilisateur.
- **AdminSetting** : clé/valeur de configuration globale ou par sport.

---

## 6. Exigences non-fonctionnelles

- **Sécurité** : chiffrement des données sensibles au repos et en transit (TLS), conformité RGPD (le service traite des données personnelles d'utilisateurs européens), gestion des consentements, droit à l'oubli — **implémenté** via la suppression de compte en libre-service sur "Mon profil" (anonymisation + bannissement, cf. §4.1). **Sécurité par défaut** : l'autorisation est vérifiée côté serveur (jamais uniquement par la RLS), les fonctions `security definer` sont fermées à `anon` par défaut (`revoke ... from anon, public` + `est_appel_service_role()` pour le batch), les colonnes compétitives/sensibles sont protégées par triggers et privilèges de colonnes, les redirections `?next=` et les données interpolées dans les emails sont validées/échappées, et des en-têtes de sécurité (CSP, anti-clickjacking, HSTS) sont posés. Un premier audit a été consolidé dans `019_security_hardening.sql` (2026-08-30) ; l'audit du 2026-12-26 et sa revue indépendante ont abouti au durcissement 1.13.2 : clôture ELO atomique service-role, écritures transactionnelles, email Auth, binding des invitations, secrets par colonnes et moindre privilège (`20261226220000_securite_production_1_13_2.sql`). Le linter Supabase (Advisors) reste le contrôle à relancer après toute évolution de schéma/RLS/RPC. Détails et checklist : section « Sécurité » du README et « Sécurité par défaut » de AGENTS.md.
- **Performance** : temps de réponse < 300ms sur les pages clés, recalcul ELO asynchrone si besoin.
- **Scalabilité** : architecture permettant l'ajout futur d'autres sports sans refonte.
- **Visibilité (SEO)** : le site doit être découvrable et indexable par les moteurs de recherche — `robots.txt` et `sitemap.xml` générés, metadata et Open Graph propres à chaque page, URL canoniques, contenu public accessible sans compte. Seule la production est indexable ; préprod et previews sont en `noindex`. **Partiellement implémenté** (fondations techniques livrées, cf. §10).
- **Disponibilité** : cible 99.5% (site communautaire, pas de criticité vie/mort, mais dispo raisonnable attendue).
- **Hébergement** : privilégier une offre **gratuite** pour le MVP (ex. tiers gratuits Vercel/Supabase/Neon selon stack retenue) ; à défaut, **GCP** comme cible par défaut (Cloud Run, Cloud SQL).

---

## 7. Risques identifiés

| Risque | Impact | Mitigation |
|---|---|---|
| Opposition des fédérations sportives | Juridique/image | Positionnement clair comme complément ludique, pas de scraping non autorisé des classements fédéraux |
| Fraude sur saisie de score | Intégrité du classement | Double validation + arbitrage admin |
| RGPD (données sensibles : téléphone, géoloc) | Légal | Consentement explicite, minimisation des données affichées publiquement |
| Dépendance à Google Ads sur petit trafic initial | Financier | Ne pas construire le business plan sur ce seul revenu au démarrage |

---

## 8. Découpage en releases

### V1 — Tennis, publique (1.0.0, 2026-11-07)

Le site de production (`https://www.openranking.fr`) est la v1. Le périmètre livré est celui de la section 4 et du README (« Périmètre v1 ») : tennis uniquement, classement ELO public, défis, scores, tournois (poules, élimination directe, phase finale), profil, lieu, trophées, notifications, pages d'aide et de contact, dons Ko-fi, fondations SEO.

Les réglages (plafond de défis, délais) vivent dans la table `admin_settings`. Il n'y a pas d'écran d'administration, et le blocage d'un joueur n'est pas exposé : ces deux points sont en v2.

Déclarée publique le 2026-11-07 (Search Console, vérification DNS du domaine). Depuis 1.0.0, chaque livraison suit SemVer (`MAJOR.MINOR.PATCH`, compatibilité pour les joueurs déjà inscrits). V2 et V3 ci-dessous restent des générations de produit : les livrer n'impose pas à lui seul un passage en 2.0.0.

### V2
- **Back-office** : écran pour lire et modifier `admin_settings` (plafond de défis, délais de réponse, de validation, de sortie du classement).
- **Modération** : bloquer un joueur et lui afficher un message. Les colonnes `is_blocked` et `blocked_message` existent déjà et sont réservées au service-role ; aucun écran ne s'en sert.
- **Google Ads** aux quatre moments clés : création d'un défi, création d'un tournoi, saisie d'un score, validation d'un résultat (section 4.8). Le don Ko-fi est déjà en v1.
- **Badminton et ping-pong** : un ELO par sport, thématisation de l'interface selon le sport choisi.

### V3 / Vision long terme
- Récupération automatique du classement fédéral
- Sponsoring de tournois par des marques
- Extension à d'autres disciplines (padel, pétanque)

---

## 9. Décisions actées

1. ✅ Authentification WhatsApp abandonnée.
2. ✅ Logique de validation de score : rappels → validation auto, contre-proposition, ou mise en litige (match annulé, hors calcul ELO).
3. ✅ Sponsors + lots et nouvelles disciplines confirmés en V3.
4. ✅ Hébergement : gratuit si possible pour le MVP, sinon GCP par défaut.
5. ✅ ELO public, K-factor transparent, ELO initial dérivé du classement fédéral déclaré.
6. ✅ MVP limité au tennis uniquement.

## Point technique tranché

- ✅ Table de correspondance classement fédéral tennis (FFT, NC à -6) → ELO initial : barème indicatif implémenté dans `federal_ranking_elo_mapping` (22 paliers, NC=900 à -6=2200). À ajuster si besoin une fois des données réelles observées, mais fonctionnel pour le MVP.

## 11. Stack technique retenue

- **Frontend/Backend** : Next.js 15 (App Router, TypeScript)
- **Base de données & Auth** : Supabase (PostgreSQL, Auth OAuth Google/Facebook/X et email/mot de passe, Row Level Security)
- **Hébergement** : Vercel (offre gratuite) pour le MVP, bascule GCP Cloud Run possible si dépassement des quotas gratuits
- **Dépôt & CI** : GitHub + GitHub Actions (lint/tests/build sur chaque PR)
- **Déploiement continu** : intégration Git native de Vercel (`develop` → staging, `main` → production), indépendante de GitHub Actions

---

## 10. État d'avancement et prochaines étapes

Fait :
1. ✅ Architecture technique proposée et retenue (section 11).
2. ✅ MVP itération 1 développé (cf. README, section "Périmètre v1") : auth OAuth,
   profil + ELO initial, classement public, défis, validation de score, tournois en poule. Vérifié
   de bout en bout sur un projet Supabase réel (login Google → callback → création de profil →
   déclaration classement fédéral → ELO initial → apparition dans le classement).
3. ✅ Pipeline CI/CD en place : GitHub Actions (lint/test/build sur chaque PR vers `develop`/`main`)
   + déploiement continu automatique via l'intégration Git native Vercel.
4. ✅ Trophées et gamification (section 4.6) : barème complet (défis, victoires, tournois créés,
   participations, distance), attribution automatique après chaque action concernée, affichage sur
   le profil — livré en avance sur le plan V2 initial (section 8).
5. ✅ Authentification par email/mot de passe (section 4.1), en complément de l'OAuth
   Google/Facebook/X : inscription pseudo/email/mot de passe, confirmation d'adresse email
   obligatoire, politique de mot de passe moderne. Vérifiée de bout en bout sur le projet préprod
   réel (inscription, confirmation, connexion, rejets pseudo dupliqué/mot de passe faible/identifiants
   invalides).
6. ✅ Gestion complète des tournois (section 4.4) : mode élimination directe en plus du mode poule
   (génération de tableau), invitations (joueur déjà inscrit, email à un joueur non inscrit via
   jeton applicatif + mail Openranking et inscription normale, lien partageable régénérable), désinscription, verrouillage des inscriptions
   une fois le tableau/les poules publiés, date limite d'inscription optionnelle avec génération
   automatique du tirage une fois dépassée, auto-inscription de l'organisateur à son propre tournoi,
   saisie du résultat par l'organisateur sans validation à deux joueurs — livré en avance sur le plan
   V2 initial (section 8).
7. ✅ SMTP tiers (Resend) configuré sur les deux projets Supabase pour lever la limite de 2 emails
   d'authentification/heure du mailer par défaut — cf. README, section "Emails d'authentification
   (SMTP)".
8. ✅ Notifications par email applicatives (section 4.10) : nouveau défi, défi accepté/refusé, score
   proposé/validé/contesté, résultat saisi par l'organisateur, invitation à un tournoi — cf. README,
   section "Emails applicatifs (défis, matchs, tournois)". L'expéditeur reste
   `no-reply@openranking.fr`. Répondre à l'email d'un nouveau défi entre inscrits, ou à une
   notification de match de tournoi qui concerne l'adversaire, écrit à l'autre joueur.
9. ✅ Annulation d'un défi envoyé par le challenger, tant qu'il est encore en attente de réponse
   (section 4.3), avec notification email à l'adversaire. Une fois accepté, les deux joueurs
   peuvent annuler le match tant qu'aucun score n'est saisi, avec notification à l'autre.
10. ✅ Refonte des plafonds de défis (section 4.3) : suppression de la règle « premier défi accepté
    annule les autres », ajout d'un plafond indépendant sur les matchs en attente de résultat, et
    blocage d'une double invitation à la même personne. Vérifié en préprod.
11. ✅ Page "Défis" : indicateur % de victoires/défaites et historique des 5 derniers matchs
    (section 4.3), corrigeant au passage un défaut où un match perdu en tant qu'adversaire (défi
    reçu) ne s'affichait plus nulle part une fois terminé.
12. ✅ Refonte de la saisie de score (section 4.3) : format unique 2 sets gagnants avec validation
    d'un vrai score de tennis, vainqueur toujours déduit du score plutôt que présumé être celui qui
    saisit (un joueur peut désormais rapporter sa propre défaite), et gestion de l'abandon en cours
    de match. Messages d'erreur de saisie explicites plutôt qu'un exemple générique.
13. ✅ Page d'accueil : correction de l'affichage des noms réels sur les cartes "Mes défis" et
    "Prochaines rencontres" (repli silencieux sur "Joueur" auparavant), et réponse à un défi reçu en
    un clic directement depuis l'accueil.
14. ✅ Convention d'affichage des scores (section 4.3) : toujours du point de vue du vainqueur,
    identique pour tous les visiteurs, avec badge de résultat individuel V/D(a). Remplace une
    convention "Vous - Adversaire" introduite puis retirée la même semaine pour être plus confuse
    qu'utile. Appliqué à la page "Défis" et aux pages de tournoi (tableau, poules).
15. ✅ Saisie du score alignée sur la même convention (section 4.3) : "Qui a gagné ?" demandé avant
    le score, saisi vainqueur-perdant, revérifié contre le score effectivement entré.
16. ✅ Job planifié (Vercel Cron, quotidien) automatisant tous les mécanismes différés qui
    n'existaient jusqu'ici que comme fonctions sans appelant (sections 4.4/4.10) : refus auto d'un
    défi à 72h, relance puis validation auto d'un score en attente de réaction, génération auto du
    tirage de tournoi une fois la date limite d'inscription dépassée (indépendamment d'une visite
    organisateur), expiration des invitations de tournoi non traitées après cette même date, et
    rappel quotidien aux joueurs ayant un match de tournoi à jouer (celui-ci n'existait même pas en
    tant que fonction auparavant). Chaque nouvelle notification suit la convention email existante
    (section 4.10).
17. ✅ Page d'aide centralisée `/aide` (remplace `/comment-ca-marche`, lien "Aide" ajouté au bandeau) :
    calcul du classement ELO reformulé avec un exemple chiffré, tableau de correspondance classement
    fédéral / ELO de départ, défis, validation des scores, tournois, profil, notifications — chaque
    section a une ancre, la carte "Un classement transparent" de l'accueil renvoie directement vers
    la section ELO. Ancienne URL redirigée en permanence, pas de lien mort.
17. ✅ ELO de départ par défaut abaissé de 1200 à 1100 (≈ "30/4") quand le classement fédéral n'est
    pas communiqué (section 4.2), et création automatique du profil sportif (`sport_profiles`) dès
    l'inscription pour tout moyen de connexion (email/mot de passe ou OAuth) — corrige un défaut où
    un compte OAuth n'ayant jamais visité "Mon profil" restait sans ELO et ne pouvait pas faire
    valider de match. Classement fédéral désormais choisi dans une liste déroulante plutôt que saisi
    en texte libre, à l'inscription (nouveau) et depuis "Mon profil" (converti).
18. ✅ Positionnement "classement mixte" (section 4.2) : baseline du footer mise à jour, nouvelle
    section dédiée sur `/aide` (reformulée le même jour pour ne garder que la notion de mixité — pas
    de catégories séparées — sans référence au genre, et mettre en avant l'avantage concret : un
    vivier unique facilite la recherche d'un adversaire), résumé de l'encart ELO de l'accueil
    simplifié (formule et K-factor retirés du teaser, renvoyés vers `/aide#classement-elo`).
19. ✅ Formulaire d'inscription (`/signup`, section 4.1) aligné sur "Mon profil" : prénom, nom,
    téléphone, WhatsApp (case "même numéro"), pseudo Facebook, moyen de contact préféré et numéro de
    licence sont désormais saisissables dès la création du compte, en plus du classement fédéral déjà
    collecté — tous facultatifs, tous modifiables ensuite depuis "Mon profil". Auparavant, seuls
    pseudo/email/mot de passe/classement fédéral étaient demandés à l'inscription et tout le reste
    restait à saisir après coup.

20. ✅ Photo de profil (section 4.1) : reprise automatique du compte OAuth (Google, Facebook ou X) à la
    première connexion, upload + recadrage circulaire pour les autres comptes, resynchronisation
    possible depuis un autre tiers lié à tout moment ; stockage dans le bucket Supabase Storage
    `avatars`, image toujours redimensionnée à 512×512 avant enregistrement. Genre (Féminin/Masculin,
    obligatoire) et préférence de mixité ("mixtes ou non-mixtes" par défaut / "uniquement
    non-mixtes") ajoutés au profil et à `/signup` — appliqués aux défis (blocage strict, section 4.3)
    et aux tournois (choix mixte/masculin/féminin fixé à la création, section 4.4). Comptes existants
    rattrapés à "Masculin" en production (composition réelle connue du club à ce jour) et déduits du
    prénom pour les données de démonstration en préprod.

21. ✅ Fondations de référencement naturel : `robots.txt` et `sitemap.xml` générés par Next
    (le sitemap couvre les pages publiques, un lien par joueur et les tournois ouverts), gabarit de
    titre et description au niveau du layout, Open Graph/Twitter avec image de partage générée par
    `next/og`, URL canonique déclarée page par page, favicon et manifest. Seule la production est
    indexable (`VERCEL_ENV === "production"`) ; préprod et previews renvoient `noindex` et un
    `robots.txt` interdisant tout. Maillage interne corrigé dans la foulée : le nom d'un joueur est
    désormais un vrai lien vers sa fiche partout dans l'application (classement, accueil, tournois,
    défis) — ces pages n'étaient auparavant atteignables que par une carte affichée au survol, donc
    invisibles pour un moteur. Titres et descriptions propres à chaque page publique, `noindex` sur
    les pages réservées aux comptes connectés, données structurées sur les fiches joueur.
    Contenus et données structurées ensuite : titre public de l'accueil porteur de sens (c'était le
    mot « Bienvenue »), introduction explicative sur le classement, section « Questions fréquentes »
    ajoutée à `/aide`, et balisage schema.org sur l'ensemble du site (site, aide, classement, fiches
    joueur, tournois ouverts). La page « Mentions légales » documente désormais l'indexation
    publique des fiches joueur et les moyens de s'y opposer.
    Quatre pages éditoriales ajoutées ensuite (`/classement-elo-tennis`,
    `/equivalence-classement-fft-elo`, `/trouver-un-partenaire-de-tennis`,
    `/tournois-tennis-amateur`), liées depuis chaque page du site via un bloc de navigation en pied
    de page. Enfin, optimisation des Core Web Vitals : les photos de profil, stockées en 512×512 mais
    affichées entre 30 et 56 px, sont désormais redimensionnées et servies en format moderne
    (environ 60 Ko économisés par photo affichée), et les ressources statiques ont un cache
    explicite. Non retenu volontairement : la suppression du double appel d'authentification
    (middleware puis layout), dont le gain ne justifie pas le risque sur le chemin critique
    d'authentification.
22. ✅ Page de contact `/contact` (section 4.11) : signalement de bug et feedback pour les joueurs
    connectés (champs techniques pré-remplis, captures d'écran jointes), demande de partenariat et
    messages libres publics protégés contre le spam (honeypot, délai minimal, quota IP) — envoi par
    email à contact@openranking.fr avec Reply-To sur l'adresse de l'expéditeur.
23. ✅ Notifications du navigateur (téléphone et ordinateur) et icône d'écran d'accueil : les alertes déjà envoyées
    par email à un compte inscrit partent aussi en notification (défi, score, tournoi). L'ordinateur
    et Android activent les notifications dans l'onglet, sans installer le site. iPhone indique le geste
    Partager → Sur l'écran d'accueil, et n'autorise la notification qu'une fois l'icône ouverte depuis cet écran.
24. ✅ Lieu de jeu (section 4.1) : club de rattachement ou code postal du domicile, distance à vol
    d'oiseau dans le classement et recherche des joueurs dans un rayon. Pas d'API clubs : le catalogue
    est celui des joueurs, le point vient de la copie locale du référentiel des communes (geo.api.gouv.fr seulement tant que l'import n'est pas fait). Code postal et coordonnées
    privés. Mentions légales, aide et page « trouver un partenaire » décrivent cette donnée.

Connu, pas encore corrigé :
- Au moins un match antérieur au 2026-07-29 (avant l'introduction de l'ordre de stockage stable
  joueur1/joueur2) s'affiche encore avec un score incorrect — son `score_propose` a été écrit sous
  une convention différente et ne peut pas être réinterprété de façon fiable sans lire directement la
  ligne en base (`score_propose`/`joueur1_id`/`vainqueur_id`). Un correctif ponctuel par requête SQL
  manuelle est possible au cas par cas ; aucun correctif automatique en masse n'a été appliqué (risque
  de casser les lignes déjà correctes créées après le 2026-07-29).

Prochaines étapes (v2, cf. section 8 et README « V2 ») :
- Back-office graphique sur `admin_settings`.
- Modération : blocage d'un joueur avec message.
- Google Ads.
- Badminton et ping-pong, avec thématisation par sport.

### Environnement de validation local (2026-11-21)

La préprod utilise Supabase local avec Docker et Next.js local. La production reste sur
Supabase hébergé et Vercel. La CI reconstruit une stack temporaire avec données fictives,
vérifie Auth/RLS puis lint, tests et build. Les previews Vercel sont désactivées ; les
changements passent toujours par `develop` avant une promotion vers `main`. L'ancien projet
Supabase préprod est conservé en pause après validation, sans copie de ses données personnelles.
OAuth local se configure séparément ; email/mot de passe et boîte de réception Auth locale
permettent les tests sans email réel. Voir README « Installation locale ».

### Annuaire collaboratif des clubs — issue 240, version 1.8.0

Annuaire, recherche nom/ville/code postal et fiches publics. Fiches indexables en
production. Tout compte confirmé avec prénom et nom peut créer ou modifier une fiche,
sans appartenance au club requise. Nom et adresse issue du référentiel IGN/BAN exigés ;
liens, contacts publics, terrains par surface/couverture et bureau avec rattachement
facultatif aux joueurs. Publication immédiate, auteur/date visibles, 10 contributions
réussies par jour et par compte. Historique privé conservé 12 mois, restauration et
modération par l’opérateur avec l’IA, signalements enregistrés et notifiés à
contact@openranking.fr. Pas de suppression par les joueurs ni d’interface admin complète.

Évolution de la fiche club : bureau supprimé des parcours. Annuaire aligné sur le classement, avec effectifs Openranking, distance personnelle, terrains par surface et pictogramme de modification. Fiche détaillée organisée en installations et informations pratiques.

Annuaire clubs : tri alphabétique ou distance croissante, filtres combinés texte,
surface et rayon 10/25/50/100 km. Pagination 24 clubs après filtrage/tri global.
Éditeur organisé en cartes identité/adresse, installations, contacts et publication.

Référence UI : `docs/design-system.md` et page `/system-design` (non indexée),
avec exemples interactifs, privée en local authentifié. Les audits font l’objet
d’issues dédiées avec visualisation avant/après (audit initial : #264). La ville est sélectionnée
avant la rue ; suggestions par préfixe et code postal automatique. WhatsApp devient
une case utilisant le téléphone du club. Enregistrer reste gris jusqu’à confirmation.
Les colonnes Club/Distance portent les flèches de tri ascendant/descendant.

### Choix du club simplifié — issue 265, livraison 1.9.0

À l'inscription (email ou finalisation après OAuth) et dans le profil, rechercher
un club par nom ou ville. La liste intégrée au formulaire présente nom puis
commune/département, avec navigation clavier et cibles adaptées au mobile.
Un club absent peut être ajouté avec son nom et une ville sélectionnée, sans
connaître son code postal. Le CP n'est déterminé que s'il est unique ; l'adresse
exacte peut être complétée dans la fiche plus tard. Le centre de la commune
permet les distances approximatives dès l'ajout. Les fiches existantes précises
conservent leurs coordonnées, et les homonymes ne sont pas fusionnés. Le profil
confirme explicitement le nouveau rattachement.
La recherche rapproche également TC / T.C. / Tennis Club. Le passage à l'ajout
reprend le nom recherché dès le premier clic et conserve les corrections du
brouillon pendant les allers-retours.
Une ville reconnue dans la recherche suffit à proposer ses clubs en complément,
même si le nom du club comporte une faute. Les correspondances complètes restent
prioritaires ; le nom de la commune est reconnu entre limites de mots.

### Communauté WhatsApp — issue 285, livraison 1.12.0 (2026-12-26)
Opt-in explicite à la communauté WhatsApp (case décochée par défaut à /signup et dans la carte
Notifications de /profile). À l'activation, et à chaque /auth/callback tant que le tampon est null,
`envoyerInvitationCommunauteSiDue` (src/lib/whatsapp-communaute.ts) envoie le lien d'invitation par
email via Resend (fail-soft, clé d'idempotence). Le lien vient d'admin_settings
`lien_communaute_whatsapp`, normalisé (origine exacte chat.whatsapp.com, tracking retiré) et affiché
sur /profile uniquement si l'option est cochée. Le tampon `optin_whatsapp_invite_envoye_at`, protégé
par trg_protege_user, n'est posé qu'après un envoi réussi. Anonymisation du compte : opt-in remis à
false et tampon effacé. Pas d'API Meta (communautés non pilotables via l'API Cloud, groupes limités
à 8 participants) : le joueur rejoint en cliquant lui-même. /mentions-legales et /aide mis à jour
dans la même livraison. Phases 2 (groupes de tournois) et 3 (scores validés) restent à cadrer dans
l'issue #285.
