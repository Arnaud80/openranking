# Issue 265 — choix du club à l’inscription et dans le profil

L’inscription email, la finalisation après OAuth et le profil utilisent le même
sélecteur. Recherche par nom/ville, suggestions accessibles et ajout par commune
sans demander le code postal. Livraison 1.9.0, PR vers `develop`.

## Comparaison visuelle

Captures réelles de la section « Lieu de jeu » à l’inscription, même recherche
« Démo », mêmes clubs de démonstration. La version avant provient du commit de
base de la branche, exécuté dans un dossier isolé. Seul l’indicateur de
développement de Next.js est masqué pour ne pas recouvrir les actions.

| Vue | Avant | Après |
| --- | --- | --- |
| Mobile, 390 px | ![Avant mobile](../design/issue-265/inscription-mobile-avant.png) | ![Après mobile](../design/issue-265/inscription-mobile-apres.png) |
| Ordinateur, 1280 px | ![Avant ordinateur](../design/issue-265/inscription-desktop-avant.png) | ![Après ordinateur](../design/issue-265/inscription-desktop-apres.png) |

## Vérifications réalisées

- Node 26.15.0 utilisé pour les contrôles ; contrôle de sécurité Node réussi.
- Lint, TypeScript, tests unitaires et build de production réussis.
- Snapshot reconstruit dans une stack Supabase Docker isolée, avec ses seeds.
- Migration appliquée depuis le snapshot précédent dans cette stack isolée ;
  tests SQL réussis sur le schéma migré et sur le snapshot reconstruit.
- `supabase/tests/lieu_club_ville.sql` vérifie, dans une transaction annulée :
  CP inconnu, recherche par ville et sans accents, visibilité dans l’annuaire,
  lieu du joueur, distances, quota, réutilisation d’une fiche précise, homonymes
  et droits d’exécution des fonctions.
- Cinq appels concurrents au même ajout donnent un club, une révision et un
  débit de quota. L’API anonyme refuse les RPC privées.
- Chrome : recherche nom/ville, cinq suggestions et avertissement de limitation,
  sélection explicite par flèches/Entrée, Échap, Tab sans sélection, focus sur le
  résumé, retours avec conservation des champs, erreur réseau puis Réessayer,
  ajout avec Paris sans CP, finalisation et changement du rattachement du profil
  seulement après confirmation.
- Inscription email réelle en local, capture Auth dans Mailpit, confirmation
  PKCE puis callback : les métadonnées sans CP produisent un lieu avec centre
  de commune et un club à CP null. Aucun email réel envoyé.
- Vues 360/390/430 px et interactions tactiles émulées : aucun débordement
  horizontal, saisie à 16 px. Captures avant/après à 390 et 1280 px.
- Démonstration du composant réel et de ses états disponible dans la page
  locale authentifiée `/system-design`.
- Comptes QA de cette issue anonymisés/bannis, clubs QA archivés ; les autres
  comptes et les données de démonstration sont conservés.

## Limites et suivi

L’émulation Chrome ne remplace pas un téléphone physique : le clavier virtuel
iOS/Android, le zoom de navigateur à 200 %, VoiceOver et TalkBack restent à
vérifier manuellement. Aucun résultat de conformité globale n’est revendiqué.
La distance reste approximative à la commune avant la complétion de l’adresse.

Le linter SQL local ne signale rien dans les nouvelles fonctions. Il relève
seulement des variables de boucle héritées inutilisées/masquées dans
`generate_tournament_matches` et `cloturer_poule_si_terminee`.

Le contrôle des composants signale plusieurs mises à jour disponibles, sans
mettre les dépendances à jour dans cette fonctionnalité. Node corrigé a été
utilisé depuis un répertoire temporaire, sans modifier l’installation système.
La production et ses migrations n’ont pas été touchées. La migration de cette
livraison devra accompagner sa future promotion en production.

## Compléter une fiche créée avec sa ville seulement

L’éditeur reçoit aussi la commune canonique du club, même en l’absence d’adresse
précise. La ville est préremplie et le champ Rue est immédiatement disponible.
Une adresse complète existante garde la priorité pour l’initialisation. Changer
la ville continue de réinitialiser rue et code postal.

Vérifié dans Chrome à 390 px avec un club QA Marseille sans adresse ni CP :
ville préremplie après ouverture et rechargement, rue active, recherche de rue
bornée au code 13055, puis réinitialisation de la rue au changement de ville.
TypeScript et lint passent. Le compte QA a été anonymisé/banni et son club archivé.

## Recherche puis ajout en un clic

Le bouton d'ajout empêche le blur du champ de replier la liste avant la fin du
clic, ce qui déplaçait la cible et imposait un second clic. La première ouverture
reprend le texte recherché dans le nom et y place le focus. Un nom corrigé reste
conservé lors d'un aller-retour ; une nouvelle recherche préremplit le nouveau nom.
Vérifié dans Chrome à la souris et au tactile émulé, avec et sans résultats.

La migration `20261212103000_recherche_clubs_alias.sql` ajoute une normalisation
réservée à la recherche pour TC / T.C. / Tennis Club. Les mots peuvent être saisis
dans un ordre différent ; le nom public et la clé d'identité ne changent pas.
Les variantes et la conservation des recherches en nom complet sont couvertes
par `supabase/tests/lieu_club_ville.sql`. TypeScript et lint passent.

## Faute dans le nom et ville reconnue

La migration `20261212110000_recherche_clubs_repli_ville.sql` complète les
correspondances de nom par un repli sur la commune présente dans la recherche.
« Tenni Club Marseille » propose donc les clubs de Marseille, même si « Tenni »
ne correspond pas au nom. Les correspondances de tous les mots restent devant
les simples correspondances de ville ; la limite de suggestions est conservée.
Le nom entier de la commune doit apparaître entre limites de mots : « Eu » ne
correspond pas à « bleu », et « Saint » seul ne désigne pas tous les Saint-*.
Ces cas et le classement sont couverts par le test SQL transactionnel.

## Erreur de rue périmée après une recherche réussie

Les erreurs de recherche de ville et de rue sont séparées de l'erreur générale
d'enregistrement et associées à leur champ. Une nouvelle saisie, une recherche
réussie ou la sélection efface l'ancienne erreur concernée. Une véritable erreur
de recherche reste annoncée près du champ ; un échec d'enregistrement reste une
erreur de soumission. Il n'existe pas de repli local pour les rues IGN.

Scénario Chrome contrôlé : réponse de recherche simulant une indisponibilité IGN,
puis réponse réussie et choix d'une rue. L'erreur initiale est affichée, puis
supprimée après réussite ; le code postal de la rue choisie est repris. Aucun
faux message d'échec ne demeure. TypeScript et lint passent ; compte QA nettoyé.
