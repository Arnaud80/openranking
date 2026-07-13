# Openranking — MVP (Tennis)

Application de classement ELO communautaire pour joueurs amateurs de tennis, avec défis directs
et tournois entre amis.

## Stack technique

- **Frontend/Backend** : Next.js 14 (App Router), TypeScript
- **Base de données & Auth** : Supabase (PostgreSQL + Auth OAuth Google/Facebook/X + Row Level Security)
- **Hébergement** : Vercel (offre gratuite, adaptée à Next.js) — bascule possible vers GCP Cloud Run
  si les quotas gratuits sont dépassés
- **CI/CD** : GitHub Actions
- **Tests** : Vitest

## Installation locale

```bash
npm install
cp .env.example .env.local
# Renseigner .env.local avec les clés de votre projet Supabase (dashboard > Project Settings > API)
npm run dev
```

## Base de données

Le schéma complet (tables, RLS, données de référence) est dans `supabase/schema.sql`.
Pour l'appliquer sur un projet Supabase :

```bash
supabase link --project-ref <votre-project-ref>
supabase db push
```

## Stratégie de branches et environnements

| Branche | Environnement | Déploiement |
|---|---|---|
| `develop` | Staging (preview Vercel) | Automatique à chaque push |
| `main` | Production | Automatique à chaque push, + migration DB Supabase |

Workflow recommandé pour chaque itération :
1. Créer une branche `feature/xxx` depuis `develop`
2. Ouvrir une Pull Request vers `develop` → déclenche `ci.yml` (lint, tests, build)
3. Merge dans `develop` → déploiement automatique en staging
4. Une fois validé, merge `develop` → `main` → déploiement production + migration DB

## Secrets GitHub Actions à configurer

Dans Settings > Secrets and variables > Actions du dépôt GitHub :

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `VERCEL_TOKEN` (créé depuis le dashboard Vercel)
- `SUPABASE_DB_URL` (chaîne de connexion Postgres du projet Supabase de production)

Il faudra également lier le projet à Vercel une première fois (`vercel link`) et committer le
fichier `.vercel/project.json` généré, ou configurer `VERCEL_ORG_ID` / `VERCEL_PROJECT_ID` en secrets
selon la méthode choisie.

## Périmètre de cette itération (Itération 1)

- Authentification Google/Facebook/X via Supabase Auth
- Profil utilisateur + déclaration du classement fédéral tennis (calcul de l'ELO initial)
- Classement ELO public avec K-factor transparent (page d'accueil)
- Défis directs (limite de 3 simultanés, annulation croisée, délai de 72h)
- Validation des scores avec logique rappels / contre-proposition / litige
- Tournois en mode poule (création, inscription, affichage des rencontres)
- Back-office minimal via la table `admin_settings` (interface d'administration graphique prévue
  en itération suivante)

## Prochaines itérations prévues

- Interface d'administration graphique (actuellement configurable uniquement via la table `admin_settings`)
- Notifications (rappels de défis, rappels de validation de score)
- Mode élimination directe pour les tournois
- Trophées et gamification
- Monétisation (don "payer un café", Google Ads)
- Extension badminton / ping-pong (V2), sponsors et nouvelles disciplines (V3)
