# Changelog

Toutes les modifications notables d'Openranking sont documentées dans ce fichier.

Le format est basé sur [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/)
et le projet adhère au [SemVer](https://semver.org/lang/fr/) à partir de la
version 1.0.0. L'historique des versions 0.x (itérations précédant l'ouverture
publice) reste disponible dans l'historique Git.

## [Unreleased]

## [1.15.4] - 2026-12-28

### Corrigé

- Sept appels de sauvegarde `run(...)` des autosaves du profil sont explicitement
  marqués avec `void` ; les rejets restent interceptés et affichés sans changement
  de comportement.

### Ajouté

- Huit tests jsdom couvrent les succès et les erreurs des choix de genre, du select
  et des champs texte/coordonnées.
- Justifications documentées pour clore `javascript:S2189` en faux positif et les
  trois `javascript:S2871` en choix de tri acceptés dans SonarCloud.

## [1.15.3] - 2026-12-28

### Ajouté

- Neuf tests d'interaction React avec jsdom pour les lignes Sonar du survol
  joueur, de la sélection du classement, des suggestions et des labels de
  formulaires ; jsdom 31.3.0 est une dépendance de développement uniquement.
- Un test du chargement par défaut de `.env.local` dans le runner SQL, avec un
  espion sur `process.loadEnvFile` et sans exécution de base de données.

## [1.15.2] - 2026-12-27

### Corrigé

- Déclaration explicite de `sonar.sources` pour indexer les sources applicatives
  en plus des tests dans l’analyse SonarCloud.

## [1.15.1] - 2026-12-27

### Corrigé

- Déclaration des tests SonarCloud : répertoires dans `sonar.tests` et motifs
  dans `sonar.test.inclusions`, sans classifier les scripts SQL hors `supabase/tests/`.

## [1.15.0] - 2026-12-27

### Ajouté

- Analyse SonarCloud en CI avec quality gate bloquant, couverture Vitest/LCOV de
  tous les fichiers source applicatifs et exécution automatisée des tests SQL transactionnels.
- Runner local `npm run test:sql` avec garde-fous de cible, de transaction et de
  notifications, couvert par des tests unitaires.

### Sécurité

- L'analyse Sonar attendue échoue explicitement si `SONAR_TOKEN` est absent ;
  les PR de forks sont signalées sans recevoir de secret.

## [1.14.4] - 2026-12-27

### Corrigé

- Carte joueur : une erreur réseau n'empoisonne plus le cache et le survol
  suivant peut réussir.
- Sélection d'un adversaire utilisable au clavier, avec des labels de recherche
  explicitement associés aux champs et le lien du nom préservé.

### Sécurité

- Installation CI sans scripts de cycle de vie npm, permission `actions: write`
  limitée au job de notification et PATH système fixe pour le script Docker local.

## [1.14.2] - 2026-12-27

### Modifié

- Le bandeau « Rejoindre la communauté WhatsApp » est désormais compact et placé
  en haut de la page d'accueil, sur le modèle du bandeau de notifications.
- Ce bandeau ne s'affiche que pour les visiteurs qui n'ont pas encore rejoint la
  communauté.

## [1.14.1] - 2026-12-27

### Ajouté

- Publication du projet en open source : licence AGPL-3.0 et guide de
  contribution (`CONTRIBUTING.md`).

## [1.14.0] - 2026-12-27

### Ajouté

- Mesure d'audience Cloudflare Web Analytics en production, en complément de
  Vercel Analytics.

## [1.13.2] - 2026-12-26

### Sécurité

- Durcissement de la plateforme : les écritures sensibles (scores, classement
  ELO, profils) sont davantage contrôlées côté serveur.

## [1.13.1] - 2026-12-26

### Corrigé

- Formulaire de création de club : validation explicite par un bouton
  « Valider ce club » et réouverture pré-remplie lors d'une modification.

## [1.13.0] - 2026-12-26

### Ajouté

- Création de club contextuelle : le bouton de création n'apparaît en évidence
  que lorsque la recherche ne retourne aucun résultat.
- Encart rappelant que la création d'un club publie une fiche publique dans
  l'annuaire collaboratif.

## [1.12.0] - 2026-12-26

### Ajouté

- Communauté WhatsApp facultative, sur consentement explicite : case à
  l'inscription et dans le profil, invitation envoyée par email. Aucun ajout
  automatique à un groupe.

## [1.11.0] - 2026-12-19

### Modifié

- Le carrousel des derniers matchs occupe toute la largeur de la grille de
  statistiques de la page d'accueil.

## [1.10.0] - 2026-12-19

### Ajouté

- Carrousel des trois derniers matchs validés sur la page d'accueil (#262).

## [1.9.3] - 2026-12-19

### Sécurité

- Mise à jour de Vite corrigeant une vulnérabilité (avis GHSA-p4f5-76q4-ffq7).

## [1.9.2] - 2026-12-12

### Sécurité

- Mise à jour des clients Supabase et durcissement de la gestion des sessions.

## [1.9.1] - 2026-12-12

### Sécurité

- Durcissement des outils de développement et des workflows d'intégration
  continue (#259).

## [1.9.0] - 2026-12-12

### Modifié

- Choix du club simplifié à l'inscription et sur le profil : recherche avec
  suggestions et création guidée d'une fiche si le club est absent (#265).

## [1.8.0] - 2026-12-06

### Ajouté

- Annuaire collaboratif des clubs : fiches publiques consultables par tous,
  enrichissables par les joueurs connectés, avec recherche par nom et par
  distance (#240).

## [1.7.0] - 2026-11-27

### Modifié

- Le classement n'intègre les joueurs qu'après leur premier match validé.

### Ajouté

- Campagne de relance progressive pour accompagner les nouveaux inscrits vers
  leur premier match, et préférences de notification (email, notifications
  navigateur) dans le profil.

## [1.6.1] - 2026-11-25

### Sécurité

- Correctifs de sécurité : mise à jour de Next.js et de PostCSS.

## [1.6.0] - 2026-11-22

### Ajouté

- Surveillance quotidienne des mises à jour des dépendances et de la version de
  Node.js.

## [1.5.1] - 2026-11-21

### Modifié

- Environnement de développement : stack Supabase locale via Docker.

## [1.5.0] - 2026-11-17

### Modifié

- Les emails de score identifient leurs destinataires et les joueurs invités
  sont relancés.

## [1.4.0] - 2026-11-14

### Ajouté

- Recherche d'un joueur par prénom ou par nom dans les filtres du classement.

## [1.3.0] - 2026-11-13

### Modifié

- Le choix de l'adversaire d'un défi utilise le même classement filtré que la
  page d'accueil (national, rayon, ville ou club).

## [1.2.1] - 2026-11-13

### Corrigé

- L'inscription ne dépend plus d'un service externe de géocodage : les communes
  sont résolues depuis une copie locale.

## [1.2.0] - 2026-11-07

### Ajouté

- Réponse directe à l'autre joueur depuis les emails de défi et de match de
  tournoi.

## [1.1.0] - 2026-11-07

### Ajouté

- Mesure d'audience Vercel Analytics en production, sans cookie ni bandeau.

## [1.0.0] - 2026-11-07

### Ajouté

- Ouverture publique du service en version 1.0.0.
