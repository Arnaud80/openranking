# Accessibility audit — player selection (batch 1)

Support for the dedicated GitHub issue required by `docs/design-system.md`.

## Objective and scope

Make the selection of an opponent usable with the keyboard without changing the business
flow: the click on a row still chooses the player, the name keeps its
link and its hover card, and no challenge submission is performed during
the tests.

Compared screens: `/challenges/new?rayon=100`, local QA account
`SonarLotVisual Temporaire`, identical demonstration data, widths 1440
and 390 px. The QA account is fictitious and was anonymized after the captures.

## Findings and priorities

### P1 — Rejected profile promise kept in cache

`player-hover-card` reused a rejected promise and did not handle its
rejection. Fix: removal of the failing request and closing of the card;
the next opening relaunches the read. Browser proof: first call
Server Action deliberately interrupted, second hover successful.

### P1 — Selection impossible with the keyboard

Before: the rows and suggestions are `DIV` with `tabIndex=-1`.
After: the controls are `BUTTON` with `tabIndex=0`. Browser proofs:
Enter selects a row and a suggestion; the mouse click on a row
still works; the link of the name still opens `/players/[id]`.

### P2 — Label encompassing the whole list

Before: the `label` of « Ou chercher par nom » also contained all the
suggestions. After: a `useId` explicitly ties the label to the only search
field in the four flows using `PlayerSearchPicker`.

## Before / after visualization

### Ranking — 1440 px

Before:

![Ranking before at 1440 px](avant-classement-1440.png)

After:

![Ranking after at 1440 px](apres-classement-1440.png)

### Suggestions — 1440 px

Before:

![Suggestions before at 1440 px](avant-suggestions-1440.png)

After:

![Suggestions after at 1440 px](apres-suggestions-1440.png)

### Ranking — 390 px

Before:

![Ranking before at 390 px](avant-classement-390.png)

After:

![Ranking after at 390 px](apres-classement-390.png)

### Suggestions — 390 px

Before:

![Suggestions before at 390 px](avant-suggestions-390.png)

After:

![Suggestions after at 390 px](apres-suggestions-390.png)

## Additional checks

- `npx tsc --noEmit`.
- Four unit tests of the cache: deduplication, retry after rejection, profile
  `null` preserved and business invalidation.
- Lint, 477 Vitest tests, production build and `npm run preprod:check` with
  `npm ci --ignore-scripts`.
- Visual comparison desktop and mobile: no overlap of the suggestions,
  visible focus and preservation of the links.
