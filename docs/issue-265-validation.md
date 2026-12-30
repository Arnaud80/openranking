# Issue 265 — club choice at signup and in the profile

Email signup, finalization after OAuth and the profile use the same
selector. Search by name/city, accessible suggestions and adding by municipality
without asking for the postal code. Release 1.9.0, PR to `develop`.

## Visual comparison

Real captures of the « Lieu de jeu » section at signup, same search
« Démo », same demonstration clubs. The before version comes from the base commit of
the branch, run in an isolated folder. Only the development indicator of
Next.js is hidden so as not to cover the actions.

| View | Before | After |
| --- | --- | --- |
| Mobile, 390 px | ![Before mobile](../design/issue-265/inscription-mobile-avant.png) | ![After mobile](../design/issue-265/inscription-mobile-apres.png) |
| Desktop, 1280 px | ![Before desktop](../design/issue-265/inscription-desktop-avant.png) | ![After desktop](../design/issue-265/inscription-desktop-apres.png) |

## Checks performed

- Node 26.15.0 used for the checks; Node security check passed.
- Lint, TypeScript, unit tests and production build passed.
- Snapshot rebuilt in an isolated Supabase Docker stack, with its seeds.
- Migration applied from the previous snapshot in this isolated stack;
  SQL tests passed on the migrated schema and on the rebuilt snapshot.
- `supabase/tests/lieu_club_ville.sql` verifies, in a rolled-back transaction:
  unknown postal code, search by city and without accents, visibility in the directory,
  location of the player, distances, quota, reuse of a precise record, homonyms
  and execution rights of the functions.
- Five concurrent calls to the same addition give one club, one revision and one
  quota debit. The anonymous API refuses the private RPCs.
- Chrome: name/city search, five suggestions and limitation warning,
  explicit selection by arrows/Enter, Escape, Tab without selection, focus on the
  summary, returns with preservation of the fields, network error then Réessayer,
  addition with Paris without postal code, finalization and change of the profile
  attachment only after confirmation.
- Real email signup locally, Auth capture in Mailpit, PKCE confirmation
  then callback: the metadata without postal code produce a location with center
  of municipality and a club with null postal code. No real email sent.
- Views 360/390/430 px and emulated touch interactions: no horizontal
  overflow, 16 px input. Before/after captures at 390 and 1280 px.
- Demonstration of the real component and its states available in the local
  authenticated `/system-design` page.
- QA accounts of this issue anonymized/banned, QA clubs archived; the other
  accounts and the demonstration data are preserved.

## Limits and follow-up

Chrome emulation does not replace a physical phone: the virtual keyboard
iOS/Android, the browser zoom at 200%, VoiceOver and TalkBack remain to
be verified manually. No global compliance result is claimed.
The distance remains approximate at the municipality before the completion of the address.

The local SQL linter reports nothing in the new functions. It only
flags unused/shadowed legacy loop variables in
`generate_tournament_matches` and `cloturer_poule_si_terminee`.

The component check reports several available updates, without
updating the dependencies in this feature. The security-patched Node
version was used from a temporary directory, without modifying the system
installation.
Production and its migrations were not touched. The migration of this
release will have to accompany its future promotion to production.

## Completing a record created with only its city

The editor also receives the canonical municipality of the club, even in the absence of a
precise address. The city is pre-filled and the Rue field is immediately available.
An existing complete address keeps the priority for initialization. Changing
the city still resets street and postal code.

Verified in Chrome at 390 px with a QA club in Marseille without address or postal code:
city pre-filled after opening and reloading, street active, street search
bounded to code 13055, then reset of the street upon city change.
TypeScript and lint pass. The QA account was anonymized/banned and its club archived.

## Search then add in one click

The add button prevents the blur of the field from collapsing the list before the end of the
click, which moved the target and forced a second click. The first opening
takes back the searched text in the name and places the focus there. A corrected name remains
kept on a round trip; a new search pre-fills the new name.
Verified in Chrome with the mouse and emulated touch, with and without results.

The `20261212103000_recherche_clubs_alias.sql` migration adds a normalization
reserved for the search for TC / T.C. / Tennis Club. The words can be entered
in a different order; the public name and the identity key do not change.
The variants and the preservation of the full-name searches are covered
by `supabase/tests/lieu_club_ville.sql`. TypeScript and lint pass.

## Typo in the name, city still recognized

The `20261212110000_recherche_clubs_repli_ville.sql` migration completes the
name matches with a fallback on the municipality present in the search.
« Tenni Club Marseille » therefore suggests the clubs of Marseille, even if « Tenni »
does not match the name. The matches of all the words remain ahead of
the simple city matches; the suggestion limit is preserved.
The entire name of the municipality must appear between word boundaries: « Eu » does
not match « bleu », and « Saint » alone does not designate all the Saint-*.
These cases and the ranking are covered by the transactional SQL test.

## Stale street error after a successful search

The city and street search errors are separated from the general error
of saving and associated with their field. A new input, a successful search
or the selection clears the old concerned error. A real search
error remains announced near the field; a saving failure remains a
submission error. There is no local fallback for the IGN streets.

Controlled Chrome scenario: search response simulating an IGN unavailability,
then successful response and choice of a street. The initial error is displayed, then
removed after success; the postal code of the chosen street is taken back. No
false failure message remains. TypeScript and lint pass; QA account cleaned up.
