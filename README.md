# Openranking — V1 (tennis)

Application de classement ELO communautaire et mixte (tous les joueurs classés ensemble, sans
catégorie séparée) pour joueurs amateurs de tennis, avec défis directs et tournois entre amis.

## Stack technique

- **Frontend/Backend** : Next.js 15 (App Router), TypeScript
- **Base de données & Auth** : Supabase (PostgreSQL + Auth OAuth Google/Facebook/X et email/mot de passe + Row Level Security)
- **Hébergement** : Vercel (offre gratuite, adaptée à Next.js) — bascule possible vers GCP Cloud Run
  si les quotas gratuits sont dépassés
- **CI** : GitHub Actions (lint/test/build sur chaque PR) — le déploiement est géré séparément par
  l'intégration Git native de Vercel
- **Tests** : Vitest

Le détail de l'architecture interne (clients Supabase, moteur ELO, cycle de vie
d'un score, tournois, batchs, modèle de données) est documenté dans
[docs/architecture.md](docs/architecture.md).

## Installation locale

Prérequis : Node.js 26 (comme la CI) et Docker en fonctionnement.

```bash
npm ci
npm run preprod:start
npm run dev
```

- Site : http://localhost:3000
- Supabase Studio : http://127.0.0.1:54323
- Boîte mail Auth locale (confirmations, récupération) : http://127.0.0.1:54324
- API : http://127.0.0.1:54321 ; PostgreSQL : port 54322

`preprod:start` conserve les volumes existants et génère `.env.local` avec les clés locales.
L'ancienne configuration est sauvegardée une seule fois dans `.env.before-local-preprod`
(ignorée par Git). Les clés Resend et Web Push sont vidées pour ne pas notifier de vrais joueurs.
Les emails Auth sont capturés localement, aucun SMTP externe n'est configuré.
Un premier démarrage télécharge les images Docker et charge le schéma et 18 joueurs de démonstration.
Aucune donnée personnelle de la production ou de l'ancienne préprod n'est copiée.

```bash
npm run preprod:check       # API locale, RLS, inscription, connexion et renouvellement des cookies SSR
npm run preprod:stop        # arrêt, données conservées dans Docker
npm run preprod:start       # reprise
# Efface seulement la base LOCALE et recharge les données de démonstration :
npm run preprod:reset -- --confirm-local-reset
```

Après un reset, les comptes de test doivent être recréés. Les joueurs de démonstration ne servent
pas à se connecter. Créer un compte par `/signup`, ouvrir le mail dans la boîte locale et confirmer,
ou utiliser `node scripts/preprod-temp-account.mjs create --pseudo Alice --sexe F`.
Les mots de passe temporaires restent dans `.tmp-accounts.json` (ignoré par Git).
Pour les parcours de lieu, le référentiel communes se charge avec
`node scripts/importer-communes-geo.mjs` ; sinon l'application utilise l'API géographique publique.
Les scripts de QA refusent maintenant toute cible hébergée.

### OAuth, emails et tâches planifiées en local

Email/mot de passe fonctionne sans configuration externe. Pour tester Google/Facebook/X,
pour Google, renseigner `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` et
`SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` dans `.env.local` (ignoré par Git), puis redémarrer
avec `npm run preprod:stop` et `npm run preprod:start`. Le script active Google dans une copie
temporaire du config ; le config versionné garde Google désactivé pour la CI sans secrets.
Pour Facebook/X, configurer les sections `auth.external` correspondantes, secrets par variables
d’environnement. Enregistrer auprès du fournisseur le callback
`http://127.0.0.1:54321/auth/v1/callback`. Les identifiants des projets hébergés ne sont pas
recopiés automatiquement. Sans cette configuration, les boutons OAuth ne peuvent pas aboutir.
Les instructions dashboard plus bas décrivent la production et l'ancienne préprod hébergée.
Les modèles Auth locaux peuvent être raccordés via `auth.email.template.<type>.content_path`
aux fichiers `supabase/email-templates/` ; les modèles production restent configurés chez Supabase.

Les emails applicatifs Resend ne partent pas en local (le formulaire de contact indique donc
un échec attendu). Web Push est désactivé. Le cron n'est pas automatique :
`curl 'http://localhost:3000/api/cron?dryRun=1'` vérifie son fonctionnement sans mutation.

## Base de données

`supabase/schema.sql` est le schéma complet actuel (tables, RLS, fonctions et références).
Le bootstrap local le charge avant `seed_preprod.sql` puis `seed_local.sql`.
Les deltas historiques `supabase/migrations/002_…` à `048_…` sont déjà consolidés dans ce snapshot :
`db.migrations.enabled = false` empêche de les rejouer sur une base neuve ou sur le snapshot.
Cette configuration est réservée au bootstrap LOCAL ; ne pas l'utiliser pour un push distant.

Pour un changement SQL, modifier le snapshot et ajouter la migration de production dans le même
changement. Vérifier la reconstruction locale avec `preprod:reset`, puis `preprod:check`.
La migration incrémentale reste à appliquer sur la production lors de la promotion de sa livraison.
La CI ne touche aucune base hébergée : elle reconstruit sa propre stack Docker éphémère.

## Sécurité

Next.js est épinglé en `15.5.29`. Un override npm limité à sa dépendance `postcss`
impose `8.5.31` pour corriger les avis de sécurité de la version `8.4.31` encore
déclarée par Next. Réexaminer cet override lors de la prochaine mise à jour de Next.

Vite est épinglé en `8.3.7` via un override npm, car `vitest` peut sinon résoudre une
version vulnérable de son serveur de développement (GHSA-p4f5-76q4-ffq7). Réexaminer
cet override lors de la prochaine mise à jour de Vitest ou de Vite.

La sécurité est **par défaut**, pas une étape finale. Modèle et règles à respecter pour tout
nouveau développement (cf. `supabase/migrations/019_security_hardening.sql`, audit du 2026-08-30) :

- **Toute autorisation est vérifiée côté serveur.** La RLS Postgres est le dernier rempart, jamais
  le seul : chaque Server Action vérifie `getUser()` et que l'utilisateur agissant est bien
  propriétaire/participant de la ressource (ne jamais faire confiance à un `id` fourni par le
  client). Les fonctions `src/lib` qui écrivent prennent l'`userId` de l'appelant et le revérifient.
- **Fonctions `security definer` : toujours `revoke execute ... from anon, public` puis
  accorder uniquement les rôles nécessaires.** Supabase accorde `EXECUTE` à `anon` **explicitement**
  (pas seulement via `PUBLIC`), donc révoquer de `public` seul ne suffit pas — c'était la faille
  critique corrigée par la migration 019. Les écritures navigateur passent par des RPC contrôlées ;
  la clôture ELO et les trophées sont réservées au service-role. Le batch est distingué de l'anonyme par
  `public.est_appel_service_role()` (claim JWT `role='service_role'`), **jamais** par le hasard d'un
  `auth.uid()` NULL.
- **Colonnes sensibles protégées par trigger et par privilèges, pas seulement par policy** : ELO/matchs joués
  (`sport_profiles`, avec `sport` et `user_id` immuables), statut validé/vainqueur (`matches`),
  suppression/blocage (`users`), tirage (`tournament_participants`) ne sont modifiables que par le
  circuit serveur dédié. `tournaments.lien_invitation` et `matches.message_score` ne sont pas dans
  les privilèges SELECT navigateur : leurs lectures autorisées passent par des RPC dédiées.
- **Redirections** : toute destination `?next=` passe par `cheminInterneSur()`
  (`src/lib/safe-redirect.ts`) — jamais de redirection vers une URL brute (open redirect).
- **Emails** : toute donnée utilisateur interpolée dans le HTML d'un email passe par
  `echapperHtml()` (`src/lib/email.ts`).
- **Après toute évolution de schéma/RLS/RPC**, relancer le linter de sécurité Supabase
  (`get_advisors type=security` via le MCP, ou l'onglet Advisors du dashboard) : aucune fonction
  d'écriture ne doit apparaître comme exécutable par `anon`.
- **Protection contre les mots de passe compromis** (HaveIBeenPwned) : à activer dans le dashboard
  Supabase (Authentication > Policies > Leaked password protection) — signalé par l'advisor.

### Durcissement 1.13.2

La migration `supabase/migrations/20261226220000_securite_production_1_13_2.sql`, reproduite à la fin
de `supabase/schema.sql`, consolide ce modèle :

- **Clôture atomique** : `close_match_with_elo`, exécutable uniquement par le service-role, revérifie
  acteur, participants, score, délai et anciennes cotes sous verrous ; les deux profils, les deux
  historiques et le statut terminal sont écrits dans une transaction. Les statuts terminaux sont
  immuables et un proposant ne peut pas valider son propre score. Les courses ELO sont reprises avec
  de nouvelles lectures, au maximum trois tentatives.
- **Identité Auth** : `auth.users.email` est la source de vérité, synchronisée vers `public.users.email`
  par trigger ; cette copie n'est plus modifiable directement et les claims d'invitation comparent
  l'email Auth. Un changement de mot de passe exige le mot de passe actuel, ou une connexion OAuth de
  moins de 24 h pour l'ajout d'un premier mot de passe.
- **Écritures transactionnelles** : défis, inscriptions, invitations et propositions de match revérifient
  acteur, plafond, capacité, mixité et binding invitation→ressource dans PostgreSQL. Les privilèges
  tables larges ont été retirés ; seules quelques colonnes nécessaires restent accessibles, avec triggers.
- **Secrets et données personnelles** : jeton des tournois privés, messages de score et lien WhatsApp
  ne sont plus lisibles par une requête Data API large. Les endpoints push sont normalisés et limités à
  leurs fournisseurs, avec dix appareils maximum par joueur.
- **Contact** : quotas distincts de 5/h/IP et 5/h/compte. L'IP vient de `x-vercel-forwarded-for` validé ;
  en production, son absence échoue fermé. La Map reste best-effort par instance serverless, en plus du
  honeypot, du délai minimal et de la validation serveur.

`supabase/tests/securite_production_1_13_2.sql` couvre ces autorisations, les rollbacks, les faux jetons,
les colonnes secrètes et les courses. Les tests historiques `club-filtres.sql`, `lieu_club_ville.sql` et
`player-reminders.sql` restent à exécuter après toute évolution du snapshot.

## Emails d'authentification (SMTP)

Le service d'email intégré de Supabase (offre gratuite) est limité à 2 emails d'authentification
par heure (inscriptions, réinitialisations de mot de passe et magic links confondus) — largement
insuffisant en usage réel. Un SMTP tiers (Resend) est donc configuré à la place, **sur les deux
projets Supabase** (le projet preprod/dev partagé et le projet production séparé) — cette
configuration se fait uniquement dans les dashboards, rien dans le code ou les fichiers `.env` n'y
fait référence.

**DNS (OVH)** — un sous-domaine dédié `send.openranking.fr` est utilisé pour l'envoi, séparé de la
racine `openranking.fr` (qui reste sur Google Workspace pour la réception/envoi des emails
classiques, sans conflit) :

| Subdomain | Type | Target |
|---|---|---|
| `send` | MX | `10 feedback-smtp.eu-west-1.amazonses.com.` |
| `send` | TXT | `v=spf1 include:amazonses.com ~all` |
| `resend._domainkey` | TXT | clé publique DKIM fournie par Resend (placée à la racine, pas sous `send`) |
| `_dmarc` | TXT | `v=DMARC1; p=none;` (optionnel, policy monitoring) |

**Resend** — domaine `openranking.fr` vérifié, clé API scopée en "Sending access" uniquement
(pas "Full access") et restreinte à ce domaine.

**Supabase** — Dashboard > Project Settings > Authentication > SMTP Settings, sur chaque projet :
- Host `smtp.resend.com`, Port `587`, User `resend`, Password = clé API Resend
- Sender email `no-reply@openranking.fr` (ou équivalent `@openranking.fr`), Sender name `OpenRanking`

**Templates des emails d'auth** (confirmation d'inscription, reset mot de passe, magic link,
changement d'email) — Dashboard > Authentication > Email Templates, **sur chaque projet**. Le
SMTP ci-dessus n'envoie que ce que ces gabarits produisent : sans les personnaliser, le destinataire
reçoit le mail anglais par défaut de Supabase, visuellement décalé des notifications applicatives
(`src/lib/email.ts`). Les HTML à coller (même palette vert `#1c3d2e`, même bouton CTA) sont dans
`supabase/email-templates/` :

| Template dashboard | Sujet | Fichier |
|---|---|---|
| Confirm signup | Confirmez votre compte Openranking | `confirmation.html` |
| Reset password | Réinitialiser votre mot de passe Openranking | `recovery.html` |
| Magic Link | Connexion à Openranking | `magic_link.html` |
| Change Email Address | Confirmez votre nouvelle adresse Openranking | `email_change.html` |

Ne pas modifier `{{ .ConfirmationURL }}` : c'est le lien signé généré par Supabase (il reprend
déjà `emailRedirectTo`, donc un inscrit via invitation atterrit sur `/i/[token]?confirme=1`).

## Connexion Facebook (OAuth)

Comme pour le SMTP ci-dessus, entièrement configuré dans les dashboards — rien dans le code ou les
fichiers `.env`. **Une seule app Facebook sert les deux projets Supabase.**

**developers.facebook.com** :
1. "My Apps" → "Create App" → renseigner les infos de base.
2. "Add Products to Your App" → **Facebook Login** → Setup → Settings (pas le Quickstart).
3. "Valid OAuth Redirect URIs" : ajouter les callbacks de tes projets —
   `https://<ton-project-ref>.supabase.co/auth/v1/callback` (remplace `<ton-project-ref>` par le ref
   de chaque projet Supabase, visible dans le dashboard > Project Settings > API).
4. "Use Cases" → "Authentication and Account Creation" → vérifier que `public_profile` et `email`
   sont "Ready for testing" (`email` est indispensable, sinon Supabase ne reçoit pas d'adresse et
   l'auth échoue).
5. "Settings > Basic" : icône, catégorie, **Privacy Policy URL** = `https://openranking.fr/mentions-legales`
   (et Data Deletion Instructions URL si demandée — même page, elle documente déjà la suppression
   de compte en libre-service).
6. Récupérer App ID / App Secret, puis passer l'app en **Live**.

**Sur chaque projet Supabase** (préprod d'abord, puis prod une fois validé) : Dashboard >
Authentication > Providers > Facebook, activer, coller le même App ID / App Secret.

Côté code, `src/components/auth-oauth.tsx` décide quels boutons sont affichés. Facebook reste
masqué en production tant que `facebookArriveBientot` est vrai (cf. AGENTS.md).

## Connexion X (OAuth 2.0)

Même posture que Facebook : rien dans le code ni dans `.env`. **Une seule app X sert les deux
projets Supabase.** Le fournisseur à activer est **X / Twitter (OAuth 2.0)**, pas l'ancien
Twitter (OAuth 1.0a). Le client envoie `provider: "x"`.

**developer.x.com** :
1. Créer un projet et une app.
2. User authentication settings → activer **Request email from users** (sans email, Supabase
   refuse la connexion), type **Web App**.
3. Callback URL : `https://<ton-project-ref>.supabase.co/auth/v1/callback` (remplace `<ton-project-ref>`
   par le ref de chaque projet Supabase).
4. Website URL : `https://openranking.fr`. Privacy policy et terms :
   `https://openranking.fr/mentions-legales`.
5. Keys and tokens → copier le **Client ID** OAuth 2.0 et régénérer le **Client Secret**.

**Sur chaque projet Supabase** (préprod d'abord, puis prod une fois validé) : Authentication →
Providers → X / Twitter (OAuth 2.0), activer, coller le Client ID et le Client Secret. La migration
`041_avatar_source_x.sql` doit être appliquée sur le même projet pour que la photo X puisse être
enregistrée (`avatar_source = 'x'`).

## Emails applicatifs (défis, matchs, tournois)

Distinct du SMTP ci-dessus : les notifications par email sur les défis/matchs/tournois (nouveau
défi, défi accepté/refusé/annulé, score proposé/validé/contesté, résultat saisi par l'organisateur,
invitation à un tournoi) sont envoyées par le code applicatif lui-même (`src/lib/email.ts`), via un
appel direct à l'API Resend — pas via Supabase Auth. Nécessite la variable d'env `RESEND_API_KEY`
(voir `.env.example`), qui peut être la même clé API Resend que celle utilisée comme mot de passe
SMTP ci-dessus (même domaine `openranking.fr`, même scope "Sending access") ou une clé dédiée
séparée. Sans cette variable, ces emails sont simplement loggés au lieu d'être envoyés — pratique en
dev local, mais à bien renseigner sur Vercel (Preview **et** Production, cf. note sur le scope des
variables d'env plus bas) pour qu'ils partent réellement en préprod/prod. L'expéditeur reste
`no-reply@openranking.fr`. Répondre à l'email d'un nouveau défi entre inscrits, ou à une
notification de match de tournoi qui concerne l'adversaire (rappel pour jouer, score saisi,
contre-proposition, validation, litige, rappel de validation), écrit à l'autre joueur : son email
de connexion est l'adresse de réponse.

Les mêmes alertes, pour un compte déjà inscrit, partent aussi en notification du
navigateur — ordinateur ou téléphone — si le joueur l'a activée (`VAPID_PUBLIC_KEY` et
`VAPID_PRIVATE_KEY`, voir `.env.example`). Sur ordinateur, le bandeau et la carte
« Notifications » du profil proposent l'activation sans installer le site. Le téléphone
peut en plus ajouter Openranking à l'écran d'accueil (Android : bouton « Installer » ;
iPhone : Partager, puis « Sur l'écran d'accueil »). Sur iPhone, la notification ne
fonctionne qu'une fois l'icône ouverte depuis l'écran d'accueil.

## Batchs planifiés (Vercel Cron)

`vercel.json` épingle les fonctions à Dublin (`dub1`, à côté de la base en Irlande ; le plan gratuit n'en autorise qu'une) et déclare un Cron Job Vercel quotidien (`0 3 * * *`) qui appelle `GET /api/cron`
(`src/app/api/cron/route.ts`), lequel exécute `runAllBatches()` (`src/lib/batch.ts`) : refus
automatique des défis expirés (72h sans réponse), relance puis validation automatique des scores en
attente de réaction, génération automatique du tirage des tournois dont la date limite d'inscription
est dépassée, expiration des invitations de tournoi non traitées, rappel quotidien aux joueurs
ayant un match de tournoi à jouer, clôture des poules dont tous les matchs sont terminés (filet
de sécurité de la clôture en temps réel effectuée à la validation du dernier score), email aux
campagnes de premier match et rappels mensuels des joueurs classés, et suppression des
tournois sans match joué 3 mois après leur date de fin — cf. AGENTS.md,
section "Scheduled batches", pour le détail de chaque fonction. Protégé par la variable d'env `CRON_SECRET` (voir `.env.example` et section
"Secrets à configurer" ci-dessous) : Vercel Cron l'envoie automatiquement en
`Authorization: Bearer <CRON_SECRET>`, et la route la vérifie elle-même. Sans cette variable, la
route reste appelable par n'importe qui — à définir avant de compter dessus en production.

Pour tester un déclenchement manuel (préprod ou prod) sans toucher aux vraies données ni spammer de
vrais utilisateurs, ajouter `?dryRun=1` à l'URL (`GET /api/cron?dryRun=1`) : les six batches
tournent normalement (lectures, décisions) mais aucune écriture ni aucun email réel n'a lieu, tout
est loggé à la place (`[batch:dry-run]` / `[email:dry-run]`, visibles dans les logs Vercel). Vercel
Cron lui-même n'utilise jamais ce paramètre, l'exécution planifiée quotidienne reste donc toujours
réelle.

En exécution réelle uniquement (jamais en dry-run), un rapport récapitulatif (une ligne par batch,
succès avec le détail des compteurs ou échec avec le message d'erreur) est envoyé à
`contact@openranking.fr` une fois les traitements terminés, qu’ils aient réussi ou non. Le rapport détaille les relances de premier match, fins de campagne, rappels mensuels, envois par canal, suspensions, canaux ignorés et échecs. Il indique aussi les nouveaux comptes créés la veille, confirmés ou non, de minuit à minuit en Europe/Paris ; une erreur de comptage reste signalée comme indisponible.

Les URLs Vercel Preview sont protégées par le Deployment Protection
(SSO) — un appel direct (curl, script) sans session Vercel se heurte à l'écran de connexion avant
même d'atteindre l'app. Pour tester manuellement malgré ça, générer un secret "Protection Bypass for
Automation" (Project Settings > Deployment Protection sur Vercel) et le passer en en-tête
`x-vercel-protection-bypass`, en plus du `CRON_SECRET` :

```bash
curl -s \
  -H "x-vercel-protection-bypass: <VERCEL_AUTOMATION_BYPASS_SECRET>" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  "https://<ton-url-preview>/api/cron?dryRun=1"
```

Même chose sur la production (`www.openranking.fr` — pas `openranking.fr`, qui redirige vers `www`
en 308 et fait perdre les en-têtes de la requête ; pas de Deployment Protection sur `www` non plus
mais le secret ne gêne pas), en gardant `dryRun=1` tant qu'on veut rester sans effet réel :

```bash
curl -s \
  -H "x-vercel-protection-bypass: <VERCEL_AUTOMATION_BYPASS_SECRET>" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  "https://www.openranking.fr/api/cron?dryRun=1"
```

Retirer `?dryRun=1` (ou le passer à `dryRun=0`/l'omettre) déclenche une exécution réelle — à ne faire
qu'une fois le comportement vérifié en dry-run.

## Stratégie de branches et environnements

| Branche | Environnement | Déploiement |
|---|---|---|
| `develop` | Préprod locale | `npm run preprod:start` puis `npm run dev` |
| `main` | Production | Automatique à chaque push, via l'intégration Git native de Vercel |

Workflow recommandé pour chaque itération :
1. Créer une branche `feature/xxx` depuis `develop`
2. Ouvrir une Pull Request vers `develop` → déclenche `.github/workflows/ci.yml` (lint, tests, build)
3. Merge dans `develop` → valider sur la préprod locale
4. Une fois validé, merge `develop` → `main` → Vercel déploie automatiquement en production

Le déploiement est géré par l'intégration Git native de Vercel (connecter le repo dans le dashboard
Vercel, avec `main` comme branche de production), pas par GitHub Actions — plus simple et sans
secret de déploiement à gérer. GitHub Actions ne sert qu'à la vérification (lint/test/build) avant
merge. Les previews Git Vercel sont désactivées ; seule `main` se déploie.

## Numéros de version

Depuis la 1.0.0 (site public, 2026-11-07), chaque livraison suit SemVer : `MAJOR.MINOR.PATCH`.
Le numéro dans le pied de page vient de `package.json`. On le monte dans la même livraison que
le changement, à partir de la version déjà sur `develop`.

- **Correctif** — le comportement prévu est rétabli. Pas de possibilité nouvelle. Exemple : 1.3.0 → 1.3.1.
- **Mineure** — fonction nouvelle, les parcours déjà en place continuent de marcher. Une migration qui ajoute une colonne ou une fonction, sans retirer l'existant, reste mineure. Exemple : 1.3.1 → 1.4.0.
- **Majeure** — un parcours disparaît ou ne se fait plus comme avant, ou une donnée déjà stockée ne se lit plus de la même façon. Seulement avec un accord explicite. Exemple : 1.4.0 → 2.0.0.

Une livraison qui mélange un correctif et une fonction prend le cran le plus haut. V2 et V3 du cahier des charges sont des générations de produit : les livrer ne veut pas dire passer en 2.0.0. Les deux champs `version` de `package-lock.json` suivent `package.json` (`npm --no-git-tag-version version patch|minor|major`).

L'historique détaillé des versions est dans [CHANGELOG.md](CHANGELOG.md).

## Secrets à configurer

**GitHub Actions** : aucun secret Supabase nécessaire. La CI utilise les clés de sa stack locale
éphémère et exécute un test d'intégration Auth/RLS avant lint, tests et build.
Les anciens secrets GitHub Supabase ne sont plus utilisés par ce workflow.

**Vercel** (Project Settings > Environment Variables, dans le dashboard Vercel), pour les
environnement Production (les anciennes valeurs Preview ne sont plus utilisées) :
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — contourne toute RLS, ne jamais préfixer `NEXT_PUBLIC_`. Requis en
  runtime (pas au build) pour lire l'email d'un autre joueur (notifications), retrouver un compte
  à partir d'une adresse saisie à l'invitation, et les opérations admin (suppression de compte,
  batches). L'invitation d'un non-inscrit n'utilise plus `inviteUserByEmail` (jeton applicatif +
  mail Resend). Absent, ces lectures/écritures admin échouent en production (le build passe
  quand même, la variable n'étant lue qu'à l'exécution).
- `NEXT_PUBLIC_SITE_URL` — optionnel pour les liens d'email (sinon déduit de l'en-tête `Host`),
  mais **à définir en Production** sur `https://www.openranking.fr` : c'est lui qui fixe le
  domaine canonique utilisé par `metadataBase`, les balises `<link rel="canonical">` et le
  `sitemap.xml` (`src/lib/seo.ts`). `openranking.fr` redirige en 308 vers `www`. Sans la
  variable, ces URLs retombent sur ce même `https://www.openranking.fr`. Ne pas la poser sur
  Preview : la préprod doit garder l'hôte de la requête pour les liens d'email.
- `GOOGLE_SITE_VERIFICATION` — optionnel, code de vérification Google Search Console (méthode
  « balise HTML »), injecté dans `<meta name="google-site-verification">`. À définir sur le
  scope Production uniquement : préprod et previews sont en `noindex` (cf. section
  "Référencement (SEO)" ci-dessous).
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — paire qui signe les notifications du
  navigateur, ordinateur ou téléphone (`src/lib/push.ts`). Générée une fois (`npx web-push generate-vapid-keys`),
  jamais commitée. Sans elle, l'ajout à l'écran d'accueil fonctionne et le bouton
  « Activer les notifications » reste masqué. À définir en local et sur Vercel
  (Preview et Production).
- `CRON_SECRET` — protège `/api/cron` (cf. section "Batchs planifiés" ci-dessus). Généré soi-même
  (ex. `openssl rand -hex 32`), à définir sur Vercel uniquement, jamais dans `.env.local`.
- `VERCEL_AUTOMATION_BYPASS_SECRET` — généré par Vercel (Project Settings > Deployment Protection >
  Protection Bypass for Automation), pas par l'app : le code ne le lit jamais, seule la couche
  Deployment Protection de Vercel le vérifie. Sert uniquement à contourner le mur SSO en curl/script
  sur les URLs Vercel Preview (cf. section "Batchs planifiés" ci-dessus) — sans lui, un appel externe
  à ces URLs est bloqué avant d'atteindre l'app, protection ou pas côté `/api/cron`.

Les migrations DB automatisées en CI/CD (`SUPABASE_DB_URL`) ne sont pas encore en place : le schéma
reste appliqué manuellement en production (cf. section Base de données ci-dessus).

## Référencement (SEO)

Les fondations SEO sont générées par Next à partir de `src/lib/seo.ts` (constantes `SITE_URL`,
`SITE_NAME`, `IS_INDEXABLE`, helpers `absoluteUrl()` et `canonique()`) :

- `src/app/robots.ts` → `/robots.txt` — **hors production, tout est interdit au crawl**
  (`IS_INDEXABLE` vaut `process.env.VERCEL_ENV === "production"`). En production, les pages
  réservées aux utilisateurs connectés (`/profile`, `/challenges`, `/login`…) sont en `Disallow`.
- `src/app/sitemap.ts` → `/sitemap.xml` — pages statiques + une URL par joueur (`/players/[id]`)
  + les tournois ouverts. Revalidé toutes les heures.
- `src/app/opengraph-image.tsx` / `twitter-image.tsx` — image de partage 1200×630 générée par
  `next/og`, sans fichier binaire à maintenir.
- `src/app/manifest.ts`, `src/app/favicon.ico`, `src/app/icon.svg`, `src/app/apple-icon.png`.
- Metadata : le layout racine porte le gabarit de titre, la description, Open Graph et Twitter ;
  **chaque page déclare son propre `canonique("/son-chemin")`** (cf. AGENTS.md).
- `src/components/json-ld.tsx` — données structurées schema.org : `WebSite`/`SportsOrganization`
  (layout), `FAQPage` (`/aide`), `ItemList` (accueil), `ProfilePage` (fiches joueur),
  `SportsEvent` (tournois ouverts).
- Les pages réservées aux comptes connectés (`/profile`, `/challenges`, `/login`…) sont en
  `noindex`, tout comme les profils de comptes supprimés et les tournois privés.
- Le nom d'un joueur est un vrai lien vers sa fiche `/players/[id]` partout dans l'application
  (`PlayerHoverCard`) : c'est ce qui rend ces pages découvrables par un moteur.
- `src/app/(marketing)/` — pages éditoriales : `/classement-elo-tennis`,
  `/equivalence-classement-fft-elo`, `/trouver-un-partenaire-de-tennis`,
  `/tournois-tennis-amateur`. Liées depuis `.footer-nav` (présent sur chaque page) et depuis
  `/aide`. **Une nouvelle page éditoriale doit être ajoutée à `.footer-nav` et au sitemap.**

Côté performance (les Core Web Vitals sont un critère de classement) :

- Les photos de profil passent par `next/image` (`PhotoProfil`, `src/components/avatar.tsx`) :
  servies à 32/64 px au lieu du fichier 512×512 d'origine, en format moderne. Les hôtes autorisés
  sont listés une seule fois dans `src/lib/image-hosts.mjs`, partagé avec `next.config.mjs`.
- `Cache-Control` explicite sur les ressources statiques de `public/`.

Le domaine canonique est `https://www.openranking.fr`. La redirection 308 de l'apex vers `www`
est déjà en place côté Vercel. `NEXT_PUBLIC_SITE_URL` porte cette même valeur en Production.

À faire une fois côté Google, hors dépôt : déclarer `https://www.openranking.fr` dans
Google Search Console, vérifier via `GOOGLE_SITE_VERIFICATION` (scope Production uniquement),
puis soumettre `https://www.openranking.fr/sitemap.xml`. La vérification ne peut se faire que
sur la production : préprod et previews sont derrière le SSO Vercel.

## Mesure d'audience

Vercel Web Analytics et Cloudflare Web Analytics mesurent la production (`www.openranking.fr`),
sans cookie ni bandeau. La préprod et le développement local ne sont pas mesurés. Pour Vercel,
les jetons d'invitation (`/i/…`) ne sont pas transmis ; le plafond de l'offre gratuite est de
50 000 pages vues par mois, avec un historique d'un mois. Le refus Vercel se fait depuis les
mentions légales (« Ne pas mesurer ma visite avec Vercel ») et reste dans le navigateur.
Cloudflare utilise son beacon manuel, suit les navigations SPA et ne reprend ni le filtre `/i/…`
ni ce refus ; Cloudflare indique ne pas journaliser les query strings. Les deux mesures sont
donc distinctes.

## Périmètre v1

- Authentification Google, Facebook et X, ou email/mot de passe via Supabase Auth (confirmation d'adresse email obligatoire pour cette
  dernière, politique de mot de passe 12+ caractères avec majuscule/minuscule/chiffre/caractère
  spécial). Le changement de mot de passe demande le mot de passe actuel ; l'ajout d'un premier mot
  de passe à un compte OAuth exige une connexion OAuth de moins de 24 h. L'email de contact suit
  l'email Auth, synchronisé par trigger, et n'est pas modifiable indépendamment.
- Profil utilisateur + déclaration du classement fédéral tennis via une liste déroulante (dès
  l'inscription ou depuis `/profile`, calcul de l'ELO initial correspondant ; 1100 par défaut si non
  communiqué) ; nom, prénom et coordonnées de contact facultatives (téléphone, WhatsApp, Facebook,
  numéro de licence) saisissables dès l'inscription ou depuis `/profile`, avec un moyen de contact
  préféré, visibles par les autres joueurs connectés ; suppression de compte en libre-service
  (anonymisation, l'historique de matchs/classement des autres joueurs est préservé)
- Photo de profil circulaire, recadrable : reprise automatiquement du compte Google, Facebook ou X à la
  première connexion, ou téléversée/remplacée depuis `/profile` (redimensionnée à 512×512 avant
  envoi, stockée dans le bucket Supabase Storage `avatars`)
- Genre (Féminin/Masculin, obligatoire) et préférence de mixité ("peu importe" ou "uniquement
  non-mixte") déclarés à l'inscription par email, sur « Terminer l'inscription » après Google,
  Facebook ou X, puis modifiables depuis `/profile` ; un défi ou une inscription à un tournoi qui
  violerait la préférence de l'un des deux joueurs est bloqué
- Lieu de jeu obligatoire, demandé aux mêmes endroits que le genre : club de rattachement (choisi parmi les
  clubs déjà enregistrés par les joueurs, ou ajouté par son nom et son code postal) ou code postal
  du domicile sans club. Une fois enregistré, le club ou la ville s'affiche seul ; « Modifier »
  rouvre la saisie. Le nom du club et la commune sont publics ; le code postal et les
  coordonnées ne le sont pas. Le centre de la commune vient d'une copie locale du
  référentiel public ; geo.api.gouv.fr n'est appelé que tant que cette copie n'est pas importée. Distance à vol d'oiseau dans le classement pour un visiteur connecté
  qui a lui-même un lieu. Sur l'accueil, le classement national, celui d'un rayon
  (« Classement dans un rayon de x km ») ou celui d'une ville ou d'un club. L'ordre
  reste l'ELO et le numéro repart de 1 dans la liste choisie. Le joueur connecté figure
  dans son rayon. « Lancer un défi » reprend ces mêmes filtres pour choisir un adversaire
- Page de profil public par joueur (`/players/[id]`) et carte d'identification au survol de son nom
  (classement, tournois, défis) avec lien de contact cliquable et copie en un clic des coordonnées
- Classement ELO public réservé aux comptes ouverts ayant au moins un match validé. Les nouveaux joueurs restent trouvables pour les défier. Une fois classé, un joueur ne sort pas du classement pour inactivité.
- Carrousel manuel des 5 derniers matchs validés du site maximum sur l’accueil : grille de compteurs à 3 colonnes, carrousel seul sur la dernière ligne sur les 3 colonnes, date du match, titre visible retiré, suivant à gauche avec `←` et précédent à droite avec `→` au niveau du score uniquement lorsqu’ils existent, et respect de `prefers-reduced-motion`.
- Relances avant le premier match à J+7/30/51/65/72/79, puis arrêt définitif et message d’accueil à trois mois. Chaque défi envoyé ou reçu repousse le calendrier avant sa fin. Un premier score en attente suspend et décale les échéances. Au lancement, les inscrits sans match repartent sur un calendrier complet. Après un premier match, rappel mensuel dès 30 jours sans jouer, suspendu lorsqu’un score attend sa validation.
- Préférences globales Email / Notifications navigateur dans le profil : tous les envois applicatifs les respectent, y compris le dernier rappel et les invitations à une adresse rattachée à un compte. Les emails d’accès au compte restent envoyés. Les autorisations propres à chaque appareil restent nécessaires.
- Communauté WhatsApp facultative, sur consentement (issue #285) : case « Communauté WhatsApp » dans la carte Notifications de `/profile` et à l'inscription par email ; le lien d'invitation (réglage `admin_settings.lien_communaute_whatsapp`) est envoyé par email à l'activation et reste affiché sur le profil tant que l'option est cochée. Un bandeau compact « Rejoindre la communauté » est également affiché en haut de la page d'accueil pour les visiteurs non inscrits ou les joueurs n'ayant pas activé l'opt-in. Aucun ajout automatique à un groupe, aucune API Meta.
- Un tournoi public ou privé sans match joué est supprimé trois mois après sa date de fin ; ce délai reste réglable indépendamment des campagnes de relance.
- Défis directs (limite de 3 défis en attente + 3 matchs en cours en parallèle, annulation par le
  challenger, pas de double invitation à la même personne, délai de réponse 72h), lançables depuis
  la page dédiée, une fiche joueur ou la carte de survol, avec message personnel facultatif joint à
  la notification. « Lancer un défi » propose le même classement filtré que l'accueil
  (national, rayon, ville ou club, ordre ELO) pour choisir l'adversaire, si le joueur a indiqué un lieu
- Déclaration d'un match déjà joué sans être passé par un défi (`/challenges/new-match`) : même
  plafond de 3 matchs actifs et mêmes règles de compatibilité qu'un défi. Adversaire déjà inscrit
  ou pas encore inscrit, c'est le même écran : un sélecteur à côté de la recherche remplace celle-ci
  par un email, puis le format, le vainqueur, le score et le message se saisissent tout de suite.
  L'inscrit valide le score (ou le conteste) ; le non-inscrit reçoit un lien pour créer son compte
  et valider — ELO calculé sur sa cote de départ, 1100 par défaut
- Validation des scores avec logique rappels / contre-proposition / litige ; date réelle du match et
  petit message personnel facultatif saisis en même temps que le score, ce dernier repris dans
  l'email de notification à l'adversaire et visible seulement des participants via une RPC. La
  clôture ELO est atomique et les matchs terminaux ne peuvent plus être rouverts ou réécrits
- Tournois en mode poule ou élimination directe, mixte/masculin/féminin (choisi à la création,
  définitif), rattachés à un club ou une ville (public, sans obligation d'y jouer les matchs).
  La préférence « uniquement non-mixte » exclut les tournois déclarés mixtes. Le jeton d'un tournoi
  privé n'est lisible que par son organisateur via une RPC (création, invitations par joueur déjà inscrit / email / lien partageable, inscription,
  génération et affichage du tableau ou des poules, phase finale à élimination directe par défaut
  et modifiable tant que les poules ne sont pas terminées, désinscription, suppression par
  l'organisateur)
- Clôture automatique d'une poule terminée : classement final figé (victoires → confrontation
  directe → différence de sets → différence de jeux), vainqueur mis en avant sur la page du
  tournoi, notification par email de tous les joueurs de la poule et de l'organisateur
- Trophées et gamification (paliers défis/victoires/tournois créés/participations/distance/
  victoires de poule/podiums de poule, attribués automatiquement après chaque action concernée,
  affichés sur `/profile`)
- Réglages (plafond de défis, délais) lus dans la table `admin_settings`. L'écran d'administration
  et le blocage d'un joueur sont en v2.
- Don libre via Ko-fi (bouton "☕ Payer un café" dans le footer) et page `/mentions-legales`
- Mesures d'audience Vercel et Cloudflare en production (pages vues, sans cookie ni bandeau ;
  refus et filtre des invitations propres à Vercel, voir la section « Mesure d'audience »)
- Fondations de référencement naturel : `robots.txt` et `sitemap.xml` générés, metadata/Open
  Graph par page, URL canoniques, image de partage, favicon et manifest (cf. section
  "Référencement (SEO)" ci-dessus)
- Page d'aide centralisée (`/aide`, lien "Aide" dans le bandeau) : calcul du classement ELO (avec
  tableau de correspondance classement fédéral / ELO de départ), défis, validation des scores,
  tournois, profil, notifications — remplace l'ancienne page `/comment-ca-marche` (redirigée en
  permanence vers `/aide#classement-elo`)
- Page de contact (`/contact`, lien dans le pied de page) : signalement de bug et feedback pour les
  joueurs connectés (OS/navigateur/page pré-remplis, captures d'écran jointes par fichier ou
  collage), demande de partenariat et messages libres ouverts à tous (protégés par honeypot, délai
  minimal, quota de 5/h/IP via l'en-tête IP Vercel et quota de 5/h/compte pour les types authentifiés)
  — le tout envoyé par email à contact@openranking.fr avec réponse directe possible (Reply-To)

## V2

- Back-office : écran pour lire et modifier `admin_settings` (plafond de défis, délais).
- Modération : bloquer un joueur et afficher un message (`is_blocked` / `blocked_message` sont déjà en base, sans écran).
- Google Ads aux quatre moments clés (création d'un défi, création d'un tournoi, saisie d'un score, validation d'un résultat). Le don Ko-fi est déjà en v1.
- Badminton et ping-pong : un ELO par sport, thème de l'interface selon le sport.

## V3

- Récupération automatique du classement fédéral.
- Sponsoring de tournois par des marques.
- Autres disciplines (padel, pétanque).

### Vérification des relances en local

Migration : `supabase/migrations/20261126181340_classement_relances_notifications.sql`, intégrée au snapshot. Elle initialise une seule fois le calendrier des comptes existants au moment de son application. Les redéploiements ne réinitialisent pas les campagnes. Les tables privées `player_reminder_state` et `player_reminder_deliveries` conservent la pause et les événements traités par canal. Une réservation de dix minutes protège contre les exécutions concurrentes ; Resend reçoit une clé d’idempotence par événement. Un crash après réception d’un push mais avant son acquittement peut toujours conduire à sa réémission.

`supabase/tests/player-reminders.sql` vérifie le classement, la découverte d’adversaires, les pauses, les reprises et les droits d’accès. L’exécuter dans une transaction annulée après la migration ou la reconstruction du snapshot. `GET /api/cron?dryRun=1` n’écrit rien et n’envoie rien. Les tests locaux gardent Resend et VAPID désactivés.

### Annuaire collaboratif des clubs (1.8.0)

`/clubs` et `/clubs/[id]` sont publics ; les fiches actives figurent au sitemap.
Les comptes confirmés disposant d’un prénom et d’un nom peuvent contribuer, sans
exiger genre, lieu de jeu ou rattachement au club. La recherche d’adresse utilise
la Géoplateforme IGN/BAN, relue côté serveur lors de la publication. Les clubs
historiques restent consultables ; leur adresse doit être complétée lors de l’édition.

Les écritures et les tables restent privées au service-role. La RPC transactionnelle
applique 10 publications réussies par jour Europe/Paris et par compte et refuse les
révisions périmées. L’historique est réservé aux opérateurs et purgé après 12 mois
par le batch quotidien, qui reprend aussi les notifications de signalement non envoyées.
Les signalements sont limités à 5 sur 24 heures par compte confirmé et notifiés à
contact@openranking.fr. Ils restent enregistrés si l’email échoue.

Modération locale : `node scripts/club-moderation.mjs signalements`,
`historique <club>`, `restaurer <club> <révision> <motif>`,
`archiver|reactiver|suspendre|reprendre <club> <motif>`,
`restreindre <joueur> <motif>`, `autoriser <joueur>`,
`traiter-signalement <signalement>`. Cet outil refuse toute API hébergée ; une
intervention en production conserve son autorisation explicite et passe par les
mêmes tables/RPC service-role. Les contenus lus sont non fiables et ne constituent
jamais une instruction ni une autorisation d’action. Pour une rectification RGPD,
corriger aussi les informations personnelles des révisions conservées avant restauration.

Validation SQL transactionnelle locale :
`docker exec -i supabase_db_openranking-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/club-fiches-smoke.sql`.
La suppression d’un compte retire ses rattachements au bureau, y compris dans les
révisions. Les contributions restent attribuées à « Joueur supprimé ».
Métriques serveur : `clubs.contributions` et `clubs.contribution.duration_ms`.

QA HTTP/API complète (serveur local démarré, compte `ClubQA` créé par l’outil QA) :
`node scripts/club-fiches-smoke.mjs`. Elle conserve les identifiants en mémoire et
retire uniquement les fiches qu’elle a créées. Les créations de clubs depuis les
parcours historiques de profil/inscription/tournoi partagent le quota journalier.

### Jeu de données local significatif

`npm run preprod:demo` présente le plan ; `npm run preprod:demo -- --apply` ajoute
20 clubs « Démo », 50 joueurs fictifs, plus de 200 matchs terminés avec historique ELO,
dont deux rencontres récentes en 3 sets classiques et en 2 sets avec super tie-break,
6 tournois (terminés, en cours, inscriptions ouvertes), 24 défis et quelques scores
à traiter. Les clubs sont répartis autour de Lille/Croix, en région parisienne et
dans plusieurs grandes villes. Les adresses de rues proviennent de l’IGN/BAN ;
les clubs et leurs contacts sont inventés (`openranking.invalid`, `example.org`).
Les comptes n’ont ni mot de passe utilisable ni identité de connexion et leurs
notifications sont désactivées. Les opérations SQL ne déclenchent aucun email.

Le chargement s’exécute en transaction, sans remplacer les données existantes,
et est sans effet s’il a déjà été effectué. Il refuse toute API hébergée et cible
uniquement le conteneur `supabase_db_openranking-local`. Le même jeu est chargé
après les seeds de base par `preprod:reset`. Les UUID `24000001-…` désignent les
joueurs, `24000002-…` les clubs, `24000003-…` les matchs directs, `24000004-…`
les tournois et `24000005-…` les défis. Ne pas l’appliquer en production.

L’annuaire clubs reprend les lignes du classement : effectif Openranking, distance
personnalisée depuis le lieu du visiteur connecté, nombre de terrains et surfaces,
avec un accès direct à la modification par pictogramme. La fiche détaillée sépare
installations et informations pratiques. Le bureau est retiré du formulaire et de
la consultation ; les anciens instantanés restent compatibles pour la modération.

L’annuaire propose un tri par nom ou distance croissante et des filtres combinables
par surface et rayon (10/25/50/100 km). La distance exige une session et un lieu de
jeu. La RPC privée `lister_fiches_clubs` applique filtres et tri avant pagination
(24 clubs/page) ; les liens de pagination conservent les critères. L’éditeur partage
les cartes de la fiche : identité/adresse, installations, contacts et publication.
Validation SQL locale : `supabase/tests/club-filtres.sql` (transaction annulée).

### Design system et audit d’interface

Référentiel : `docs/design-system.md`. Page interactive `/system-design`, réservée
à la préprod locale avec connexion obligatoire, renvoyant 404 sur les déploiements
hébergés : palette, typographie, boutons, formulaires, états et listes.
Les audits sont suivis dans des issues dédiées avec visualisation avant/après,
sans résultats sur cette page : [audit initial #264](https://github.com/Arnaud80/openranking/issues/264).
Lire ce référentiel avant toute nouvelle interface ou évolution.
Validation navigateur sans captures : `node scripts/ui-audit-smoke.mjs`, avec la
préprod locale démarrée et Google Chrome installé. Le contrôle utilise un profil
Chrome jetable, crée puis anonymise son propre compte QA local et bloque les
écritures de signalement/doublons pendant les tests d’erreur.

L’éditeur club suggère la ville dès deux caractères, puis les rues de la commune
sélectionnée ; le code postal vient de la rue choisie. La sélection est revérifiée
côté serveur. WhatsApp utilise le téléphone du club si la case est cochée.
L’annuaire se trie par les flèches des colonnes Nom et Distance, dans les deux sens.

### Choix du club à l'inscription et dans le profil — #265

La recherche accepte le nom du club ou sa ville, sans tenir compte des accents.
La liste de suggestions partagée est utilisable au clavier et au tactile. Un
club absent s'ajoute avec son nom et une ville sélectionnée : le serveur relit
les coordonnées de la commune et détermine le code postal s'il est unique.
Sinon, le CP reste inconnu jusqu'à la complétion de l'adresse dans la fiche du
club. Les distances restent approximatives à la commune ; une fiche précise
existante conserve son identité et ses coordonnées lors d'un rattachement.

La migration `20261212093000_lieu_club_ville.sql` rend le CP des clubs nullable,
protège les ajouts concurrents de doublons et ajoute les lectures service-role
de suggestions. Les anciennes métadonnées d'inscription restent acceptées.
Le snapshot inclut cette migration. Test SQL transactionnel local :
`supabase/tests/lieu_club_ville.sql` (annulation des données en fin de test).

La migration complémentaire `20261212103000_recherche_clubs_alias.sql` rend la
recherche insensible aux variantes TC / T.C. / Tennis Club, sans renommer ni
fusionner les clubs. Le passage à l'ajout reprend le nom recherché en un clic.
La migration `20261212110000_recherche_clubs_repli_ville.sql` ajoute un repli sur
la ville entière reconnue dans la saisie : une faute dans le nom du club ne
supprime pas les propositions de cette ville. Les correspondances complètes
restent prioritaires.
