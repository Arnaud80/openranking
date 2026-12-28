# Architecture technique

Ce document décrit l'architecture interne d'Openranking pour les contributeurs
qui veulent comprendre le fonctionnement du projet avant de modifier du code.
Il complète [CONTRIBUTING.md](../CONTRIBUTING.md) (installation, conventions,
workflow) sans le remplacer.

La source de vérité pour la base de données est
[`supabase/schema.sql`](../supabase/schema.sql) ; les évolutions incrémentales
sont dans [`supabase/migrations/`](../supabase/migrations/). L'historique des
versions est dans [CHANGELOG.md](../CHANGELOG.md).

## 1. Vue d'ensemble

- **Frontend et backend** : Next.js 15 (App Router), TypeScript strict. Les
  pages sont des Server Components par défaut ; les interactions passent par
  des Server Actions déclarées inline dans `page.tsx` (pas de fichiers
  `actions.ts` séparés).
- **Base de données et authentification** : Supabase (PostgreSQL + Auth +
  Row Level Security).
- **Hébergement** : Vercel. La CI GitHub Actions (lint, tests, couverture LCOV,
  build, contrôle preprod et SonarCloud) tourne sur chaque PR avec
  `npm ci --ignore-scripts` ; le déploiement est assuré par l'intégration Git
  native de Vercel.
- **Tests** : Vitest pour les fonctions pures et les composants React avec
  jsdom, tests SQL transactionnels dans `supabase/tests/`, exécutés par
  `scripts/preprod-sql-tests.mjs`.

Dans l'audit quotidien, le cache npm est désactivé et `actions: write` est limité
au job `notify`, qui sauvegarde l'empreinte anti-doublon. Les décisions de tri
des alertes Sonar sont consignées dans [sonar-triage.md](sonar-triage.md).

Une règle d'organisation constante : **la logique métier vit dans `src/lib/`,
jamais inline dans les pages**. Les fonctions pures (moteur ELO, validation de
score, formats, dates) sont testées unitairement.

Le projet est mono-sport (tennis) dans cette itération, mais les profils
sportifs et le thème sont structurés pour un futur multi-sports.

Structure du dépôt :

```
src/
├── app/              # Pages Next.js (App Router) + Server Actions inline
├── components/       # Composants React réutilisés par plusieurs pages
├── lib/              # Logique métier, helpers, clients Supabase
│   ├── supabase/     # Les 4 clients (server, client, admin, public)
│   ├── elo.ts        # Moteur ELO (fonctions pures)
│   ├── score.ts      # Validation des scores de tennis (fonctions pures)
│   └── ...
supabase/
├── schema.sql        # Schéma complet (source de vérité)
├── migrations/       # Migrations incrémentales
└── tests/            # Tests SQL
scripts/              # Scripts utilitaires (QA, imports, vérifications)
docs/                 # Documentation (design system, architecture)
```

### Chaîne de mesure continue

- `vitest.config.ts` inclusionne tous les sources `src/` et `scripts/` dans la
  couverture V8, pas seulement les fichiers chargés par les tests. La transformation
  JSX automatique est propre à Vitest, car Next conserve `jsx: "preserve"`.
- `npm run test:coverage` écrit `coverage/lcov.info` ; `sonar-project.properties`
  le transmet à SonarCloud. Les seules exclusions de couverture sont les deux
  fichiers de configuration racine, jamais les pages applicatives. Les tests de
  composants utilisent l'environnement jsdom déclaré dans leur fichier de test.
- `npm run test:sql` découvre les fichiers SQL triés par points de code, préserve
  une transaction déjà bornée avec `rollback` terminal, ajoute `begin`/`rollback`
  si nécessaire et refuse les structures ambiguës ou tout `COMMIT`. La cible est
  strictement locale et le rôle est `supabase_admin`. L'exécution SQL est un
  contrôle d'intégration, pas une mesure de couverture PL/SQL.
- La CI attend le quality gate Sonar et échoue si `SONAR_TOKEN` manque sur un
  push ou une PR du même dépôt. Les forks sont signalés sans recevoir le secret.
  Autoscan doit être désactivé dans SonarCloud avant le premier scan de cette CI.

## 2. Clients Supabase et authentification

Quatre clients coexistent, **non interchangeables** :

| Client | Fichier | Usage |
|---|---|---|
| Serveur (cookies) | `src/lib/supabase/server.ts` | Server Components et Server Actions ; session de l'utilisateur via les cookies |
| Navigateur | `src/lib/supabase/client.ts` | Client Components (ex. formulaire de connexion) |
| Admin (service-role) | `src/lib/supabase/admin.ts` | Opérations serveur privilégiées qui contournent la RLS (clôture de match, administration) |
| Public (anonyme) | `src/lib/supabase/public.ts` | Lectures publiques hors session (sitemap, robots), sans cookies pour rester statiques |

Depuis Next.js 15, `cookies()` et `headers()` sont asynchrones :
`createClient()` côté serveur est `async`.

**Authentification** : OAuth (Google, Facebook, X) et email/mot de passe, via
Supabase Auth. Un trigger PostgreSQL (`handle_new_user`) crée automatiquement
la ligne `public.users` et le profil sportif à la première connexion — sans
lui, rien d'autre ne fonctionne. Les pages protégées redirigent vers
`/login?next=<chemin>` et un middleware impose la complétion du profil
(prénom, nom, genre, lieu de jeu) avant d'accéder au reste de l'application.

## 3. Moteur ELO

`src/lib/elo.ts` — fonctions pures, testées unitairement (`elo.test.ts`) :

- `expectedScore` : score attendu selon l'écart de cotes (formule ELO
  classique).
- `kFactorFor` : **K = 32** en dessous de 20 matchs joués, **K = 16** au-delà.
  Le facteur K est public et documenté pour les joueurs (page `/aide`).
- `computeNewRatings` : calcule les nouvelles cotes des deux joueurs.

L'ELO initial est déduit du classement fédéral déclaré via la table
`federal_ranking_elo_mapping` ; à défaut, la valeur par défaut est **1100**
(`ELO_INITIAL_PAR_DEFAUT`). Cette constante est dupliquée dans le trigger SQL
`handle_new_user` : toute modification doit être répercutée des deux côtés.

Chaque clôture de match écrit une ligne `elo_history` avec la cote avant
(`elo_avant`) et après : c'est ce qui permet d'afficher la progression d'un
joueur et la courbe de ses derniers matchs.

Le classement public est lu via la RPC `get_classement_tennis` (paginée, tri
par cote décroissante), qui exclut côté serveur les comptes supprimés et non
confirmés — un filtrage côté client fausserait la pagination.

## 4. Cycle de vie d'un score

`src/lib/score.ts` (validation, fonctions pures testées) et
`src/lib/matches.ts` (cycle de vie) :

1. **Saisie** : toutes les surfaces de saisie passent par le composant partagé
   `ScoreEntryForm` (validation de format, bulle d'aide, popup de
   confirmation). Formats supportés : 2 sets gagnants classiques, ou avec super
   tie-break en 3e set. Chaque set doit être un score de tennis légal
   (6-0 à 6-4, 7-5, 7-6), et un 3e set n'est possible que si les deux premiers
   sont partagés 1-1.
2. **Vainqueur dérivé du score** : jamais fourni par le client —
   `vainqueurScore` le recalcule côté serveur à partir du score stocké.
3. **Validation** : l'adversaire valide, contre-propose ou conteste. Passé un
   délai (72 h par défaut, réglable dans `admin_settings`), le batch quotidien
   envoie une relance puis valide automatiquement.
4. **Clôture** : `applyEloAndClose` appelle la RPC `close_match_with_elo`
   (service-role) qui écrit les deux profils, les deux historiques et le
   statut terminal **dans une seule transaction**, sous verrous, après avoir
   revérifié les acteurs et les anciennes cotes.
5. **Abandon** : une case dédiée inverse la logique — le vainqueur est alors
   l'autre joueur et le score suit un format assoupli.

**Invariants** : un match en `litige` n'atteint jamais le calcul ELO (il est
exclu, pas seulement mis en pause) ; les statuts terminaux (`valide`,
`valide_auto`, `annule`) sont immuables ; un proposant ne valide jamais son
propre score.

## 5. Tournois

`src/lib/tournaments.ts` et `src/lib/pools.ts` :

- **Deux formats** : poules (`poule`) ou élimination directe
  (`elimination_directe`), choisis à la création.
- **Inscriptions** : joueur déjà inscrit, invitation par email (jeton à usage
  unique), ou lien partageable régénérable. La mixité éventuelle est fixée à
  la création et vérifiée à chaque inscription.
- **Tirage** : la RPC `generate_tournament_matches` (security definer)
  génère les matchs et verrouille les inscriptions une fois le tableau publié.
- **Clôture des poules** : quand tous les matchs d'une poule sont terminaux,
  la RPC `cloturer_poule_si_terminee` calcule le classement final **côté SQL**
  (victoires, confrontation directe, différence de sets, différence de jeux) —
  jamais fourni par le client. Les trophées de poule sont attribués à cette
  occasion.
- **Phase finale** : une fois toutes les poules clôturées, les qualifiés
  alimentent un tableau à élimination directe au tirage déterministe (deux
  qualifiés d'une même poule placés dans des moitiés opposées).

## 6. Batchs planifiés

`src/lib/batch.ts`, déclenchés quotidiennement par Vercel Cron sur
`GET /api/cron` (protégé par un secret, échec fermé en production) :

| Batch | Rôle |
|---|---|
| `autoRefuseExpiredChallenges` | Expire les défis sans réponse passé le délai |
| `runScoreValidationBatch` | Relance puis valide automatiquement les scores en attente |
| `runMatchNonJoueBatch` | Relance les matchs jamais joués, puis les annule passé 30 jours |
| `runTournamentDrawBatch` | Génère les tirages des tournois dont la date limite est passée |
| `sendTournamentMatchReminders` | Rappel quotidien aux joueurs ayant un match de tournoi à jouer |
| `expireStaleTournamentInvites` | Expire les invitations de tournoi obsolètes |
| `expireStaleMatchProposals` | Expire les propositions de score obsolètes |
| `runPlayerRemindersBatch` | Campagnes de relance vers le premier match, puis rappel mensuel |
| `runTournoisVidesBatch` | Supprime les tournois sans match joué passé un délai |
| `runPoolClosureBatch` | Filet de sécurité pour la clôture des poules |

Règles de conception : **isolation par ligne** (un try/catch par élément — une
ligne défaillante ne doit jamais interrompre tout le run) et **mode `dryRun`**
(`?dryRun=1`) qui simule chaque écriture et chaque email sans rien muter. Un
email de rapport d'exécution est envoyé à l'adresse de contact du site après
chaque run réel.

Les notifications applicatives combinent email (API Resend, en échec douce :
une panne ne bloque jamais l'action métier) et notifications navigateur
(web push).

## 7. Modèle de données

Tables principales (détail complet : `supabase/schema.sql`) :

| Table | Rôle |
|---|---|
| `users` | Profil : identité, coordonnées, lieu de rattachement (club ou domicile) |
| `sport_profiles` | Cote ELO, facteur K, nombre de matchs — par joueur et par sport |
| `elo_history` | Historique des cotes (avant/après chaque match) |
| `matches` | Table unique pour tous les matchs : issus d'un défi, d'un tournoi ou déclarés directement |
| `challenges` | Démarches de défi entre joueurs |
| `tournaments`, `tournament_participants`, `tournament_pools` | Tournois, inscriptions, poules |
| `invitations`, `match_proposals` | Jetons d'invitation (défi, tournoi, score) pour les non-inscrits |
| `clubs` | Annuaire collaboratif des clubs |
| `trophies`, `user_trophies` | Catalogue et attribution des trophées |
| `admin_settings` | Seuils réglables (délais, plafonds) |
| `push_subscriptions` | Abonnements aux notifications navigateur |
| `federal_ranking_elo_mapping` | Correspondance classement fédéral → ELO initial |
| `communes_geo` | Copie locale des communes pour la résolution des lieux |

Points d'attention :

- `public.users` n'est **pas** lisible publiquement : les noms affichés
  passent par des RPC dédiées (`get_public_profiles`, `get_classement_tennis`).
- La suppression de compte est une **anonymisation** (+ bannissement), jamais
  un `DELETE` : les clés étrangères en cascade détruiraient l'historique des
  autres joueurs.
- `matches` est partagé par trois origines (défi, tournoi, déclaration
  directe) : les compteurs de matchs actifs filtrent sur `tournament_id`
  plutôt que sur `challenge_id`.

## 8. Sécurité — principes

La sécurité est **par défaut**, pas une passe finale. Les principes
(développés dans [CONTRIBUTING.md](../CONTRIBUTING.md)) :

1. **Autorisation côté serveur, toujours** : chaque Server Action vérifie
   `getUser()` et la participation à la ressource ; ne jamais faire confiance
   à un identifiant fourni par le client. La RLS est le dernier rempart,
   jamais le seul.
2. **RPC `security definer`** : `revoke`/`grant` explicites — jamais
   exécutables par `anon`, sauf lectures publiques légitimes (classement,
   profils publics).
3. **Colonnes sensibles** protégées par triggers `BEFORE UPDATE` et privilèges
   de colonnes (la RLS ne fait pas de granularité colonne).
4. **Redirections** depuis `?next=` validées par `cheminInterneSur()`
   (anti open-redirect).
5. **Données utilisateur dans les emails** échappées (`echapperHtml`).
6. **`/api/cron` échoue fermé** si son secret manque en production.

Pour signaler une faille : **ne pas ouvrir d'issue publique**, écrire à
contact@openranking.fr.
