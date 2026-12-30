# Contributing to Openranking

Thank you for your interest in Openranking! This guide helps you set up your development environment and understand the project's conventions.

## License

Openranking is distributed under **GNU Affero General Public License v3.0 (AGPL-3.0)**. By contributing, you agree that your contributions will be distributed under this same license. Read the [LICENSE](./LICENSE) file for details.

**In short**: if you modify Openranking and deploy it as a network service (SaaS), you must publish the source code of your modified version.

## Tech stack

- **Frontend/Backend**: Next.js 15 (App Router), TypeScript
- **Database & Auth**: Supabase (PostgreSQL + Auth + Row Level Security)
- **Hosting**: Vercel
- **CI**: GitHub Actions (lint, tests, coverage, build, preprod check and SonarCloud on every PR)
- **Tests**: Vitest (pure functions and React components with jsdom) and transactional SQL tests

## Prerequisites

- **Node.js 26** (see `engines.node` in `package.json`)
- **Docker** running (for the local Supabase stack)
- **Git**

## Local installation

```bash
# 1. Clone the repo
 git clone https://github.com/Arnaud80/openranking.git
 cd openranking

# 2. Install dependencies
npm ci

# 3. Start the local Supabase stack + load the schema and seeds
npm run preprod:start

# 4. Start the dev server
npm run dev
```

- **Site**: http://localhost:3000
- **Supabase Studio**: http://127.0.0.1:54323
- **Local Auth mailbox**: http://127.0.0.1:54324
- **Supabase API**: http://127.0.0.1:54321

### Useful commands

```bash
npm run preprod:check       # Checks local API, RLS, sign-up, login
npm run preprod:stop        # Stops the stack (data preserved)
npm run preprod:reset -- --confirm-local-reset  # Resets the local database + reloads the seeds
npm run build               # Production build (what CI runs)
npm run lint                # Lint Next.js
npm test                    # All Vitest tests
npm run test:coverage       # Tests + coverage/lcov.info (all source files in src/ and scripts/)
npm run test:sql            # SQL tests on the local stack, rolled-back transactions
npx vitest run src/lib/elo.test.ts   # A single test file
npx vitest run -t "test name"       # A single test by its name
```

### Configuration

The `preprod:start` script automatically generates `.env.local` with the local keys. For hosted configuration (production), copy `.env.example` to `.env.local` and fill in the values from your Supabase dashboard.

**Important environment variables** (see `.env.example` for details):

| Variable | Description |
|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | URL of your Supabase project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key (server only, never exposed to the client) |
| `SUPABASE_IMAGE_HOSTS` | Supabase hosts allowed for next/image (comma-separated list) |
| `RESEND_API_KEY` | Resend API key for transactional emails (optional locally) |
| `CRON_SECRET` | Secret to secure `/api/cron` (required in production) |

## Development workflow

### Branches

- `main` — production (automatically deployed to Vercel)
- `develop` — integration branch (preprod)
- `feature/xxx` — new features (created from `develop`)
- `fix/xxx` — bug fixes (created from `develop`)

### Pull Requests

1. Create your branch from `develop`: `git checkout -b feature/ma-feature develop`
2. Make your changes following the conventions below
3. Check that everything passes: `npm run lint && npm test && npm run test:coverage && npm run test:sql && npm run build`
4. Push your branch and open a PR **to `develop`** (never to `main`)
5. CI (lint, tests, coverage, build, preprod check and SonarCloud) must pass before merging

The CI install uses `npm ci --ignore-scripts`: npm lifecycle scripts
are not executed. This full chain must be verified locally after
any dependency change.

### Code conventions

- **Strict TypeScript** — no implicit `any`
- **Inline Server Actions** in `page.tsx` (no separate `actions.ts` files)
- **Business logic in `src/lib/`**, not inline in pages
- **Unit tests** for every pure function (score, ELO, validation, etc.)
- **Security by default**: every authorization checked server-side, never blind trust in a client-provided `id`

### Project structure

```
src/
├── app/              # Next.js pages (App Router) + inline Server Actions
├── components/       # Reusable React components
├── lib/              # Business logic, helpers, Supabase clients
│   ├── supabase/     # Supabase clients (server, client, admin, public)
│   ├── elo.ts        # ELO engine (pure functions)
│   ├── score.ts      # Tennis score validation (pure functions)
│   └── ...
 supabase/
├── schema.sql        # Full schema (source of truth)
├── migrations/       # Incremental migrations
├── seed_preprod.sql  # Demo data for local preprod
└── tests/            # SQL tests
scripts/              # Utility scripts (QA, import, etc.)
```

## Security

This project handles personal data (player profiles, matches, ELO). Security is **by default**, not a final step:

- **Every authorization is verified server-side** — Postgres RLS is the last line of defense, never the only one
- **Server Actions check `getUser()`** and that the acting user owns/participates in the resource
- **`security definer` functions** have explicit `revoke`/`grant` — never executable by `anon` except for legitimate public read
- **Sensitive columns** are protected by `BEFORE UPDATE` triggers + column privileges
- **Redirects** from `?next=` go through `cheminInterneSur()` (anti open-redirect)
- **User data in emails** is escaped with `echapperHtml()`
- **`/api/cron` fails closed** (503) if `CRON_SECRET` is missing in production

If you discover a security flaw, **do not open a public issue**. Contact the maintainer directly at contact@openranking.fr.

## Tests

- **Unit tests**: Vitest (`npm test`).
- **Component tests**: add `/** @vitest-environment jsdom */` at the top of the
  file, mount the component with `createRoot` and `React.act`, then interact
  with the DOM. Mock `next/navigation`, `next/link` and Server Actions at the
  test boundaries, without replacing the component under test.
- **Coverage**: `npm run test:coverage` produces `coverage/lcov.info` for all
  source files in `src/` and `scripts/`, including those without tests; only tests and declarations are
  excluded. The `coverage/` directory is ignored by Git.
- **SQL tests**: after `npm run preprod:start`, `npm run test:sql` runs all files in
  `supabase/tests/` with `supabase_admin` and `ON_ERROR_STOP=1`. The runner refuses non-local
  targets, real notifications and `COMMIT`s; each file is processed in a
  rolled-back transaction. `SUPABASE_SQL_TEST_DATABASE` can select a throwaway database with a validated name
  on the same local container (`postgres` by default), never a hosted project.
- **CI**: lint + Vitest and SQL tests + coverage + build + preprod check + SonarCloud.
  Fork PRs display an ignored Sonar analysis rather than receiving the secrets.

Before submitting a PR, check that:
```bash
npm run lint             # passes
npm test                 # passes
npm run test:coverage    # passes and produces the LCOV
npm run test:sql         # passes on the local stack
npm run build            # passes
```

## Documentation

- **README.md** — project overview
- **docs/architecture.md** — technical architecture (Supabase clients, ELO engine, lifecycle of a score, tournaments, batches, data model)
- **docs/design-system.md** — design system (colors, components, CSS classes)
- **CHANGELOG.md** — version history
- **/aide** (in the app) — user documentation

## Questions?

Open an issue on GitHub or contact contact@openranking.fr.
