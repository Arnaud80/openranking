# Design system Openranking

Référence de conception et d’implémentation, version 1 — 6 décembre 2026.
Page vivante : `/system-design`, uniquement en préprod locale avec connexion obligatoire.
Sur les déploiements hébergés, cette route renvoie 404. Source des styles : `src/app/globals.css`.
Ce document doit être lu avant chaque création ou modification d’interface,
à chaque session. Il est versionné dans le dépôt avec la page, ses composants et
ses styles ; toute évolution du référentiel doit être commitée avec son code.
`AGENTS.md` impose cette lecture aux sessions suivantes, sans dépendre du chat.

## Fondations

L’accueil et son classement constituent le langage visuel de référence : fond
clair, vert tennis, accent jaune réservé aux actions importantes, cartes blanches,
titres de page et sections suivant les classes existantes. Ne pas inventer une
nouvelle palette ou police pour un écran.

Couleurs : `--primary` #123f2b, `--accent` #d9e64e, `--bg` #f4f6f0,
`--primary-soft` #e7efe4, `--text` #16211b, `--text-2` #5b6a61.
`--card-border`, `--row-border`, `--btn-border` distinguent les séparateurs.
`--up` et `--down` sont sémantiques ; toujours accompagner leur couleur d’un texte.
`--text-3` est un token historique trop clair pour du petit texte actif : 2,80:1
sur le fond et 3,04:1 sur blanc. Employer `--text-2` pour les aides lisibles
(5,24:1 sur le fond). Les contrôles désactivés sont un cas distinct.

Typographie : un seul h1 `.page-title`, puis h2 `.section-title`, h3 pour les
sous-sections. `.eyebrow` annonce le contexte, `.text-note` porte les aides.
Utiliser la police héritée du layout ; pas de taille/couleur inline.
Espacements : grille de 4 px, avec 8/12/16 entre éléments proches, 24 entre cartes,
32 pour les grands ensembles. Réutiliser les classes de mise en page.

## Gabarits et contenu

Une page applicative utilise `.page.page--wide`, `.page-head`, puis des `.card`.
Les écrans d’authentification gardent leur gabarit étroit `.auth-page`, dans
une enveloppe `.page` ; ne pas dépendre du gabarit de compatibilité implicite.
Les notices utilisent `.page-notice`, les introductions `.card-intro`, et les
titres de carte `.card-section-title` / `.card-section-head`.
Une liste dense utilise `.ranking-card`, `.ranking-head`, `.ranking-cols` et
`.ranking-row`. Le nom mène au détail ; un pictogramme distinct permet l’édition.
La pagination conserve filtres et tri ; le filtre s’applique avant pagination.
Le tri est dans l’en-tête avec ↑/↓ et `aria-sort`, pas dans un sélecteur séparé.

## Actions et états

- Action principale : `.pill.pill--accent` (compacte), `.cta.cta--accent` (pleine largeur).
- Action secondaire / Annuler : `.pill.pill--outline`. Un lien navigue, un bouton agit.
- Édition : SVG sobre, libellé accessible et cible au moins 36 px ; viser 44 px au tactile.
- Inactif : véritable attribut `disabled`, aspect gris, curseur `not-allowed`.
- Les boutons hérités `.btn-primary` sont remplacés par ces variantes communes.
- Attente : `.pill--loading` et `.spinner` UNIQUEMENT pendant l’opération.
  Le curseur d’attente au repos est interdit. Désactiver les doubles soumissions.
- Succès/erreur : texte explicite et `role=status` / `role=alert` ; ne pas dépendre de la couleur.
- Respecter `prefers-reduced-motion`. Toute nouvelle animation doit avoir sa variante réduite.

## Formulaires

Les formulaires empilés utilisent `.form-stack` (espacement et contrôles partagés)
et éventuellement `.form-stack--compact` (440 px). Les labels séparés conservent
`htmlFor` / `id`. Utiliser `.form-errors` avec `role=alert` et `.form-success` avec
`role=status`. Les aides utilisent `.text-note` ; `.form-help` les rapproche du champ.
Chaque champ a un label visible. Regrouper les champs par intention dans des
cartes, sans mélange décoratif de styles. Marquer la minorité des champs :
« obligatoire » si seuls quelques champs le sont, « facultatif » dans un parcours
majoritairement obligatoire. Pas d’astérisque, pas de placeholder comme seul label.
Un champ manquant porte `aria-invalid` et `.field--manquant` ; une valeur incorrecte
reçoit une explication `.field-error`. Contrôle serveur obligatoire.

Les suggestions apparaissent après une pause de frappe, restent utilisables au
clavier (Tab/Entrée), ont un état de recherche et ne peuvent pas réutiliser une
réponse devenue obsolète. Dans le classement, le focus reste dans la combobox : flèches pour parcourir,
Entrée pour choisir, Échap pour fermer, Tab pour sortir. `aria-activedescendant`
référence l’option active, chaque option indique `aria-selected`, et un statut
annonce chargement, nombre de résultats et erreurs. Réinitialiser la sélection
lorsque la saisie ou les résultats changent ; ne pas valider une suggestion obsolète.
La sélection de la ville réinitialise rue et code postal.
Les rues sont filtrées par code commune, le code postal découle de la rue choisie.
Une case WhatsApp utilise le téléphone du club ; elle ne crée pas un second numéro.
La confirmation de publication conditionne l’activation du bouton d’enregistrement.

## Accessibilité et responsive

Focus visible pour toutes les actions. Une icône seule a un nom accessible ; les
icônes décoratives sont masquées aux technologies d’assistance. Garder les actions
et le contenu essentiel à 390 px, sans défilement horizontal du document. Ne pas
masquer le tri sur mobile. Les tableaux peuvent adapter leur disposition sans
perdre les libellés accessibles. Les aides ne sont pas uniquement des infobulles.
Contraste cible WCAG AA : 4,5:1 pour le texte courant, 3:1 pour le grand texte.
Référence : https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html.

## Vérification d’une évolution UI

Vérifier repos, focus, chargement, erreur, vide, désactivé et succès ; vue ordinateur
et vue mobile ; visiteur anonyme et connecté si les droits diffèrent. Comparer à
l’accueil et à la page `/system-design`, puis lancer les vérifications pertinentes.
Toute nouvelle variante doit être documentée ici et montrée dans la page de
référence. Éviter les surcharges CSS successives et extraire un composant partagé
lorsqu’un même comportement est réutilisé. Ne pas remanier les autres parcours
pendant une correction locale sans l’annoncer.

## Suivi des audits

Chaque audit doit donner lieu à une issue dédiée dans le projet GitHub, avec
périmètre, preuves, priorités et visualisation avant/après dans sa description.
Montrer une capture de l’interface actuelle et un rendu du même écran après
modification : maquette fidèle identifiée « après proposé » avant implémentation,
puis capture réelle après correction. Un diagramme textuel ne suffit pas.
Comparer mêmes écran, état, données et largeur (ordinateur et mobile si pertinent).
Les résultats d’audit ne figurent pas dans la page de référence.
Audit du 6 décembre 2026 : https://github.com/Arnaud80/openranking/issues/264.
L’inventaire technique est conservé dans `docs/ui-audit.json` ; ses signaux
ne constituent pas automatiquement des défauts.

## Suggestions de lieu — inscription et profil (issue 265)

Le composant `RechercheLieu` rend une combobox dans le flux du formulaire,
sans panneau fixe ni modale. `ClubLieuChamps` l'utilise pour chercher un club
par nom/ville ou sélectionner une commune. Le comportement est partagé avec
le même contrat clavier que les filtres du classement, sans modifier ceux-ci.

Champ de 48 px, saisie à 16 px sur mobile, lignes sur deux niveaux d'environ
64 px (hauteur extensible pour les noms longs). Cibles tactiles de 44 px au
minimum, rayons 10 px, carte de résumé 12 px et couleurs existantes. Nom sur
la première ligne ; commune et département sur la seconde. Pour des homonymes,
la rue ou le CP connu peut compléter la seconde ligne. Le petit texte utilise
`--text-2`. L'option active porte le fond `--primary-soft` et un contour vert.

Rechercher après deux caractères et une pause de frappe. Afficher cinq
suggestions au maximum avec un avertissement quand la liste est tronquée.
L'action de création est contextuelle (issue 292, section suivante) :
bouton primaire seulement sur recherche infructueuse, lien discret sinon.
Entrée choisit seulement l'option active, Tab ne valide rien. Le focus reste
dans la saisie lors du parcours des options et rejoint le récapitulatif après
sélection. Les réponses devenues obsolètes sont ignorées ; chargement, erreur,
absence de résultats et sélection ont des présentations distinctes.

L'ajout demande nom et ville, sans CP obligatoire. La commune choisie fournit
son code postal s'il est unique et son centre pour les distances approximatives.
Une adresse précise pourra être complétée dans la fiche. À l'inscription,
l'action principale reste celle du formulaire ; le profil attend une confirmation
explicite pour enregistrer son lieu. Préserver les saisies lors des retours.

Le passage de la recherche à l'ajout garde la liste stable jusqu'au clic, reprend
le nom recherché et place le focus dans « Nom du club ». Un brouillon corrigé
reste conservé au retour. Une nouvelle recherche remplace ce préremplissage.

Dans l'éditeur de club, les erreurs de recherche ville/rue sont liées à leur
champ et distinctes des erreurs de soumission. Effacer l'erreur de recherche
devenue obsolète lors d'une nouvelle saisie, d'une réussite ou d'une sélection.

## Création de club : action contextuelle et encart « fiche publique » (issue 292)

L'action de création d'un club n'apparaît en bouton primaire
(`.pill.pill--primary.lieu-ajout`) que lorsque la recherche ne retourne
aucun résultat, avec le message « Aucun club trouvé pour « X ». » (annoncé
via `role="status"`) et le libellé « Créer la fiche « X »… » — le clic ouvre
le formulaire pré-rempli, il ne crée rien instantanément. Dans tous les
autres cas (résultats, requête vide, erreur), un lien discret
`.btn-link.lieu-ajout` « Mon club n'est pas dans la liste… » reste
disponible. Composants concernés : `ClubLieuChamps` (inscription,
finalisation OAuth, profil via `ChoixLieu`) et `LieuTournoiChamps`
(assistant et édition de tournoi, avec pré-remplissage du nom depuis la
recherche). La règle vit dans `src/lib/creation-club-ux.ts` (pur, testé).

Le formulaire de création affiche l'encart `.encart-info` (composant
`EncartFichePublique`) : fond `--primary-soft`, bordure `--card-border`,
rayon 12 px, padding 16 px, titre 15 px en `--text` (classe
`.encart-info-titre`). Il explique que la création publie une fiche
PUBLIQUE dans l'annuaire collaboratif, visible de tous les joueurs,
enrichissable par la communauté, et précise quand elle est créée (prop
`quandCreationFiche` : « à la validation de votre inscription »,
« à l'enregistrement », « à la création du tournoi »). Illustré dans
`/system-design#suggestions`.

Les résumés distinguent le club existant (« Club choisi ») du nouveau club
(« Nouveau club » + ligne « Une fiche club publique de l'annuaire… sera
associée à ce club {quand} », formulée « associée » car
`assurer_club_joueur` rattache une fiche existante du même nom au lieu
d'en créer une). Après enregistrement sur le profil, le résumé gagne un
lien « Voir et compléter la fiche → » vers `/clubs/[id]` (`clubId` remonté
par `ecrireLieuDuJoueur`) ; la page `/tournaments/[id]` lie également la
fiche quand `tournaments.club_id` est renseigné. Sur l'inscription, la
fiche n'existant qu'au callback d'authentification, aucun lien n'est
affiché avant sa création (pas de lien cassé).

Correctif 1.13.1 (issue #295) : le formulaire de création ne se replie plus
automatiquement à la sélection de la ville. Un bouton `.pill.pill--primary.lieu-ajout`
« Valider ce club » replie le résumé ; tant que le nom ou la ville manque,
le champ concerné porte `.field--manquant` + `aria-invalid` (prop `manquant`
de `RechercheLieu`) et le repli n'a pas lieu. À la réouverture du formulaire
d'édition du profil avec un club enregistré, le formulaire s'ouvre directement
pré-rempli (nom + ville, `selectionInitiale`) et émet la saisie courante :
le bouton « Enregistrer mon club » de la carte persiste immédiatement, y
compris une modification du nom seul. L'encart `.encart-info` n'est affiché
que si la saisie diffère de l'initiale.

## Carrousel des derniers matchs — issue 262

Le composant `DerniersMatchsCarousel` présente jusqu'à cinq derniers matchs
validés à l'échelle du site, avec le score du vainqueur en premier, les deux
noms, la date du match et la mention d'abandon le cas échéant. L'accueil
utilise la variante compacte `compact` pour les visiteurs connectés et non
connectés. Les grilles `.stats-grid--quatre` et `.stats-grid--connecte` ont
trois colonnes à toutes les largeurs, y compris sous 900 px ; le carrousel
occupe `grid-column: 1 / -1` et reste seul sur la dernière ligne sur les trois
colonnes, y compris sur mobile. Le titre
visible est retiré de la tuile compacte pour limiter son encombrement ; le nom
accessible « Derniers matchs validés » est conservé. Les colonnes de la grille
utilisent `minmax(0, 1fr)` et les noms peuvent passer à la ligne pour éviter
tout débordement mobile. La variante par défaut reste la carte pleine largeur
illustrée dans le référentiel.

La navigation est manuelle et bornée : le bouton précédent n'apparaît que s'il
existe un match précédent, et le suivant seulement s'il existe un match
suivant. Dans la tuile compacte, le suivant est placé à gauche du contenu et
le précédent à droite, alignés en haut de la ligne du score. Les pictogrammes
sont également inversés : `←` pour « Match suivant » et `→` pour « Match précédent ».
Il n'y a ni
défilement automatique, ni bouton de pause, ni compteur `x/N`. La carte pleine
largeur propose aussi des pastilles ; la tuile compacte n'affiche que les
flèches applicables. Sur l'accueil, la tuile compacte devient une carte sur
toute la dernière ligne de la grille de 3 colonnes. Les boutons compacts ont un
cercle visuel de 24 px dans une zone tactile de 36 px. Les slides inactives sont
masquées et retirées de l'accessibilité. Sans résultat, le composant affiche
« Aucun match validé pour le moment » ; avec un seul résultat, aucune commande
de navigation n'est affichée.

La transition du track est désactivée avec `prefers-reduced-motion: reduce`.
Les deux variantes sont illustrées dans `/system-design#derniers-matchs` avec
des données de démonstration sans liens joueurs.
