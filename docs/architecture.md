# Technical architecture

This document describes Openranking's internal architecture for contributors
who want to understand how the project works before modifying code.
It complements [CONTRIBUTING.md](../CONTRIBUTING.md) (installation, conventions,
workflow) without replacing it.

The source of truth for the database is
[`supabase/schema.sql`](../supabase/schema.sql); incremental changes
are in [`supabase/migrations/`](../supabase/migrations/). The version history
is in [CHANGELOG.md](../CHANGELOG.md).

## 1. Overview

- **Frontend and backend**: Next.js 15 (App Router), strict TypeScript. Pages
  are Server Components by default; interactions go through
  Server Actions declared inline in `page.tsx` (no separate
  `actions.ts` files).
- **Database and authentication**: Supabase (PostgreSQL + Auth +
  Row Level Security).
- **Hosting**: Vercel. The GitHub Actions CI (lint, tests, LCOV coverage,
  build, preprod check and SonarCloud) runs on every PR with
  `npm ci --ignore-scripts`; deployment is handled by Vercel's native
  Git integration.
- **Tests**: Vitest for pure functions and React components with
  jsdom, transactional SQL tests in `supabase/tests/`, run by
  `scripts/preprod-sql-tests.mjs`.

In the daily audit, the npm cache is disabled and `actions: write` is limited
to the `notify` job, which saves the deduplication fingerprint. Sonar alert
triage decisions are recorded in [sonar-triage.md](sonar-triage.md).

A constant organizational rule: **business logic lives in `src/lib/`,
never inline in pages**. Pure functions (ELO engine, score validation,
formats, dates) are unit tested.

The project is single-sport (tennis) in this iteration, but sports profiles
and the theme are structured for future multi-sport support.

Repository structure:

```
src/
├── app/              # Next.js pages (App Router) + inline Server Actions
├── components/       # React components reused by multiple pages
├── lib/              # Business logic, helpers, Supabase clients
│   ├── supabase/     # The 4 clients (server, client, admin, public)
│   ├── elo.ts        # ELO engine (pure functions)
│   ├── score.ts      # Tennis score validation (pure functions)
│   └── ...
supabase/
├── schema.sql        # Full schema (source of truth)
├── migrations/       # Incremental migrations
└── tests/            # SQL tests
scripts/              # Utility scripts (QA, imports, checks)
docs/                 # Documentation (design system, architecture)
```

### Continuous measurement chain

- `vitest.config.ts` includes all `src/` and `scripts/` sources in the
  V8 coverage, not just the files loaded by the tests. The automatic
  JSX transform is specific to Vitest, because Next keeps `jsx: "preserve"`.
- `npm run test:coverage` writes `coverage/lcov.info`; `sonar-project.properties`
  forwards it to SonarCloud. The only coverage exclusions are the two
  root configuration files, never the application pages. Component tests use
  the jsdom environment declared in their test file.
- `npm run test:sql` discovers SQL files sorted by code points, preserves
  an already-bounded transaction with a terminal `rollback`, adds
  `begin`/`rollback` if needed and refuses ambiguous structures or any
  `COMMIT`. The target is strictly local and the role is `supabase_admin`.
  SQL execution is an integration check, not a PL/SQL coverage measurement.
- The CI waits for the Sonar quality gate and fails if `SONAR_TOKEN` is missing
  on a push or a PR from the same repository. Forks are flagged without
  receiving the secret. Autoscan must be disabled in SonarCloud before the
  first scan of this CI.

## 2. Supabase clients and authentication

Four clients coexist, **not interchangeable**:

| Client | File | Usage |
|---|---|---|
| Server (cookies) | `src/lib/supabase/server.ts` | Server Components and Server Actions; user session via cookies |
| Browser | `src/lib/supabase/client.ts` | Client Components (e.g. login form) |
| Admin (service-role) | `src/lib/supabase/admin.ts` | Privileged server operations that bypass RLS (match closure, administration) |
| Public (anonymous) | `src/lib/supabase/public.ts` | Public reads outside a session (sitemap, robots), without cookies to remain static |

Since Next.js 15, `cookies()` and `headers()` are asynchronous:
server-side `createClient()` is `async`.

**Authentication**: OAuth (Google, Facebook, X) and email/password, via
Supabase Auth. A PostgreSQL trigger (`handle_new_user`) automatically creates
the `public.users` row and the sports profile at first login — without
it, nothing else works. Protected pages redirect to
`/login?next=<chemin>` and a middleware enforces profile completion
(first name, last name, gender, place of play) before accessing the rest of
the application.

## 3. ELO engine

`src/lib/elo.ts` — pure functions, unit tested (`elo.test.ts`):

- `expectedScore`: expected score based on the rating gap (classic ELO
  formula).
- `kFactorFor`: **K = 32** below 20 matches played, **K = 16** beyond.
  The K factor is public and documented for players (page `/aide`).
- `computeNewRatings`: computes the new ratings of both players.

The initial ELO is derived from the declared federal ranking via the
`federal_ranking_elo_mapping` table; failing that, the default value is **1100**
(`ELO_INITIAL_PAR_DEFAUT`). This constant is duplicated in the SQL trigger
`handle_new_user`: any change must be reflected on both sides.

Each match closure writes an `elo_history` row with the rating before
(`elo_avant`) and after: this is what allows displaying a player's
progress and the curve of their latest matches.

The public ranking is read via the `get_classement_tennis` RPC (paginated,
sorted by descending rating), which excludes deleted and unconfirmed
accounts server-side — client-side filtering would distort the pagination.

## 4. Lifecycle of a score

`src/lib/score.ts` (validation, tested pure functions) and
`src/lib/matches.ts` (lifecycle):

1. **Entry**: all input surfaces go through the shared
   `ScoreEntryForm` component (format validation, help tooltip, confirmation
   popup). Supported formats: classic 2 winning sets, or with a super
   tie-break in the 3rd set. Each set must be a legal tennis score
   (6-0 to 6-4, 7-5, 7-6), and a 3rd set is only possible if the first two
   are split 1-1.
2. **Winner derived from the score**: never provided by the client —
   `vainqueurScore` recomputes it server-side from the stored score.
3. **Validation**: the opponent validates, counter-proposes or disputes. Past a
   delay (72 h by default, adjustable in `admin_settings`), the daily batch
   sends a reminder then validates automatically.
4. **Closure**: `applyEloAndClose` calls the `close_match_with_elo` RPC
   (service-role) which writes both profiles, both histories and the
   terminal status **in a single transaction**, under locks, after
   re-checking the actors and the previous ratings.
5. **Retirement** (« Abandon » checkbox): reverses the logic — the winner is
   then the other player and the score follows a relaxed format.

**Invariants**: a match in `litige` never reaches the ELO computation (it is
excluded, not merely paused); terminal statuses (`valide`,
`valide_auto`, `annule`) are immutable; a proposer never validates their
own score.

## 5. Tournaments

`src/lib/tournaments.ts` and `src/lib/pools.ts`:

- **Two formats**: pools (`poule`) or direct elimination
  (`elimination_directe`), chosen at creation.
- **Registrations**: already-registered player, email invitation (single-use
  token), or regenerable shareable link. Any mixed-gender setting is fixed
  at creation and verified at each registration.
- **Draw**: the `generate_tournament_matches` RPC (security definer)
  generates the matches and locks registrations once the bracket is published.
- **Pool closure**: when all matches in a pool are terminal,
  the `cloturer_poule_si_terminee` RPC computes the final standings **on the
  SQL side** (wins, head-to-head, set difference, game difference) —
  never provided by the client. Pool trophies are awarded on this
  occasion.
- **Final phase**: once all pools are closed, the qualifiers
  feed a direct-elimination bracket with a deterministic draw (two
  qualifiers from the same pool placed in opposite halves).

## 6. Scheduled batches

`src/lib/batch.ts`, triggered daily by Vercel Cron on
`GET /api/cron` (protected by a secret, fails closed in production):

| Batch | Role |
|---|---|
| `autoRefuseExpiredChallenges` | Expires challenges with no response past the deadline |
| `runScoreValidationBatch` | Reminds then automatically validates pending scores |
| `runMatchNonJoueBatch` | Reminds about matches never played, then cancels them past 30 days |
| `runTournamentDrawBatch` | Generates the draws of tournaments whose deadline has passed |
| `sendTournamentMatchReminders` | Daily reminder to players with a tournament match to play |
| `expireStaleTournamentInvites` | Expires stale tournament invitations |
| `expireStaleMatchProposals` | Expires stale score proposals |
| `runPlayerRemindersBatch` | Reminder campaigns toward the first match, then monthly reminder |
| `runTournoisVidesBatch` | Deletes tournaments with no match played past a delay |
| `runPoolClosureBatch` | Safety net for pool closure |

Design rules: **per-row isolation** (a try/catch per element — a
failing row must never interrupt the whole run) and **`dryRun` mode**
(`?dryRun=1`) which simulates each write and each email without mutating
anything. An execution report email is sent to the site's contact address
after each real run.

Application notifications combine email (Resend API, soft failure:
an outage never blocks the business action) and browser notifications
(web push).

## 7. Data model

Main tables (full detail: `supabase/schema.sql`):

| Table | Role |
|---|---|
| `users` | Profile: identity, contact details, place of attachment (club or home) |
| `sport_profiles` | ELO rating, K factor, match count — per player and per sport |
| `elo_history` | Rating history (before/after each match) |
| `matches` | Single table for all matches: from a challenge, a tournament or declared directly |
| `challenges` | Challenge requests between players |
| `tournaments`, `tournament_participants`, `tournament_pools` | Tournaments, registrations, pools |
| `invitations`, `match_proposals` | Invitation tokens (challenge, tournament, score) for non-registered users |
| `clubs` | Collaborative club directory |
| `trophies`, `user_trophies` | Trophy catalog and awarding |
| `admin_settings` | Adjustable thresholds (delays, ceilings) |
| `push_subscriptions` | Browser notification subscriptions |
| `federal_ranking_elo_mapping` | Federal ranking → initial ELO mapping |
| `communes_geo` | Local copy of municipalities for place resolution |

Points of attention:

- `public.users` is **not** publicly readable: displayed names
  go through dedicated RPCs (`get_public_profiles`, `get_classement_tennis`).
- Account deletion is an **anonymization** (+ ban), never
  a `DELETE`: cascading foreign keys would destroy the history of
  other players.
- `matches` is shared by three origins (challenge, tournament, direct
  declaration): active match counters filter on `tournament_id`
  rather than on `challenge_id`.

## 8. Security — principles

Security is **by default**, not a final pass. The principles
(developed in [CONTRIBUTING.md](../CONTRIBUTING.md)):

1. **Server-side authorization, always**: each Server Action checks
   `getUser()` and participation in the resource; never trust
   an identifier provided by the client. RLS is the last line of defense,
   never the only one.
2. **`security definer` RPCs**: explicit `revoke`/`grant` — never
   executable by `anon`, except legitimate public reads (ranking,
   public profiles).
3. **Sensitive columns** protected by `BEFORE UPDATE` triggers and column
   privileges (RLS does not provide column-level granularity).
4. **Redirects** from `?next=` validated by `cheminInterneSur()`
   (anti open-redirect).
5. **User data in emails** escaped (`echapperHtml`).
6. **`/api/cron` fails closed** if its secret is missing in production.

To report a vulnerability: **do not open a public issue**, write to
contact@openranking.fr.
