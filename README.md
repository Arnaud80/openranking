# Openranking — MVP (Tennis)

Application de classement ELO communautaire pour joueurs amateurs de tennis, avec défis directs
et tournois entre amis.

## Stack technique

- **Frontend/Backend** : Next.js 14 (App Router), TypeScript
- **Base de données & Auth** : Supabase (PostgreSQL + Auth OAuth Google/Facebook/X + Row Level Security)
- **Hébergement** : Vercel (offre gratuite, adaptée à Next.js) — bascule possible vers GCP Cloud Run
  si les quotas gratuits sont dépassés
- **CI** : GitHub Actions (lint/test/build sur chaque PR) — le déploiement est géré séparément par
  l'intégration Git native de Vercel
- **Tests** : Vitest

## Installation locale

```bash
npm install
cp .env.example .env.local
# Renseigner .env.local avec les clés de votre projet Supabase (dashboard > Project Settings > API)
npm run dev
```

## Base de données

Le schéma complet (tables, RLS, données de référence) est dans `supabase/schema.sql`. Il n'y a pas
encore de dossier `supabase/migrations/` — pour l'instant, le schéma s'applique manuellement en
collant son contenu dans l'éditeur SQL du dashboard Supabase (Supabase > SQL Editor). Migrer vers
`supabase db push` avec des fichiers de migration versionnés est une amélioration future.

## Stratégie de branches et environnements

| Branche | Environnement | Déploiement |
|---|---|---|
| `develop` | Staging (preview Vercel) | Automatique à chaque push, via l'intégration Git native de Vercel |
| `main` | Production | **Manuel** — auto-déploiement désactivé sur `main` (voir `vercel.json`), mise en prod via "Promote to Production" dans le dashboard Vercel |

Workflow recommandé pour chaque itération :
1. Créer une branche `feature/xxx` depuis `develop`
2. Ouvrir une Pull Request vers `develop` → déclenche `.github/workflows/ci.yml` (lint, tests, build)
3. Merge dans `develop` → Vercel déploie automatiquement l'environnement staging (et génère un
   déploiement preview pour toute PR ouverte, y compris `develop` → `main`)
4. Une fois validé, merge `develop` → `main` → grâce à `vercel.json` (`git.deploymentEnabled.main:
   false`), ce push ne déclenche **aucun** déploiement automatique
5. Tester le déploiement preview déjà généré à l'étape 3 pour cette PR (URL fournie par le bot
   Vercel dans les commentaires de la PR)
6. Une fois satisfait, promouvoir ce déploiement en production depuis le dashboard Vercel (bouton
   "Promote to Production" sur le déploiement), ou déployer manuellement avec `vercel --prod` en
   CLI si besoin d'un build frais

Le déploiement est géré par l'intégration Git native de Vercel (connecter le repo dans le dashboard
Vercel, avec `main` comme branche de production), pas par GitHub Actions — plus simple et sans
secret de déploiement à gérer. GitHub Actions ne sert qu'à la vérification (lint/test/build) avant
merge. L'auto-déploiement en production est désactivé via `vercel.json` (`git.deploymentEnabled.main:
false`), ce qui garde une étape de validation manuelle avant la mise en prod tout en restant
versionné dans le repo plutôt que dans un réglage du dashboard.

## Secrets à configurer

**GitHub Actions** (Settings > Secrets and variables > Actions du dépôt GitHub) — utilisés
uniquement pour que `npm run build` réussisse pendant la CI :
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

**Vercel** (Project Settings > Environment Variables, dans le dashboard Vercel) — les mêmes
variables, à renseigner pour les environnements Preview et Production.

Les migrations DB automatisées en CI/CD (`SUPABASE_DB_URL`) ne sont pas encore en place : le schéma
reste appliqué manuellement (cf. section Base de données ci-dessus).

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
