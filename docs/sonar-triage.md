# Sonar triage — Batch 1 "real risks"

Date: December 27, 2026. Analyzed base: commit `96d4c7d`.

This document keeps the review decisions so that an alert is not
"fixed" later without understanding the intentionally preserved behavior.
It does not replace the argued closure of alerts in SonarCloud.

## Fixes delivered in this batch

- `typescript:S9383` on `player-hover-card`: the rejected promise is handled and
  removed from the in-flight query cache. A unit test covers the retry
  after an error, and a browser test covers the failure then the second hover.
- `typescript:S1082` / `typescript:S6848` on player selections: the
  suggestions and the selection of a row use real buttons. The name link
  remains independent and mouse click on the row is preserved. Evidence:
  [UI audit before/after](ui-audit-lot1/README.md).
- `githubactions:S6505`: the workflows use `npm ci --ignore-scripts`.
  Installation, lint, tests, build and the preprod check pass
  with this option.
- `githubactions:S8233`: `actions: write` is no longer granted to the whole
  audit workflow; it remains only on `notify` for `actions/cache/save`.
- `javascript:S4036`: the local demo script resolves Docker in a
  fixed system PATH instead of inheriting a modifiable PATH.
- `typescript:S9011`: the club report buttons carry an explicit `type`,
  with no behavior change.

## Alerts intentionally left without code changes

- `javascript:S2189` in `scripts/ui-audit-smoke.mjs`: `paused` is modified by
  the WebSocket callback `socket.onmessage`, not in the body of the bounded loop
  that waits for this event. False positive lead to document in SonarCloud;
  do not remove the wait.
- `javascript:S2681` in `ui-audit-smoke.mjs` and `club-moderation.mjs`: the
  flagged statements are an early throw, an assertion after a loop
  and a deliberate return. Braces could clarify a future rewrite,
  but there is no demonstrated execution defect.
- `javascript:S2871` in `check-updates.mjs` and `importer-communes-geo.mjs`:
  the sorts operate on strings. Lexicographic sorting is desired for the
  reports and preserves the leading zeros of postal codes. Do not add a
  numeric comparator or a locale-dependent `localeCompare`.
- `typescript:S6852` / `typescript:S1082` in `recherche-lieu.tsx`: the keyboard
  is handled by the combobox with `aria-activedescendant` and `onKeyDown`.
  Adding `tabIndex` to the options would break this pattern.
- The `onClick={e => e.stopPropagation()}` of the modal cards do not make the
  card interactive: they are propagation guards, not commands.
  Do not turn them into buttons.

## Points requiring a separate review

- The semantic rules `typescript:S6819` and the `css:S7924` contrasts are
  neither fixed nor declared globally false positive in this batch. Any change
  must be compared against the actual rendering and follow the UI audit process.
- The two `run(...)` promises of the autosave fields still need to be made
  explicit with `void` in the TypeScript debt batch; `run` already captures
  the errors.

## Remote closure

This commit does not modify statuses in SonarCloud. During the next
administration pass, mark the retained false positives with a justification
and a link to this document, then rerun an analysis before commenting on the
ratings.

## Batch 2 "make the measurement reliable" — December 27, 2026

### Verified local results

- 57 Vitest test files, 503 tests pass. The LCOV contains the 189 expected
  sources (88 TSX, 81 TS and 20 MJS), with no parsing errors. The local
  Vitest report shows 20.26% statements, 17.58% branches, 17.78% functions
  and 20.65% lines: these are Vitest measurements, not yet remote
  SonarCloud measurements.
- The SQL runner has 26 unit tests and 97.95% of lines in this report. It sorts
  by code points, refuses `COMMIT` variants and enforces a terminal `rollback`;
  the success message of test 1.13.2 therefore precedes this rollback. The
  four `supabase/tests/*.sql` files pass on the rebuilt snapshot, with an
  identical `auth.users` account count before/after; `preprod:check` passes.
- `vitest.config.ts` transforms JSX only for Vitest. Without this setting,
  87 TSX files were excluded from the LCOV with exit code 0 despite the logged
  errors; this partial measurement must not be reused as a reference.

### CI analysis scope

- Checkout with full history, `SonarSource/sonarqube-scan-action` action
  pinned at v9.0.0 and quality gate wait. A missing token on an expected
  analysis fails the CI; a fork PR only displays a visible skip.
- Both scopes are explicit (`sonar.sources=.` and `sonar.tests=.`):
  without declared sources, only the tests are indexed. Since wildcards are
  forbidden in `sonar.tests`, the root patterns in `sonar.test.inclusions`
  target only `src/**/*.test.ts`, `src/**/*.test.tsx`,
  `scripts/**/*.test.mjs` and `supabase/tests/**/*.sql`, without classifying
  the other SQL scripts.
- Local/sensitive artifacts and `design/**` are excluded. Only `schema.sql`
  is excluded from CPD because it consolidates the migrations. The migrations
  remain analyzed.
- `plsql:S1192` is ignored only on `schema.sql`, `supabase/tests/**` and
  `supabase/seed*.sql`. Occurrences in the migrations are not masked.
- The root configurations `vitest.config.ts` and `next.config.mjs` are excluded
  from coverage, not the application pages. Running the SQL tests does
  not produce a PL/SQL coverage percentage.

### Remote validation

Validation happens on the delivery PR: check the scanner's authentication,
the quality gate and the metrics actually published in SonarCloud.
Autoscan must remain disabled as long as this CI chain is used. The local
Vitest measurements must not be presented as remote results before
this verification.

## Batch 3 "targeted tests" — December 28, 2026

### Finding and scope

- The post-merge `main` run `52187762937` was failing only on
  `new_coverage=72.62569832402235`, below the 80% threshold. The New code
  scope of the long-lived branch contained 94 lines, of which 21 without
  coverage.
- The added tests target real behaviors: failure then retry of the hover,
  cache invalidation after a challenge, selection of a row, choice of a
  suggestion, types of the report buttons and association of labels with
  the fields in the match, challenge and tournament forms.
- The three lines of `src/app/page.tsx` and the two lines of
  `scripts/preprod-demo.mjs` remain without a dedicated test: refactoring them or
  writing assertions on their text alone to raise the percentage would
  be artificial. No threshold, New code scope or exclusion is modified to
  hide this remainder.

### Tests and local results

- `jsdom@31.3.0` is pinned as a development dependency, compatible with Node
  26. The components and their event handlers are real; only the
  Next boundaries and the Server Actions are simulated.
- Nine tests are added in `src/components/accessibilite-interactions.test.tsx`
  and one in `scripts/preprod-sql-tests.test.mjs`. The latter spies on
  `process.loadEnvFile` to verify the default path without reading any secret
  or contacting a database.
- 58 Vitest test files and 513 tests pass. The LCOV still contains the
  189 expected sources (88 TSX, 81 TS and 20 MJS), with no parsing errors. The
  global local report rises to 22.88% statements, 20.54% branches,
  20.93% functions and 23.53% lines; the SQL runner has 27 tests and 100% of
  lines in this report.
- These values remain local. The remote quality gate fix must be
  verified on the PR from the `new_coverage` published by SonarCloud, not
  inferred from the global Vitest percentage.

### Remote validation — release 1.15.3

- The `main` run `52239719473` and the Vercel deployment are green. SonarCloud
  publishes `new_coverage=87.15083798882682` and an OK quality gate on `main`;
  six lines of this period remain uncovered.

## Batch 4 "reliability" — December 28, 2026

### Code fix and tests

- Seven `run(...)` calls became `void run(...)`: four in
  `genre-preferences-card.tsx`, one in `autosave-select-field.tsx`, one in
  `autosave-text-field.tsx` and one in `coordonnees-autosave.tsx`.
- `useSectionStatus.run` already intercepts rejections, displays the error and
  returns a `SaveResult`. The `void` makes explicit the choice not to await
  this promise in a DOM handler; it does not change the behavior.
- Eight jsdom tests in `src/components/profile-autosave.test.tsx` exercise the
  four gender choices, the select and the blur of the text/phone fields, with
  resolved and rejected saves. They check the business calls and the
  « Sauvegardé » or « Erreur d'enregistrement » statuses.

### SonarCloud closures to perform manually

The commit does not modify any remote status. For each issue, open the detail,
choose the indicated resolution and paste the justification with a link to this
document.

- `javascript:S2189`, issue `AaK4pjO32VTjpFXHB4u7`,
  `scripts/ui-audit-smoke.mjs:42` — resolution **False positive**. Justification:
  `paused` is assigned in the `socket.onmessage` callback upon reception of
  `Fetch.requestPaused`. The `waitPaused` loop waits precisely for this
  asynchronous event; modifying it would remove the synchronization instead of
  fixing a defect.
- `javascript:S2871`, issues `AaK4pjOs2VTjpFXHB4ub` and
  `AaK4pjOs2VTjpFXHB4ud`, `scripts/check-updates.mjs:58` — resolution **Accept**.
  Justification: the lexicographic sorting of `findings` and `errors` is
  deliberate to produce a deterministic report. A numeric comparator or a
  locale-dependent `localeCompare` would degrade this contract.
- `javascript:S2871`, issue `AaK4pjO42VTjpFXHB4vA`,
  `scripts/importer-communes-geo.mjs:104` — resolution **Accept**. Justification:
  postal codes are five-digit strings; lexicographic sorting
  preserves leading zeros and a stable order, without numeric conversion.

### Expected result and limits

- After the next analysis of the fix, the seven `typescript:S9383` should
  be resolved: 22 bugs before the batch, then 15. After the four argued
  closures above, 11 should remain, all `typescript:S1082`. These counts and
  the reliability rating must be measured, not assumed.
- The 11 `typescript:S1082` fall under a dedicated UI audit with before/after
  evidence; they are not turned into buttons or keyboard handling in this
  batch.
- The 670 code smells and the 9.6% global duplications remain out of scope.
  No rule is disabled and no alert is masked in the code.
