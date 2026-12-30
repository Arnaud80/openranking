# Openranking — V1 (tennis)

[![CI](https://github.com/Arnaud80/openranking/actions/workflows/ci.yml/badge.svg)](https://github.com/Arnaud80/openranking/actions/workflows/ci.yml) [![Quality Gate](https://sonarcloud.io/api/project_badges/quality_gate?project=Arnaud80_openranking)](https://sonarcloud.io/summary/new_code?id=Arnaud80_openranking) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=Arnaud80_openranking&metric=coverage)](https://sonarcloud.io/summary/new_code?id=Arnaud80_openranking) [![Bugs](https://sonarcloud.io/api/project_badges/measure?project=Arnaud80_openranking&metric=bugs)](https://sonarcloud.io/project/issues?id=Arnaud80_openranking&resolved=false&types=BUG) [![Vulnerabilities](https://sonarcloud.io/api/project_badges/measure?project=Arnaud80_openranking&metric=vulnerabilities)](https://sonarcloud.io/project/issues?id=Arnaud80_openranking&resolved=false&types=VULNERABILITY) [![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=Arnaud80_openranking&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=Arnaud80_openranking)

Community-driven, mixed ELO ranking application (all players ranked together, with no
separate categories) for amateur tennis players, with direct challenges and tournaments
among friends.

## Tech stack

- **Frontend/Backend**: Next.js 15 (App Router), TypeScript
- **Database & Auth**: Supabase (PostgreSQL + Auth OAuth Google/Facebook/X and email/password + Row Level Security)
- **Hosting**: Vercel (free tier, well-suited to Next.js) — possible switch to GCP Cloud Run
  if the free quotas are exceeded
- **CI**: GitHub Actions (lint, Vitest and SQL tests, LCOV coverage, build, preprod check and
  SonarCloud on every PR, with `npm ci --ignore-scripts`) — deployment is handled separately
  by Vercel's native Git integration
- **Tests**: Vitest (pure functions and React components with jsdom) and transactional SQL tests in `supabase/tests/`

Internal architecture details (Supabase clients, ELO engine, score lifecycle, tournaments,
batches, data model) are documented in
[docs/architecture.md](docs/architecture.md).

## Local installation

Prerequisites: Node.js 26 (as in CI) and Docker running.

```bash
npm ci
npm run preprod:start
npm run dev
```

- Site: http://localhost:3000
- Supabase Studio: http://127.0.0.1:54323
- Local Auth mailbox (confirmations, recovery): http://127.0.0.1:54324
- API: http://127.0.0.1:54321; PostgreSQL: port 54322

`preprod:start` keeps existing volumes and generates `.env.local` with the local keys.
The previous configuration is backed up once in `.env.before-local-preprod`
(git-ignored). Resend and Web Push keys are emptied so real players are not notified.
Auth emails are captured locally, no external SMTP is configured.
A first start downloads the Docker images and loads the schema and 18 demo players.
No personal data from production or the old hosted preprod is copied.

```bash
npm run preprod:check       # local API, RLS, signup, login and SSR cookie refresh
npm run preprod:stop        # stop, data kept in Docker
npm run preprod:start       # resume
# Erases only the LOCAL database and reloads demo data:
npm run preprod:reset -- --confirm-local-reset

npm test                    # Vitest tests
npm run test:coverage       # same suite + coverage/lcov.info for src/ and scripts/
npm run test:sql            # all supabase/tests/*.sql, each in a rolled-back transaction
```

After a reset, test accounts must be recreated. Demo players cannot log in. Create an
account via `/signup`, open the email in the local mailbox and confirm, or use
`node scripts/preprod-temp-account.mjs create --pseudo Alice --sexe F`.
Temporary passwords stay in `.tmp-accounts.json` (git-ignored).
For location flows, the communes reference dataset is loaded with
`node scripts/importer-communes-geo.mjs`; otherwise the application uses the public
geographic API. QA scripts now refuse any hosted target.

### OAuth, emails and scheduled tasks locally

Email/password works with no external configuration. To test Google/Facebook/X,
for Google, fill in `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and
`SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in `.env.local` (git-ignored), then restart
with `npm run preprod:stop` and `npm run preprod:start`. The script enables Google in a
temporary copy of the config; the versioned config keeps Google disabled for CI without
secrets. For Facebook/X, configure the corresponding `auth.external` sections, secrets
via environment variables. Register the callback with the provider:
`http://127.0.0.1:54321/auth/v1/callback`. Hosted project credentials are not copied
over automatically. Without this configuration, the OAuth buttons cannot complete.
The dashboard instructions below describe production and the old hosted preprod.
Local Auth templates can be wired via `auth.email.template.<type>.content_path` to the
files in `supabase/email-templates/`; production templates remain configured at Supabase.

Resend application emails do not send locally (the contact form therefore indicates an
expected failure). Web Push is disabled. The cron is not automatic:
`curl 'http://localhost:3000/api/cron?dryRun=1'` checks it works without any mutation.

## Database

`supabase/schema.sql` is the complete current schema (tables, RLS, functions and
references). The local bootstrap loads it before `seed_preprod.sql` then `seed_local.sql`.
The historical deltas `supabase/migrations/002_…` to `048_…` are already consolidated in
this snapshot: `db.migrations.enabled = false` prevents replaying them on a fresh database
or on the snapshot. This configuration is reserved for LOCAL bootstrap; do not use it for
a remote push.

For a SQL change, modify the snapshot and add the production migration in the same
change. Verify the local rebuild with `preprod:reset`, then `preprod:check`.
The incremental migration still has to be applied on production when its delivery is
promoted. CI touches no hosted database: it rebuilds its own ephemeral Docker stack.

## Security

Next.js is pinned to `15.5.29`. An npm override limited to its `postcss` dependency
enforces `8.5.31` to fix the security advisories of version `8.4.31` still declared by
Next. Revisit this override on the next Next update.

Vite is pinned to `8.3.7` via an npm override, because `vitest` can otherwise resolve a
vulnerable version of its development server (GHSA-p4f5-76q4-ffq7). Revisit this
override on the next Vitest or Vite update.

Security is **by default**, not a final step: systematic server-side authorization,
`security definer` RPCs with explicit privileges, sensitive columns protected by
triggers and column privileges, validated redirects, escaped email data. The full model
and the rules to follow for any new development are in
[CONTRIBUTING.md](CONTRIBUTING.md) and [docs/architecture.md](docs/architecture.md);
policy details are in `supabase/schema.sql` and `supabase/migrations/`. Since 1.13.2,
match closing and ELO computation go through a transactional service-role RPC
(`close_match_with_elo`) and sensitive writes re-verify actor and authorization in
PostgreSQL.

Also consider enabling compromised-password protection (HaveIBeenPwned) in the Supabase
dashboard (Authentication > Policies > Leaked password protection).

After any snapshot change, run `npm run test:sql` on the reloaded local stack.
The runner uses `supabase_admin`, refuses any hosted target and any `COMMIT`, then wraps
files without a transaction in `begin`/`rollback`. Resend and Web Push keys must stay
disabled. The four current files, including `securite_production_1_13_2.sql`, run
sequentially with `ON_ERROR_STOP=1`.

## Authentication emails (SMTP)

The built-in Supabase email service (free tier) is limited to 2 authentication emails
per hour (signups, password resets and magic links combined) — far too low for real
usage. A third-party SMTP (Resend) is therefore configured instead, **on both Supabase
projects** (the shared preprod/dev project and the separate production project) — this
configuration is done only in the dashboards, nothing in the code or `.env` files
references it.

**DNS (OVH)** — a dedicated subdomain `send.openranking.fr` is used for sending,
separate from the `openranking.fr` root (which stays on Google Workspace for receiving
and sending classic email, with no conflict):

| Subdomain | Type | Target |
|---|---|---|
| `send` | MX | `10 feedback-smtp.eu-west-1.amazonses.com.` |
| `send` | TXT | `v=spf1 include:amazonses.com ~all` |
| `resend._domainkey` | TXT | public DKIM key provided by Resend (placed at the root, not under `send`) |
| `_dmarc` | TXT | `v=DMARC1; p=none;` (optional, monitoring policy) |

**Resend** — domain `openranking.fr` verified, API key scoped to "Sending access" only
(not "Full access") and restricted to this domain.

**Supabase** — Dashboard > Project Settings > Authentication > SMTP Settings, on each
project:
- Host `smtp.resend.com`, Port `587`, User `resend`, Password = Resend API key
- Sender email `no-reply@openranking.fr` (or equivalent `@openranking.fr`), Sender name `OpenRanking`

**Auth email templates** (signup confirmation, password reset, magic link, email
change) — Dashboard > Authentication > Email Templates, **on each project**. The SMTP
above only sends what these templates produce: without customizing them, the recipient
gets Supabase's default English email, visually out of sync with the application
notifications (`src/lib/email.ts`). The HTML to paste (same green palette `#1c3d2e`,
same CTA button) is in `supabase/email-templates/` (subjects below are the literal
product strings, in French):

| Dashboard template | Subject | File |
|---|---|---|
| Confirm signup | Confirmez votre compte Openranking | `confirmation.html` |
| Reset password | Réinitialiser votre mot de passe Openranking | `recovery.html` |
| Magic Link | Connexion à Openranking | `magic_link.html` |
| Change Email Address | Confirmez votre nouvelle adresse Openranking | `email_change.html` |

Do not modify `{{ .ConfirmationURL }}`: it is the signed link generated by Supabase (it
already includes `emailRedirectTo`, so a signup via invitation lands on
`/i/[token]?confirme=1`).

## Facebook login (OAuth)

Like the SMTP above, entirely configured in the dashboards — nothing in the code or
`.env` files. **A single Facebook app serves both Supabase projects.**

**developers.facebook.com**:
1. "My Apps" → "Create App" → fill in the basic info.
2. "Add Products to Your App" → **Facebook Login** → Setup → Settings (not the Quickstart).
3. "Valid OAuth Redirect URIs": add your projects' callbacks —
   `https://<your-project-ref>.supabase.co/auth/v1/callback` (replace `<your-project-ref>`
   with each Supabase project's ref, visible in dashboard > Project Settings > API).
4. "Use Cases" → "Authentication and Account Creation" → check that `public_profile` and
   `email` are "Ready for testing" (`email` is essential, otherwise Supabase receives no
   address and auth fails).
5. "Settings > Basic": icon, category, **Privacy Policy URL** =
   `https://openranking.fr/mentions-legales` (and Data Deletion Instructions URL if
   requested — same page, it already documents self-service account deletion).
6. Retrieve App ID / App Secret, then switch the app to **Live**.

**On each Supabase project** (preprod first, then prod once validated): Dashboard >
Authentication > Providers > Facebook, enable, paste the same App ID / App Secret.

On the code side, `src/components/auth-oauth.tsx` decides which buttons are displayed.
Facebook remains hidden in production while `facebookArriveBientot` is true (see
`src/app/login/page.tsx`).

## X login (OAuth 2.0)

Same posture as Facebook: nothing in the code or `.env`. **A single X app serves both
Supabase projects.** The provider to enable is **X / Twitter (OAuth 2.0)**, not the old
Twitter (OAuth 1.0a). The client sends `provider: "x"`.

**developer.x.com**:
1. Create a project and an app.
2. User authentication settings → enable **Request email from users** (without email,
   Supabase refuses login), type **Web App**.
3. Callback URL: `https://<your-project-ref>.supabase.co/auth/v1/callback` (replace
   `<your-project-ref>` with each Supabase project's ref).
4. Website URL: `https://openranking.fr`. Privacy policy and terms:
   `https://openranking.fr/mentions-legales`.
5. Keys and tokens → copy the OAuth 2.0 **Client ID** and regenerate the **Client Secret**.

**On each Supabase project** (preprod first, then prod once validated): Authentication →
Providers → X / Twitter (OAuth 2.0), enable, paste the Client ID and Client Secret.
Migration `041_avatar_source_x.sql` must be applied on the same project for the X photo
to be saved (`avatar_source = 'x'`).

## Application emails (challenges, matches, tournaments)

Distinct from the SMTP above: email notifications on challenges/matches/tournaments
(new challenge, challenge accepted/refused/cancelled, score proposed/validated/contested,
result entered by the organizer, tournament invitation) are sent by the application code
itself (`src/lib/email.ts`), via a direct call to the Resend API — not via Supabase Auth.
Requires the `RESEND_API_KEY` env variable (see `.env.example`), which can be the same
Resend API key used as the SMTP password above (same `openranking.fr` domain, same
"Sending access" scope) or a dedicated separate key. Without this variable, these emails
are simply logged instead of sent — handy in local dev, but be sure to set it on Vercel
(Preview **and** Production, see the env var scope note below) for them to actually send
in preprod/prod. The sender remains `no-reply@openranking.fr`. Replying to a new-challenge
email between registered players, or to a tournament match notification concerning the
opponent (reminder to play, score entered, counter-proposal, validation, dispute,
validation reminder), writes to the other player: their login email is the reply-to
address.

The same alerts, for an already-registered account, also go out as browser
notifications — desktop or phone — if the player enabled them (`VAPID_PUBLIC_KEY` and
`VAPID_PRIVATE_KEY`, see `.env.example`). On desktop, the banner and the "Notifications"
card of the profile offer activation without installing the site. The phone can
additionally add Openranking to the home screen (Android: "Install" button; iPhone:
Share, then "Add to Home Screen"). On iPhone, notifications only work once the icon has
been opened from the home screen.

## Scheduled batches (Vercel Cron)

`vercel.json` declares a daily Vercel Cron Job (`0 3 * * *`) that calls
`GET /api/cron` (`src/app/api/cron/route.ts`), which runs `runAllBatches()`
(`src/lib/batch.ts`): expiration of unanswered challenges, reminder then automatic
validation of scores, tournament draw generation, player reminders, pool closing,
relaunch campaigns, deletion of empty tournaments… The detailed list and design rules
(row-level isolation, `dryRun` mode) are in
[docs/architecture.md](docs/architecture.md).

The route is protected by `CRON_SECRET` (see "Secrets to configure" below): **it fails
closed (503) in production if the variable is missing**; in local dev without the
variable, it remains callable for tests. For a trigger without mutation or real email,
add `?dryRun=1` to the URL: writes and emails are simulated and logged
(`[batch:dry-run]` / `[email:dry-run]`). A summary report is sent to the contact address
after each real run.

## Branch strategy and environments

| Branch | Environment | Deployment |
|---|---|---|
| `develop` | Local preprod | `npm run preprod:start` then `npm run dev` |
| `main` | Production | Automatic on every push, via Vercel's native Git integration |

Recommended workflow for each iteration:
1. Create a `feature/xxx` branch from `develop`
2. Open a Pull Request to `develop` → triggers `.github/workflows/ci.yml`
   (lint, Vitest and SQL tests, coverage, build, preprod check and SonarCloud)
3. Merge into `develop` → validate on the local preprod
4. Once validated, merge `develop` → `main` → Vercel deploys automatically to production

Deployment is handled by Vercel's native Git integration (connect the repo in the Vercel
dashboard, with `main` as the production branch), not by GitHub Actions — simpler and
with no deployment secret to manage. GitHub Actions only serves verification and
analysis before merge. Vercel Git previews are disabled; only `main` deploys.

## SonarCloud analysis

`sonar-project.properties` defines the `Arnaud80_openranking` project, the
`coverage/lcov.info` LCOV, limited exclusions and the quality gate expectation. CI uses
the pinned `SonarSource/sonarqube-scan-action` v9.0.0 action after tests and build.

Before the first delivery of this chain, the maintainer must:
1. add in GitHub **Settings > Secrets and variables > Actions** a `SONAR_TOKEN` secret
   limited to running analyses on this project — never commit it or paste it in chat;
2. disable **Automatic Analysis / Autoscan** in SonarCloud, project **Administration >
   Analysis Method**, to avoid running two concurrent analysis methods.

On a push or PR from the same repo, a missing token explicitly fails the configuration
step. On a fork PR, the analysis is skipped with a visible message: no secret is exposed
and `pull_request_target` is not used. LCOV measures TypeScript/JavaScript; SQL tests are
really executed in CI, but no PL/SQL coverage percentage is derived from their sole
execution. Scope and exclusions are explained in
[docs/sonar-triage.md](docs/sonar-triage.md).

## Version numbers

Since 1.0.0 (public site, 2026-11-07), every delivery follows SemVer: `MAJOR.MINOR.PATCH`.
The number in the footer comes from `package.json`. It is bumped in the same delivery as
the change, starting from the version already on `develop`.

- **Patch** — the intended behavior is restored. No new capability. Example: 1.3.0 → 1.3.1.
- **Minor** — new functionality, already-shipped journeys keep working. A migration that adds a column or function without removing existing behavior stays minor. Example: 1.3.1 → 1.4.0.
- **Major** — a journey disappears or is done differently, or previously stored data can no longer be read the same way. Only with explicit sign-off. Example: 1.4.0 → 2.0.0.

A delivery that mixes a fix and a feature takes the highest bump. V2 and V3 of the PRD
are product generations: shipping them does not mean going to 2.0.0. Both `version`
fields of `package-lock.json` follow `package.json` (`npm --no-git-tag-version version
patch|minor|major`).

Detailed version history is in [CHANGELOG.md](CHANGELOG.md).

## Secrets to configure

**GitHub Actions**: no Supabase secret needed. CI uses the keys of its ephemeral local
stack and runs an Auth/RLS integration test before lint, tests and build. The old GitHub
Supabase secrets are no longer used by this workflow. SonarCloud analysis however
requires the `SONAR_TOKEN` secret described in the "SonarCloud analysis" section.

**Vercel** (Project Settings > Environment Variables, in the Vercel dashboard), for the
Production environment (old Preview values are no longer used):
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — bypasses all RLS, never prefix with `NEXT_PUBLIC_`. Required
  at runtime (not at build) to read another player's email (notifications), find an account
  from an address entered at invitation, and admin operations (account deletion, batches).
  Inviting a non-registered player no longer uses `inviteUserByEmail` (application token +
  Resend mail). If absent, these admin reads/writes fail in production (the build still
  passes, the variable being read only at runtime).
- `NEXT_PUBLIC_SITE_URL` — optional for email links (otherwise deduced from the `Host`
  header), but **to be set in Production** on `https://www.openranking.fr`: it fixes the
  canonical domain used by `metadataBase`, the `<link rel="canonical">` tags and the
  `sitemap.xml` (`src/lib/seo.ts`). `openranking.fr` redirects 308 to `www`. Without the
  variable, these URLs fall back to this same `https://www.openranking.fr`. Do not set it
  on Preview: preprod must keep the request host for email links.
- `GOOGLE_SITE_VERIFICATION` — optional, Google Search Console verification code ("HTML
  tag" method), injected into `<meta name="google-site-verification">`. To be set on the
  Production scope only: preprod and previews are `noindex` (see the "SEO" section below).
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — pair that signs browser notifications,
  desktop or phone (`src/lib/push.ts`). Generated once (`npx web-push generate-vapid-keys`),
  never committed. Without it, adding to the home screen works and the "Enable
  notifications" button stays hidden. To be set locally and on Vercel (Preview and
  Production).
- `CRON_SECRET` — protects `/api/cron` (see "Scheduled batches" section above). Generated
  by yourself (e.g. `openssl rand -hex 32`), to be set on Vercel only, never in
  `.env.local`.
- `VERCEL_AUTOMATION_BYPASS_SECRET` — generated by Vercel (Project Settings > Deployment
  Protection > Protection Bypass for Automation), not by the app: the code never reads it,
  only the Deployment Protection layer verifies it. Used only to bypass the SSO wall in
  curl/script on Vercel Preview URLs (see "Scheduled batches" section above) — without it,
  an external call to these URLs is blocked before reaching the app, protection or not on
  the `/api/cron` side.

Automated DB migrations in CI/CD (`SUPABASE_DB_URL`) are not yet in place: the schema
remains manually applied in production (see Database section above).

## SEO

The SEO foundations are generated by Next from `src/lib/seo.ts` (constants `SITE_URL`,
`SITE_NAME`, `IS_INDEXABLE`, helpers `absoluteUrl()` and `canonique()`):

- `src/app/robots.ts` → `/robots.txt` — **outside production, everything is disallowed
  from crawling** (`IS_INDEXABLE` is `process.env.VERCEL_ENV === "production"`). In
  production, pages reserved for logged-in users (`/profile`, `/challenges`, `/login`…)
  are `Disallow`.
- `src/app/sitemap.ts` → `/sitemap.xml` — static pages + one URL per player
  (`/players/[id]`) + open tournaments. Revalidated every hour.
- `src/app/opengraph-image.tsx` / `twitter-image.tsx` — 1200×630 share image generated by
  `next/og`, no binary file to maintain.
- `src/app/manifest.ts`, `src/app/favicon.ico`, `src/app/icon.svg`,
  `src/app/apple-icon.png`.
- Metadata: the root layout carries the title template, description, Open Graph and
  Twitter; **each page declares its own `canonique("/its-path")`** (helper in
  `src/lib/seo.ts`).
- `src/components/json-ld.tsx` — schema.org structured data: `WebSite`/`SportsOrganization`
  (layout), `FAQPage` (`/aide`), `ItemList` (home), `ProfilePage` (player pages),
  `SportsEvent` (open tournaments).
- Pages reserved for logged-in accounts (`/profile`, `/challenges`, `/login`…) are
  `noindex`, as are deleted-account profiles and private tournaments.
- A player's name is a real link to their `/players/[id]` page everywhere in the
  application (`PlayerHoverCard`): that is what makes these pages discoverable by a search
  engine.
- `src/app/(marketing)/` — editorial pages: `/classement-elo-tennis`,
  `/equivalence-classement-fft-elo`, `/trouver-un-partenaire-de-tennis`,
  `/tournois-tennis-amateur`. Linked from `.footer-nav` (present on every page) and from
  `/aide`. **A new editorial page must be added to `.footer-nav` and to the sitemap.**

On the performance side (Core Web Vitals are a ranking criterion):

- Profile photos go through `next/image` (`PhotoProfil`, `src/components/avatar.tsx`):
  served at 32/64 px instead of the original 512×512 file, in modern format. Allowed hosts
  are listed once in `src/lib/image-hosts.mjs`, shared with `next.config.mjs`.
- Explicit `Cache-Control` on static resources in `public/`.

The canonical domain is `https://www.openranking.fr`. The 308 redirect from the apex to
`www` is already in place on the Vercel side. `NEXT_PUBLIC_SITE_URL` carries this same
value in Production.

To do once on Google's side, outside the repo: declare `https://www.openranking.fr` in
Google Search Console, verify via `GOOGLE_SITE_VERIFICATION` (Production scope only),
then submit `https://www.openranking.fr/sitemap.xml`. Verification can only happen on
production: preprod and previews are behind the Vercel SSO.

## Audience measurement

Vercel Web Analytics and Cloudflare Web Analytics measure production
(`www.openranking.fr`), with no cookie and no banner. Preprod and local development are
not measured. For Vercel, invitation tokens (`/i/…`) are not transmitted; the free-tier
cap is 50,000 page views per month, with one month of history. The Vercel opt-out is done
from the legal notice page ("Ne pas mesurer ma visite avec Vercel") and stays in the
browser. Cloudflare uses its manual beacon, follows SPA navigations and applies neither
the `/i/…` filter nor this opt-out; Cloudflare states it does not log query strings. The
two measurements are therefore distinct.

## V1 scope

- Authentication Google, Facebook and X, or email/password via Supabase Auth (email
  address confirmation required for the latter, 12+ character password policy with
  uppercase/lowercase/digit/special character). Password change requires the current
  password; adding a first password to an OAuth account requires an OAuth login less than
  24 h old. The contact email follows the Auth email, synchronized by trigger, and cannot
  be modified independently.
- User profile + declaration of the federal tennis rating via a dropdown list (at signup
  or from `/profile`, computation of the corresponding initial ELO; 1100 by default if not
  provided); last name, first name and contact details optional (phone, WhatsApp,
  Facebook, license number) enterable at signup or from `/profile`, with a preferred
  contact method, visible to other logged-in players; self-service account deletion
  (anonymization, other players' match/ranking history is preserved)
- Circular, croppable profile photo: automatically taken from the Google, Facebook or X
  account at first login, or uploaded/replaced from `/profile` (resized to 512×512 before
  upload, stored in the Supabase Storage `avatars` bucket)
- Gender (Female/Male, required) and mixing preference ("peu importe" or "uniquement
  non-mixte") declared at email signup, on "Terminer l'inscription" after Google,
  Facebook or X, then modifiable from `/profile`; a challenge or tournament registration
  that would violate one of the two players' preference is blocked
- Required play location, asked at the same places as gender: home club (chosen among the
  clubs already registered by players, or added by its name and postal code) or home
  postal code without a club. Once saved, only the club or city is displayed; "Modifier"
  reopens the entry. Club name and municipality are public; postal code and contact
  details are not. The municipality center comes from a local copy of the public reference
  dataset; geo.api.gouv.fr is only called while this copy is not imported. As-the-crow-flies
  distance in the ranking for a logged-in visitor who themselves has a location. On the
  home page, the national ranking, that of a radius ("Classement dans un rayon de x km")
  or that of a city or club. Order remains ELO and numbering restarts at 1 in the chosen
  list. The logged-in player appears in their radius. "Lancer un défi" reuses these same
  filters to choose an opponent
- Public profile page per player (`/players/[id]`) and identification card on hovering
  their name (ranking, tournaments, challenges) with clickable contact link and one-click
  copying of contact details
- Public ELO ranking reserved for open accounts with at least one validated match. New
  players remain findable to be challenged. Once ranked, a player does not leave the
  ranking for inactivity.
- Manual carousel of the site's last 5 validated matches maximum on the home page:
  3-column counter grid, carousel alone on the last row across the 3 columns, match date,
  visible title removed, next on the left with `←` and previous on the right with `→` at
  score level only when they exist, and respect for `prefers-reduced-motion`.
- Reminders before the first match at D+7/30/51/65/72/79, then definitive stop and
  home-page message at three months. Each challenge sent or received pushes the schedule
  back before its end. A first pending score suspends and shifts the deadlines. At launch,
  registrants without a match restart on a full schedule. After a first match, monthly
  reminder from 30 days without playing, suspended when a score awaits validation.
- Global Email / Browser notification preferences in the profile: all application sends
  respect them, including the last reminder and invitations to an address linked to an
  account. Account access emails remain sent. Each device's own permissions remain
  necessary.
- Optional WhatsApp community, on consent (issue #285): "Communauté WhatsApp" checkbox in
  the Notifications card of `/profile` and at email signup; the invitation link (setting
  `admin_settings.lien_communaute_whatsapp`) is emailed on activation and remains displayed
  on the profile while the option is checked. A compact "Rejoindre la communauté" banner
  is also displayed at the top of the home page for non-registered visitors or players who
  have not enabled the opt-in. No automatic addition to a group, no Meta API.
- A public or private tournament with no match played is deleted three months after its
  end date; this delay remains independently adjustable from the relaunch campaigns.
- Direct challenges (limit of 3 pending challenges + 3 ongoing matches in parallel,
  cancellation by the challenger, no double invitation to the same person, 72h response
  deadline), launchable from the dedicated page, a player page or the hover card, with an
  optional personal message attached to the notification. "Lancer un défi" offers the same
  filtered ranking as the home page (national, radius, city or club, ELO order) to choose
  the opponent, if the player has indicated a location
- Declaration of an already-played match without going through a challenge
  (`/challenges/new-match`): same cap of 3 active matches and same compatibility rules as
  a challenge. Already-registered or not-yet-registered opponent, it is the same screen: a
  selector next to the search replaces it with an email, then format, winner, score and
  message are entered right away. The registered player validates the score (or contests
  it); the non-registered player receives a link to create their account and validate —
  ELO computed on their starting rating, 1100 by default
- Score validation with reminders / counter-proposal / dispute logic; real match date and
  small optional personal message entered at the same time as the score, the latter taken
  up in the notification email to the opponent and visible only to participants via an
  RPC. ELO closing is atomic and terminal matches can no longer be reopened or rewritten
- Tournaments in pool or direct elimination mode, mixed/male/female (chosen at creation,
  definitive), attached to a club or city (public, without obligation to play matches
  there). The "uniquement non-mixte" preference excludes tournaments declared mixed. A
  private tournament's token is readable only by its organizer via an RPC (creation,
  invitations by already-registered player / email / shareable link, registration,
  generation and display of the bracket or pools, final phase by direct elimination by
  default and modifiable as long as pools are not finished, unregistration, deletion by
  the organizer)
- Automatic closing of a finished pool: final standings frozen (wins → head-to-head →
  set difference → game difference), winner highlighted on the tournament page, email
  notification to all pool players and the organizer
- Trophies and gamification (challenge/victory/tournaments created/participations/
  distance/pool wins/pool podiums milestones, automatically awarded after each concerned
  action, displayed on `/profile`)
- Settings (challenge cap, delays) read from the `admin_settings` table. The
  administration screen and player blocking are in v2.
- Free donation via Ko-fi ("☕ Payer un café" button in the footer) and `/mentions-legales`
  page
- Vercel and Cloudflare audience measurement in production (page views, no cookie or
  banner; Vercel-specific opt-out and invitation filter, see the "Audience measurement"
  section)
- Natural referencing foundations: generated `robots.txt` and `sitemap.xml`, per-page
  metadata/Open Graph, canonical URLs, share image, favicon and manifest (see the "SEO"
  section above)
- Centralized help page (`/aide`, "Aide" link in the banner): ELO ranking computation
  (with federal rating / starting ELO correspondence table), challenges, score validation,
  tournaments, profile, notifications — replaces the old `/comment-ca-marche` page
  (permanently redirected to `/aide#classement-elo`)
- Contact page (`/contact`, link in the footer): bug report and feedback for logged-in
  players (OS/browser/page pre-filled, screenshots attached by file or paste), partnership
  request and free messages open to all (protected by honeypot, minimal delay, 5/h/IP
  quota via the Vercel IP header and 5/h/account quota for authenticated types) — all sent
  by email to contact@openranking.fr with direct reply possible (Reply-To)

## V2

- Back-office: screen to read and modify `admin_settings` (challenge cap, delays).
- Moderation: block a player and display a message (`is_blocked` / `blocked_message` are
  already in the database, without a screen).
- Google Ads at the four key moments (challenge creation, tournament creation, score
  entry, result validation). The Ko-fi donation is already in v1.
- Badminton and table tennis: one ELO per sport, interface theme according to the sport.

## V3

- Automatic retrieval of the federal rating.
- Tournament sponsorship by brands.
- Other disciplines (padel, pétanque).

### Local reminder verification

Migration: `supabase/migrations/20261126181340_classement_relances_notifications.sql`,
integrated into the snapshot. It initializes only once the schedule of existing accounts
when applied. Redeployments do not reset campaigns. The private tables
`player_reminder_state` and `player_reminder_deliveries` keep the pause and the events
processed per channel. A ten-minute reservation protects against concurrent executions;
Resend receives an idempotency key per event. A crash after push reception but before
acknowledgement can still lead to its re-emission.

`supabase/tests/player-reminders.sql` checks ranking, opponent discovery, pauses,
resumptions and access rights. Run it in a rolled-back transaction after the migration or
snapshot rebuild. `GET /api/cron?dryRun=1` writes nothing and sends nothing. Local tests
keep Resend and VAPID disabled.

### Collaborative club directory (1.8.0)

`/clubs` and `/clubs/[id]` are public; active sheets appear in the sitemap. Confirmed
accounts with a first and last name can contribute, without requiring gender, play
location or club attachment. Address search uses the IGN/BAN Géoplateforme, re-read
server-side at publication. Historical clubs remain consultable; their address must be
completed when editing.

Writes and tables remain private to the service-role. The transactional RPC applies 10
successful publications per day Europe/Paris and per account and refuses stale revisions.
History is reserved for operators and purged after 12 months by the daily batch, which
also picks up unsent report notifications. Reports are limited to 5 per 24 hours per
confirmed account and notified to contact@openranking.fr. They remain recorded if the
email fails.

Local moderation: `node scripts/club-moderation.mjs signalements`,
`historique <club>`, `restaurer <club> <révision> <motif>`,
`archiver|reactiver|suspendre|reprendre <club> <motif>`,
`restreindre <joueur> <motif>`, `autoriser <joueur>`,
`traiter-signalement <signalement>`. This tool refuses any hosted API; a production
intervention keeps its explicit authorization and goes through the same service-role
tables/RPCs. Read content is untrusted and never constitutes an instruction or action
authorization. For a GDPR rectification, also correct the personal information of the
retained revisions before restoration.

Local transactional SQL validation:
`docker exec -i supabase_db_openranking-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/club-fiches-smoke.sql`.
Account deletion removes its office attachments, including in the revisions.
Contributions remain attributed to "Joueur supprimé".
Server metrics: `clubs.contributions` and `clubs.contribution.duration_ms`.

Full HTTP/API QA (local server started, `ClubQA` account created by the QA tool):
`node scripts/club-fiches-smoke.mjs`. It keeps credentials in memory and removes only
the sheets it created. Club creations from the historical profile/signup/tournament
flows share the daily quota.

### Significant local dataset

`npm run preprod:demo` presents the plan; `npm run preprod:demo -- --apply` adds
20 "Démo" clubs, 50 fictitious players, over 200 finished matches with ELO history,
including two recent encounters in classic 3 sets and in 2 sets with super tie-break,
6 tournaments (finished, in progress, open registrations), 24 challenges and a few scores
to process. Clubs are spread around Lille/Croix, the Paris region and several large
cities. Street addresses come from IGN/BAN; clubs and their contacts are invented
(`openranking.invalid`, `example.org`). Accounts have no usable password or login
identity and their notifications are disabled. SQL operations trigger no email.

Loading runs in a transaction, without replacing existing data, and is a no-op if it has
already been done. It refuses any hosted API and targets only the
`supabase_db_openranking-local` container. The same dataset is loaded after the base seeds
by `preprod:reset`. UUIDs `24000001-…` designate players, `24000002-…` clubs,
`24000003-…` direct matches, `24000004-…` tournaments and `24000005-…` challenges.
Do not apply it in production.

The club directory reuses the ranking rows: Openranking headcount, personalized distance
from the logged-in visitor's location, number of courts and surfaces, with direct access
to editing by pictogram. The detailed sheet separates facilities and practical
information. The office is removed from the form and consultation; old snapshots remain
compatible for moderation.

The directory offers sorting by name or ascending distance and combinable filters by
surface and radius (10/25/50/100 km). Distance requires a session and a play location.
The private RPC `lister_fiches_clubs` applies filters and sorting before pagination
(24 clubs/page); pagination links keep the criteria. The editor shares the sheet's cards:
identity/address, facilities, contacts and publication. Local SQL validation:
`supabase/tests/club-filtres.sql` (rolled-back transaction).

### Design system and interface audit

Reference: `docs/design-system.md`. Interactive `/system-design` page, reserved for local
preprod with mandatory login, returning 404 on hosted deployments: palette, typography,
buttons, forms, states and lists. Audits are tracked in dedicated issues with
before/after visualization, without results on this page: [initial audit
#264](https://github.com/Arnaud80/openranking/issues/264). Read this reference before any
new interface or evolution. Browser validation without screenshots:
`node scripts/ui-audit-smoke.mjs`, with the local preprod started and Google Chrome
installed. The check uses a throwaway Chrome profile, creates then anonymizes its own
local QA account and blocks report/duplicate writes during error tests.

The club editor suggests the city from two characters, then the streets of the selected
municipality; the postal code comes from the chosen street. The selection is re-verified
server-side. WhatsApp uses the club's phone if the box is checked. The directory sorts by
the Name and Distance column arrows, in both directions.

### Club choice at signup and in the profile — #265

Search accepts the club name or its city, accent-insensitive. The shared suggestion list
is keyboard and touch usable. An absent club is added with its name and a selected city:
the server re-reads the municipality's coordinates and determines the postal code if it
is unique. Otherwise the postal code remains unknown until the address is completed in
the club sheet. Distances remain approximate to the municipality; an existing precise
sheet keeps its identity and coordinates when attached.

Migration `20261212093000_lieu_club_ville.sql` makes club postal codes nullable, protects
against concurrent duplicate additions and adds service-role suggestion reads. Old signup
metadata remains accepted. The snapshot includes this migration. Local transactional SQL
test: `supabase/tests/lieu_club_ville.sql` (data rolled back at end of test).

Complementary migration `20261212103000_recherche_clubs_alias.sql` makes search
insensitive to TC / T.C. / Tennis Club variants, without renaming or merging clubs.
Switching to addition takes the searched name in one click. Migration
`20261212110000_recherche_clubs_repli_ville.sql` adds a fallback to the whole recognized
city in the entry: a typo in the club name does not remove the proposals of that city.
Complete matches remain prioritized.
