# Openranking design system

Design and implementation reference, version 1 — December 6, 2026.
Living page: `/system-design`, local preprod only, with mandatory sign-in.
On hosted deployments, this route returns 404. Style source: `src/app/globals.css`.
This document must be read before any interface creation or modification,
at every session. It is versioned in the repository with the page, its components and
its styles; any evolution of the reference must be committed with its code.
`AGENTS.md` imposes this reading on subsequent sessions, without relying on the chat.

## Foundations

The home page and its ranking constitute the reference visual language: light
background, tennis green, yellow accent reserved for important actions, white
cards, page titles and sections following the existing classes. Do not invent a
new palette or font for a screen.

Colors: `--primary` #123f2b, `--accent` #d9e64e, `--bg` #f4f6f0,
`--primary-soft` #e7efe4, `--text` #16211b, `--text-2` #5b6a61.
`--card-border`, `--row-border`, `--btn-border` distinguish the separators.
`--up` and `--down` are semantic; always pair their color with a text.
`--text-3` is a historical token too light for active small text: 2.80:1
on the background and 3.04:1 on white. Use `--text-2` for readable
help texts (5.24:1 on the background). Disabled controls are a distinct case.

Typography: a single h1 `.page-title`, then h2 `.section-title`, h3 for the
subsections. `.eyebrow` announces the context, `.text-note` carries the help texts.
Use the font inherited from the layout; no inline size/color.
Spacing: 4 px grid, with 8/12/16 between close elements, 24 between cards,
32 for large sets. Reuse the layout classes.

## Templates and content

An application page uses `.page.page--wide`, `.page-head`, then `.card` elements.
Authentication screens keep their narrow `.auth-page` template, within
a `.page` wrapper; do not rely on the implicit compatibility template.
Notices use `.page-notice`, introductions `.card-intro`, and card
titles `.card-section-title` / `.card-section-head`.
A dense list uses `.ranking-card`, `.ranking-head`, `.ranking-cols` and
`.ranking-row`. The name leads to the detail; a separate icon allows editing.
Pagination preserves filters and sorting; the filter applies before pagination.
Sorting is in the header with ↑/↓ and `aria-sort`, not in a separate selector.

## Actions and states

- Primary action: `.pill.pill--accent` (compact), `.cta.cta--accent` (full width).
- Secondary action / Annuler: `.pill.pill--outline`. A link navigates, a button acts.
- Edit: understated SVG, accessible label and target of at least 36 px; aim for 44 px on touch.
- Inactive: real `disabled` attribute, gray appearance, `not-allowed` cursor.
- Legacy `.btn-primary` buttons are replaced by these shared variants.
- Loading: `.pill--loading` and `.spinner` ONLY during the operation.
  The waiting cursor at rest is forbidden. Disable double submissions.
- Success/error: explicit text and `role=status` / `role=alert`; do not rely on color.
- Respect `prefers-reduced-motion`. Any new animation must have its reduced variant.

## Forms

Stacked forms use `.form-stack` (shared spacing and controls)
and optionally `.form-stack--compact` (440 px). Separate labels keep
`htmlFor` / `id`. Use `.form-errors` with `role=alert` and `.form-success` with
`role=status`. Help texts use `.text-note`; `.form-help` brings them closer to the field.
Each field has a visible label. Group fields by intent within
cards, without decorative mixing of styles. Mark the minority of fields:
« obligatoire » if only a few fields are, « facultatif » in a mostly
mandatory flow. No asterisk, no placeholder as the only label.
A missing field carries `aria-invalid` and `.field--manquant`; an incorrect value
receives a `.field-error` explanation. Server-side control is mandatory.

Suggestions appear after a typing pause, remain usable with the
keyboard (Tab/Enter), have a search state and cannot reuse a
response that has become stale. In the ranking, focus stays in the combobox: arrows to browse,
Enter to choose, Escape to close, Tab to exit. `aria-activedescendant`
references the active option, each option indicates `aria-selected`, and a status
announces loading, result count and errors. Reset the selection
when the input or results change; do not validate a stale suggestion.
Selecting the city resets street and postal code.
Streets are filtered by municipality code, the postal code derives from the chosen street.
A WhatsApp checkbox uses the club's phone; it does not create a second number.
The publication confirmation conditions the activation of the save button.

## Accessibility and responsive

Visible focus for all actions. A standalone icon has an accessible name; the
decorative icons are hidden from assistive technologies. Keep the actions
and the essential content at 390 px, without horizontal document scrolling. Do not
hide sorting on mobile. Tables may adapt their layout without
losing the accessible labels. Help texts are not solely tooltips.
WCAG AA target contrast: 4.5:1 for body text, 3:1 for large text.
Reference: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html.

## Verifying a UI evolution

Check rest, focus, loading, error, empty, disabled and success; desktop view
and mobile view; anonymous and signed-in visitor if permissions differ. Compare against
the home page and the `/system-design` page, then run the relevant checks.
Any new variant must be documented here and shown in the reference page. Avoid successive
CSS overrides and extract a shared component
when the same behavior is reused. Do not rework the other flows
during a local fix without announcing it.

## Audit follow-up

Each audit must result in a dedicated issue in the GitHub project, with
scope, evidence, priorities and before/after visualization in its description.
Show a capture of the current interface and a rendering of the same screen after
modification: a faithful mockup identified as « après proposé » before implementation,
then a real capture after the fix. A text diagram is not enough.
Compare same screen, state, data and width (desktop and mobile if relevant).
Audit results do not appear in the reference page.
Audit of December 6, 2026: https://github.com/Arnaud80/openranking/issues/264.
The technical inventory is kept in `docs/ui-audit.json`; its signals
do not automatically constitute defects.

## Location suggestions — signup and profile (issue 265)

The `RechercheLieu` component renders a combobox within the form flow,
with no fixed panel or modal. `ClubLieuChamps` uses it to search for a club
by name/city or select a municipality. The behavior is shared with
the same keyboard contract as the ranking filters, without modifying them.

48 px field, 16 px input on mobile, rows on two levels of about
64 px (expandable height for long names). Touch targets of 44 px at
minimum, 10 px radii, 12 px summary card and existing colors. Name on
the first line; municipality and department on the second. For homonyms,
the known street or postal code can complete the second line. Small text uses
`--text-2`. The active option carries the `--primary-soft` background and a green outline.

Search after two characters and a typing pause. Display five
suggestions at most with a warning when the list is truncated.
The creation action is contextual (issue 292, next section):
primary button only on unsuccessful search, discreet link otherwise.
Enter chooses only the active option, Tab validates nothing. Focus remains
in the input while browsing the options and moves to the summary after
selection. Responses that have become stale are ignored; loading, error,
absence of results and selection have distinct presentations.

Adding requires name and city, with no mandatory postal code. The chosen municipality provides
its postal code if it is unique and its center for approximate distances.
A precise address can be completed in the record. At signup,
the primary action remains that of the form; the profile waits for an explicit
confirmation to save its location. Preserve the inputs on returns.

Switching from search to adding keeps the list stable until the click, takes back
the searched name and places focus in « Nom du club ». A corrected draft
remains kept on return. A new search replaces this prefill.

In the club editor, the city/street search errors are tied to their
field and distinct from the submission errors. Clear the search error
that has become stale upon new input, a success or a selection.

## Club creation: contextual action and « fiche publique » callout (issue 292)

A club's creation action only appears as a primary button
(`.pill.pill--primary.lieu-ajout`) when the search returns
no result, with the message « Aucun club trouvé pour « X ». » (announced
via `role="status"`) and the label « Créer la fiche « X »… » — the click opens
the pre-filled form, it does not create anything instantly. In all the
other cases (results, empty query, error), a discreet link
`.btn-link.lieu-ajout` « Mon club n'est pas dans la liste… » remains
available. Components concerned: `ClubLieuChamps` (signup,
OAuth finalization, profile via `ChoixLieu`) and `LieuTournoiChamps`
(tournament wizard and editing, with name pre-fill from the
search). The rule lives in `src/lib/creation-club-ux.ts` (pure, tested).

The creation form displays the `.encart-info` callout (`EncartFichePublique`
component): `--primary-soft` background, `--card-border` border,
12 px radius, 16 px padding, 15 px title in `--text` (class
`.encart-info-titre`). It explains that creation publishes a PUBLIC
record in the collaborative directory, visible to all players,
enrichable by the community, and specifies when it is created (prop
`quandCreationFiche`: « à la validation de votre inscription »,
« à l'enregistrement », « à la création du tournoi »). Illustrated in
`/system-design#suggestions`.

The summaries distinguish the existing club (« Club choisi ») from the new club
(« Nouveau club » + line « Une fiche club publique de l'annuaire… sera
associée à ce club {quand} », worded « associée » because
`assurer_club_joueur` attaches an existing record of the same name instead
of creating one). After saving on the profile, the summary gains a
link « Voir et compléter la fiche → » to `/clubs/[id]` (`clubId` returned
by `ecrireLieuDuJoueur`); the `/tournaments/[id]` page also links the
record when `tournaments.club_id` is set. On signup, the
record only existing at the authentication callback, no link is
displayed before its creation (no broken link).

Fix 1.13.1 (issue #295): the creation form no longer collapses
automatically upon city selection. A `.pill.pill--primary.lieu-ajout`
button « Valider ce club » collapses the summary; as long as the name or city is missing,
the concerned field carries `.field--manquant` + `aria-invalid` (prop `manquant`
of `RechercheLieu`) and the collapse does not take place. When reopening the profile
editing form with a saved club, the form opens directly
pre-filled (name + city, `selectionInitiale`) and emits the current input:
the card's « Enregistrer mon club » button persists immediately, including
a modification of the name alone. The `.encart-info` callout is only displayed
if the input differs from the initial one.

## Latest matches carousel — issue 262

The `DerniersMatchsCarousel` component presents up to five latest matches
validated at the scale of the site, with the winner's score first, the two
names, the match date and the withdrawal mention where applicable. The home page
uses the compact `compact` variant for signed-in and non-signed-in
visitors. The `.stats-grid--quatre` and `.stats-grid--connecte` grids have
three columns at all widths, including under 900 px; the carousel
occupies `grid-column: 1 / -1` and remains alone on the last row across the three
columns, including on mobile. The visible title
is removed from the compact tile to limit its footprint; the accessible
name « Derniers matchs validés » is kept. The grid columns
use `minmax(0, 1fr)` and the names can wrap to avoid
any mobile overflow. The default variant remains the full-width card
illustrated in the reference.

Navigation is manual and bounded: the previous button only appears if a
previous match exists, and the next only if a next match
exists. In the compact tile, the next is placed to the left of the content and
the previous to the right, aligned at the top of the score line. The icons
are also swapped: `←` for « Match suivant » and `→` for « Match précédent ».
There is no
automatic scrolling, no pause button, no `x/N` counter. The full-width
card also offers dots; the compact tile only displays the
applicable arrows. On the home page, the compact tile becomes a card on
the whole last row of the 3-column grid. The compact buttons have a
24 px visual circle within a 36 px touch zone. The inactive slides are
hidden and removed from accessibility. With no result, the component displays
« Aucun match validé pour le moment »; with a single result, no navigation
command is displayed.

The track transition is disabled with `prefers-reduced-motion: reduce`.
Both variants are illustrated in `/system-design#derniers-matchs` with
demonstration data without player links.
