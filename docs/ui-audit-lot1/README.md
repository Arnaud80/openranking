# Audit accessibilité — sélection d'un joueur (lot 1)

Support de l'issue GitHub dédiée exigée par `docs/design-system.md`.

## Objectif et périmètre

Rendre la sélection d'un adversaire utilisable au clavier sans changer le parcours
métier : le clic sur une ligne choisit toujours le joueur, le nom conserve son
lien et sa carte de survol, et aucune submission de défi n'est effectuée pendant
les tests.

Écrans comparés : `/challenges/new?rayon=100`, compte QA local
`SonarLotVisual Temporaire`, données de démonstration identiques, largeurs 1440
et 390 px. Le compte QA est fictif et a été anonymisé après les captures.

## Constats et priorités

### P1 — Promesse de profil rejetée conservée en cache

`player-hover-card` réutilisait une promesse rejetée et ne traitait pas sa
rejection. Correctif : retrait de la requête en échec et fermeture de la carte ;
la prochaine ouverture relance la lecture. Preuve navigateur : premier appel
Server Action interrompu volontairement, second survol réussi.

### P1 — Sélection impossible au clavier

Avant : les lignes et suggestions sont des `DIV` avec `tabIndex=-1`.
Après : les contrôles sont des `BUTTON` avec `tabIndex=0`. Preuves navigateur :
Entrée sélectionne une ligne et une suggestion ; le clic souris sur une ligne
fonctionne toujours ; le lien du nom ouvre toujours `/players/[id]`.

### P2 — Label englobant toute la liste

Avant : le `label` de « Ou chercher par nom » contenait aussi toutes les
suggestions. Après : un `useId` relie explicitement le label au seul champ de
recherche dans les quatre parcours utilisant `PlayerSearchPicker`.

## Visualisation avant / après

### Classement — 1440 px

Avant :

![Classement avant à 1440 px](avant-classement-1440.png)

Après :

![Classement après à 1440 px](apres-classement-1440.png)

### Suggestions — 1440 px

Avant :

![Suggestions avant à 1440 px](avant-suggestions-1440.png)

Après :

![Suggestions après à 1440 px](apres-suggestions-1440.png)

### Classement — 390 px

Avant :

![Classement avant à 390 px](avant-classement-390.png)

Après :

![Classement après à 390 px](apres-classement-390.png)

### Suggestions — 390 px

Avant :

![Suggestions avant à 390 px](avant-suggestions-390.png)

Après :

![Suggestions après à 390 px](apres-suggestions-390.png)

## Vérifications complémentaires

- `npx tsc --noEmit`.
- Quatre tests unitaires du cache : déduplication, retry après rejet, profil
  `null` conservé et invalidation métier.
- Lint, 477 tests Vitest, build de production et `npm run preprod:check` avec
  `npm ci --ignore-scripts`.
- Comparaison visuelle desktop et mobile : pas de chevauchement des suggestions,
  focus visible et conservation des liens.
