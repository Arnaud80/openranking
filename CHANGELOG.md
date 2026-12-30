# Changelog

All notable changes to Openranking are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project adheres to [SemVer](https://semver.org) from
version 1.0.0 onwards. The history of 0.x versions (iterations preceding the
public launch) remains available in the Git history.

## [Unreleased]

## [1.15.5] - 2026-12-30

### Added

- Quality badges at the top of the README (CI, SonarCloud quality gate, coverage,
  bugs, vulnerabilities, security rating).
- All public documentation translated to English (README, CONTRIBUTING, CHANGELOG
  and docs/); literal product strings (UI labels, email subjects, CLI subcommands)
  remain in French.

## [1.15.4] - 2026-12-28

### Fixed

- The seven profile autosave `run(...)` save calls are explicitly
  marked with `void`; rejections remain caught and displayed with no change
  in behavior.

### Added

- Eight jsdom tests cover the successes and errors of the gender choices, the
  select and the text/coordinates fields.
- Documented justifications for closing `javascript:S2189` as a false positive
  and the three `javascript:S2871` as accepted sort choices in SonarCloud.

## [1.15.3] - 2026-12-28

### Added

- Nine React interaction tests with jsdom for the Sonar lines of the player
  hover, ranking selection, suggestions and form labels; jsdom 31.3.0 is a
  development-only dependency.
- A test of the default loading of `.env.local` in the SQL runner, with a
  spy on `process.loadEnvFile` and no database execution.

## [1.15.2] - 2026-12-27

### Fixed

- Explicit declaration of `sonar.sources` to index the application sources
  in addition to the tests in the SonarCloud analysis.

## [1.15.1] - 2026-12-27

### Fixed

- Declaration of the SonarCloud tests: directories in `sonar.tests` and
  patterns in `sonar.test.inclusions`, without classifying SQL scripts
  outside `supabase/tests/`.

## [1.15.0] - 2026-12-27

### Added

- SonarCloud analysis in CI with a blocking quality gate, Vitest/LCOV coverage
  of all application source files and automated execution of transactional
  SQL tests.
- Local `npm run test:sql` runner with target, transaction and notification
  safeguards, covered by unit tests.

### Security

- The expected Sonar analysis explicitly fails if `SONAR_TOKEN` is absent;
  fork PRs are reported without receiving any secret.

## [1.14.4] - 2026-12-27

### Fixed

- Player card: a network error no longer poisons the cache and the next
  hover can succeed.
- Opponent selection usable by keyboard, with search labels explicitly
  associated with the fields and the name link preserved.

### Security

- CI install without npm lifecycle scripts, `actions: write` permission
  limited to the notification job, and fixed system PATH for the local
  Docker script.

## [1.14.2] - 2026-12-27

### Changed

- The « Rejoindre la communauté WhatsApp » banner is now compact and placed
  at the top of the home page, following the model of the notifications
  banner.
- This banner is only displayed to visitors who have not yet joined the
  community.

## [1.14.1] - 2026-12-27

### Added

- Project published as open source: AGPL-3.0 license and contribution
  guide (`CONTRIBUTING.md`).

## [1.14.0] - 2026-12-27

### Added

- Cloudflare Web Analytics audience measurement in production, in addition
  to Vercel Analytics.

## [1.13.2] - 2026-12-26

### Security

- Platform hardening: sensitive writes (scores, ELO ranking, profiles) are
  more tightly controlled server-side.

## [1.13.1] - 2026-12-26

### Fixed

- Club creation form: explicit validation via a « Valider ce club » button
  and pre-filled reopening when editing.

## [1.13.0] - 2026-12-26

### Added

- Contextual club creation: the creation button only stands out when the
  search returns no results.
- A notice recalling that creating a club publishes a public listing in the
  collaborative directory.

## [1.12.0] - 2026-12-26

### Added

- Optional WhatsApp community, on explicit consent: checkbox at sign-up
  and in the profile, invitation sent by email. No automatic addition
  to a group.

## [1.11.0] - 2026-12-19

### Changed

- The latest matches carousel spans the full width of the home page
  statistics grid.

## [1.10.0] - 2026-12-19

### Added

- Carousel of the three latest validated matches on the home page (#262).

## [1.9.3] - 2026-12-19

### Security

- Vite update fixing a vulnerability (advisory GHSA-p4f5-76q4-ffq7).

## [1.9.2] - 2026-12-12

### Security

- Supabase clients update and session management hardening.

## [1.9.1] - 2026-12-12

### Security

- Hardening of development tools and continuous integration workflows
  (#259).

## [1.9.0] - 2026-12-12

### Changed

- Simplified club choice at sign-up and on the profile: search with
  suggestions and guided creation of a listing if the club is absent (#265).

## [1.8.0] - 2026-12-06

### Added

- Collaborative club directory: public listings viewable by everyone,
  enrichable by signed-in players, with search by name and by distance
  (#240).

## [1.7.0] - 2026-11-27

### Changed

- The ranking only includes players after their first validated match.

### Added

- Progressive follow-up campaign to guide new signups toward their first
  match, and notification preferences (email, browser notifications) in
  the profile.

## [1.6.1] - 2026-11-25

### Security

- Security fixes: Next.js and PostCSS update.

## [1.6.0] - 2026-11-22

### Added

- Daily monitoring of dependency and Node.js version updates.

## [1.5.1] - 2026-11-21

### Changed

- Development environment: local Supabase stack via Docker.

## [1.5.0] - 2026-11-17

### Changed

- Score emails identify their recipients and invited players are followed
  up.

## [1.4.0] - 2026-11-14

### Added

- Player search by first name or last name in the ranking filters.

## [1.3.0] - 2026-11-13

### Changed

- The choice of a challenge's opponent uses the same filtered ranking as
  the home page (national, radius, city or club).

## [1.2.1] - 2026-11-13

### Fixed

- Sign-up no longer depends on an external geocoding service: municipalities
  are resolved from a local copy.

## [1.2.0] - 2026-11-07

### Added

- Direct reply to the other player from challenge and tournament match
  emails.

## [1.1.0] - 2026-11-07

### Added

- Vercel Analytics audience measurement in production, with no cookie or
  banner.

## [1.0.0] - 2026-11-07

### Added

- Public launch of the service as version 1.0.0.
