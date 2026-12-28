# Contribuer à Openranking

Merci de ton intérêt pour Openranking ! Ce guide t'aide à configurer ton environnement de développement et à comprendre les conventions du projet.

## Licence

Openranking est distribué sous **GNU Affero General Public License v3.0 (AGPL-3.0)**. En contribuant, tu acceptes que tes contributions soient distribuées sous cette même licence. Lis le fichier [LICENSE](./LICENSE) pour les détails.

**En résumé** : si tu modifies Openranking et que tu le déploies comme service réseau (SaaS), tu dois publier le code source de ta version modifiée.

## Stack technique

- **Frontend/Backend** : Next.js 15 (App Router), TypeScript
- **Base de données & Auth** : Supabase (PostgreSQL + Auth + Row Level Security)
- **Hébergement** : Vercel
- **CI** : GitHub Actions (lint, tests, couverture, build, contrôle preprod et SonarCloud sur chaque PR)
- **Tests** : Vitest (fonctions pures et composants React avec jsdom) et tests SQL transactionnels

## Prérequis

- **Node.js 26** (voir `engines.node` dans `package.json`)
- **Docker** en fonctionnement (pour la stack Supabase locale)
- **Git**

## Installation locale

```bash
# 1. Cloner le repo
 git clone https://github.com/Arnaud80/openranking.git
 cd openranking

# 2. Installer les dépendances
npm ci

# 3. Démarrer la stack Supabase locale + charger le schéma et les seeds
npm run preprod:start

# 4. Lancer le serveur de dev
npm run dev
```

- **Site** : http://localhost:3000
- **Supabase Studio** : http://127.0.0.1:54323
- **Boîte mail Auth locale** : http://127.0.0.1:54324
- **API Supabase** : http://127.0.0.1:54321

### Commandes utiles

```bash
npm run preprod:check       # Vérifie API locale, RLS, inscription, connexion
npm run preprod:stop        # Arrête la stack (données conservées)
npm run preprod:reset -- --confirm-local-reset  # Reset la base locale + recharge les seeds
npm run build               # Build de production (ce que la CI exécute)
npm run lint                # Lint Next.js
npm test                    # Tous les tests Vitest
npm run test:coverage       # Tests + coverage/lcov.info (tous les fichiers source de src/ et scripts/)
npm run test:sql            # Tests SQL sur la stack locale, transactions annulées
npx vitest run src/lib/elo.test.ts   # Un seul fichier de test
npx vitest run -t "nom du test"       # Un seul test par son nom
```

### Configuration

Le script `preprod:start` génère automatiquement `.env.local` avec les clés locales. Pour la configuration hébergée (production), copie `.env.example` vers `.env.local` et remplis les valeurs depuis ton dashboard Supabase.

**Variables d'environnement importantes** (voir `.env.example` pour le détail) :

| Variable | Description |
|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | URL de ton projet Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clé anon Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé service-role (serveur uniquement, jamais exposée au client) |
| `SUPABASE_IMAGE_HOSTS` | Hôtes Supabase autorisés pour next/image (liste séparée par des virgules) |
| `RESEND_API_KEY` | Clé API Resend pour les emails transactionnels (optionnel en local) |
| `CRON_SECRET` | Secret pour sécuriser `/api/cron` (obligatoire en production) |

## Workflow de développement

### Branches

- `main` — production (déployée automatiquement sur Vercel)
- `develop` — branche d'intégration (préprod)
- `feature/xxx` — nouvelles fonctionnalités (créées depuis `develop`)
- `fix/xxx` — corrections de bugs (créées depuis `develop`)

### Pull Requests

1. Crée ta branche depuis `develop` : `git checkout -b feature/ma-feature develop`
2. Fais tes changements en suivant les conventions ci-dessous
3. Vérifie que tout passe : `npm run lint && npm test && npm run test:coverage && npm run test:sql && npm run build`
4. Pousse ta branche et ouvre une PR **vers `develop`** (jamais vers `main`)
5. La CI (lint, tests, couverture, build, contrôle preprod et SonarCloud) doit passer avant le merge

L'installation CI utilise `npm ci --ignore-scripts` : les scripts de cycle de vie
npm ne sont pas exécutés. Cette chaîne complète est à vérifier localement après
toute évolution des dépendances.

### Conventions de code

- **TypeScript strict** — pas de `any` implicite
- **Server Actions inline** dans `page.tsx` (pas de fichiers `actions.ts` séparés)
- **Logique métier dans `src/lib/`**, pas inline dans les pages
- **Tests unitaires** pour toute fonction pure (score, ELO, validation, etc.)
- **Sécurité par défaut** : toute autorisation vérifiée côté serveur, jamais confiance aveugle en un `id` fourni par le client

### Structure du projet

```
src/
├── app/              # Pages Next.js (App Router) + Server Actions inline
├── components/       # Composants React réutilisables
├── lib/              # Logique métier, helpers, clients Supabase
│   ├── supabase/     # Clients Supabase (server, client, admin, public)
│   ├── elo.ts        # Moteur ELO (fonctions pures)
│   ├── score.ts      # Validation des scores de tennis (fonctions pures)
│   └── ...
 supabase/
├── schema.sql        # Schéma complet (source de vérité)
├── migrations/       # Migrations incrémentales
├── seed_preprod.sql  # Données de démo pour la préprod locale
└── tests/            # Tests SQL
scripts/              # Scripts utilitaires (QA, import, etc.)
```

## Sécurité

Ce projet traite des données personnelles (profils joueurs, matchs, ELO). La sécurité est **par défaut**, pas une étape finale :

- **Toute autorisation est vérifiée côté serveur** — la RLS Postgres est le dernier rempart, jamais le seul
- **Les Server Actions vérifient `getUser()`** et que l'utilisateur agissant possède/participe à la ressource
- **Les fonctions `security definer`** ont des `revoke`/`grant` explicites — jamais exécutables par `anon` sauf lecture publique légitime
- **Les colonnes sensibles** sont protégées par des triggers `BEFORE UPDATE` + privilèges de colonnes
- **Les redirections** depuis `?next=` passent par `cheminInterneSur()` (anti open-redirect)
- **Les données utilisateur dans les emails** sont échappées avec `echapperHtml()`
- **`/api/cron` échoue fermé** (503) si `CRON_SECRET` manque en production

Si tu découvres une faille de sécurité, **ne ouvre pas d'issue publique**. Contacte directement le mainteneur à contact@openranking.fr.

## Tests

- **Tests unitaires** : Vitest (`npm test`).
- **Tests de composants** : ajouter `/** @vitest-environment jsdom */` en tête du
  fichier, monter le composant avec `createRoot` et `React.act`, puis interagir
  avec le DOM. Simuler `next/navigation`, `next/link` et les Server Actions aux
  frontières du test, sans remplacer le composant testé.
- **Couverture** : `npm run test:coverage` produit `coverage/lcov.info` pour tous les fichiers
  source de `src/` et `scripts/`, y compris ceux sans test ; seuls les tests et déclarations sont
  exclus. Le répertoire `coverage/` est ignoré par Git.
- **Tests SQL** : après `npm run preprod:start`, `npm run test:sql` exécute tous les fichiers de
  `supabase/tests/` avec `supabase_admin` et `ON_ERROR_STOP=1`. Le runner refuse les cibles non
  locales, les notifications réelles et les `COMMIT` ; chaque fichier est traité dans une
  transaction annulée. `SUPABASE_SQL_TEST_DATABASE` peut choisir une base jetable au nom validé
  sur le même conteneur local (`postgres` par défaut), jamais un projet hébergé.
- **CI** : lint + tests Vitest et SQL + couverture + build + contrôle preprod + SonarCloud.
  Les PR de forks affichent une analyse Sonar ignorée plutôt que de recevoir les secrets.

Avant de soumettre une PR, vérifie que :
```bash
npm run lint             # passe
npm test                 # passe
npm run test:coverage    # passe et produit le LCOV
npm run test:sql         # passe sur la stack locale
npm run build            # passe
```

## Documentation

- **README.md** — vue d'ensemble du projet
- **docs/architecture.md** — architecture technique (clients Supabase, moteur ELO, cycle de vie d'un score, tournois, batchs, modèle de données)
- **docs/design-system.md** — système de design (couleurs, composants, classes CSS)
- **CHANGELOG.md** — historique des versions
- **/aide** (dans l'app) — documentation utilisateur

## Questions ?

Ouvre une issue sur GitHub ou contacte contact@openranking.fr.
