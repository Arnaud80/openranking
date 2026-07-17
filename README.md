# Openranking — MVP (Tennis)

Application de classement ELO communautaire pour joueurs amateurs de tennis, avec défis directs
et tournois entre amis.

## Stack technique

- **Frontend/Backend** : Next.js 14 (App Router), TypeScript
- **Base de données & Auth** : Supabase (PostgreSQL + Auth OAuth Google/Facebook/X et email/mot de passe + Row Level Security)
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

Le schéma complet (tables, RLS, données de référence) est dans `supabase/schema.sql`, appliqué
manuellement en collant son contenu dans l'éditeur SQL du dashboard Supabase (Supabase > SQL
Editor) — il n'y a pas encore de `supabase db push` automatisé. Le dossier `supabase/migrations/`
contient les évolutions incrémentales appliquées après coup sur une base déjà provisionnée (ex.
`002_gamification_trophies.sql`, `003_email_password_auth.sql`), à exécuter dans le même éditeur,
sur chaque environnement (préprod puis prod) une fois validées.

## Stratégie de branches et environnements

| Branche | Environnement | Déploiement |
|---|---|---|
| `develop` | Staging (preview Vercel) | Automatique à chaque push, via l'intégration Git native de Vercel |
| `main` | Production | Automatique à chaque push, via l'intégration Git native de Vercel |

Workflow recommandé pour chaque itération :
1. Créer une branche `feature/xxx` depuis `develop`
2. Ouvrir une Pull Request vers `develop` → déclenche `.github/workflows/ci.yml` (lint, tests, build)
3. Merge dans `develop` → Vercel déploie automatiquement l'environnement staging
4. Une fois validé, merge `develop` → `main` → Vercel déploie automatiquement en production

Le déploiement est géré par l'intégration Git native de Vercel (connecter le repo dans le dashboard
Vercel, avec `main` comme branche de production), pas par GitHub Actions — plus simple et sans
secret de déploiement à gérer. GitHub Actions ne sert qu'à la vérification (lint/test/build) avant
merge.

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

- Authentification Google/Facebook/X ou email/mot de passe via Supabase Auth (confirmation d'adresse
  email obligatoire pour cette dernière, politique de mot de passe 12+ caractères avec
  majuscule/minuscule/chiffre/caractère spécial)
- Profil utilisateur + déclaration du classement fédéral tennis (calcul de l'ELO initial)
- Classement ELO public avec K-factor transparent (page d'accueil)
- Défis directs (limite de 3 simultanés, annulation croisée, délai de 72h)
- Validation des scores avec logique rappels / contre-proposition / litige
- Tournois en mode poule (création, inscription, affichage des rencontres)
- Trophées et gamification (paliers défis/victoires/tournois créés/participations/distance,
  attribués automatiquement après chaque action concernée, affichés sur `/profile`)
- Back-office minimal via la table `admin_settings` (interface d'administration graphique prévue
  en itération suivante)

## Prochaines itérations prévues

- Interface d'administration graphique (actuellement configurable uniquement via la table `admin_settings`)
- Notifications (rappels de défis, rappels de validation de score)
- Mode élimination directe pour les tournois
- Monétisation (don "payer un café", Google Ads)
- Extension badminton / ping-pong (V2), sponsors et nouvelles disciplines (V3)
