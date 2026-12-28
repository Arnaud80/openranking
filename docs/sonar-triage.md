# Tri Sonar — lot 1 « risques réels »

Date : 27 décembre 2026. Base analysée : commit `96d4c7d`.

Ce document conserve les décisions de revue pour éviter qu'une alerte soit
« corrigée » plus tard sans comprendre le comportement volontairement conservé.
Il ne remplace pas la clôture argumentée des alertes dans SonarCloud.

## Corrections livrées dans ce lot

- `typescript:S9383` sur `player-hover-card` : la promesse rejetée est traitée et
  retirée du cache de requêtes en cours. Un test unitaire couvre le nouvel essai
  après erreur, et un test navigateur couvre l'échec puis le second survol.
- `typescript:S1082` / `typescript:S6848` sur les sélections de joueurs : les
  suggestions et la sélection d'une ligne utilisent de vrais boutons. Le lien du
  nom reste indépendant et le clic souris sur la ligne est préservé. Preuves :
  [audit UI avant/après](ui-audit-lot1/README.md).
- `githubactions:S6505` : les workflows utilisent `npm ci --ignore-scripts`.
  L'installation, le lint, les tests, le build et le contrôle preprod passent
  avec cette option.
- `githubactions:S8233` : `actions: write` n'est plus accordé à tout le workflow
  d'audit ; il reste uniquement sur `notify` pour `actions/cache/save`.
- `javascript:S4036` : le script de démonstration local résout Docker dans un
  PATH système fixe au lieu d'hériter d'un PATH modifiable.
- `typescript:S9011` : les boutons du signalement de club portent un `type`
  explicite, sans changement de comportement.

## Alertes volontairement laissées sans modification du code

- `javascript:S2189` dans `scripts/ui-audit-smoke.mjs` : `paused` est modifié par
  le callback WebSocket `socket.onmessage`, pas dans le corps de la boucle bornée
  qui attend cet événement. Piste de faux positif à documenter dans SonarCloud ;
  ne pas supprimer l'attente.
- `javascript:S2681` dans `ui-audit-smoke.mjs` et `club-moderation.mjs` : les
  instructions signalées sont un throw anticipé, une assertion après une boucle
  et un return volontaire. Des accolades peuvent clarifier une future réécriture,
  mais il n'y a pas de défaut d'exécution démontré.
- `javascript:S2871` dans `check-updates.mjs` et `importer-communes-geo.mjs` :
  les tris portent sur des chaînes. Le tri lexicographique est souhaité pour les
  rapports et conserve les zéros initiaux des codes postaux. Ne pas ajouter un
  comparateur numérique ni un `localeCompare` dépendant de la locale.
- `typescript:S6852` / `typescript:S1082` dans `recherche-lieu.tsx` : le clavier
  est porté par la combobox avec `aria-activedescendant` et `onKeyDown`. Ajouter
  `tabIndex` aux options casserait ce pattern.
- Les `onClick={e => e.stopPropagation()}` des cartes modales ne rendent pas la
  carte interactive : ce sont des protections de propagation, pas des commandes.
  Ne pas les transformer en boutons.

## Points qui demandent une revue séparée

- Les règles sémantiques `typescript:S6819` et les contrastes `css:S7924` ne sont
  ni corrigés ni déclarés globalement faux positifs dans ce lot. Toute évolution
  devra être comparée au rendu réel et suivre le processus d'audit UI.
- Les deux promesses `run(...)` des champs autosave restent à expliciter avec
  `void` dans le lot dette TypeScript ; `run` capture déjà les erreurs.

## Clôture distante

Ce commit ne modifie pas les statuts dans SonarCloud. Lors de la passe
d'administration suivante, marquer les faux positifs retenus avec une justification
et un lien vers ce document, puis relancer une analyse avant de commenter les notes.

## Lot 2 « fiabiliser la mesure » — 27 décembre 2026

### Résultats locaux vérifiés

- 57 fichiers de tests Vitest, 503 tests passent. Le LCOV contient les 189 sources
  attendues (88 TSX, 81 TS et 20 MJS), sans erreur de parsing. Le rapport Vitest
  local indique 20,26 % d'instructions, 17,58 % de branches, 17,78 % de fonctions
  et 20,65 % de lignes : ce sont des mesures Vitest, pas encore des mesures distantes
  SonarCloud.
- Le runner SQL a 26 tests unitaires et 97,95 % de lignes dans ce rapport. Il trie
  par points de code, refuse les variantes de `COMMIT` et impose un `rollback`
  terminal ; le message de succès du test 1.13.2 précède donc ce rollback. Les
  quatre fichiers `supabase/tests/*.sql` passent sur le snapshot reconstruit, avec
  un nombre de comptes `auth.users` identique avant/après ; `preprod:check` passe.
- `vitest.config.ts` transforme le JSX uniquement pour Vitest. Sans ce réglage,
  87 fichiers TSX étaient exclus du LCOV avec un code de sortie 0 malgré les erreurs
  journalisées ; cette mesure partielle ne doit pas être reprise comme référence.

### Périmètre de l'analyse CI

- Checkout avec tout l'historique, action `SonarSource/sonarqube-scan-action`
  épinglée en v9.0.0 et attente du quality gate. Un jeton absent sur une analyse
  attendue fait échouer la CI ; une PR de fork affiche seulement un skip visible.
- Les deux périmètres sont explicites (`sonar.sources=.` et `sonar.tests=.`) :
  sans sources déclarées, seuls les tests sont indexés. Les wildcards étant
  interdits dans `sonar.tests`, les motifs racine dans `sonar.test.inclusions`
  ciblent uniquement `src/**/*.test.ts`, `src/**/*.test.tsx`,
  `scripts/**/*.test.mjs` et `supabase/tests/**/*.sql`, sans classifier les autres
  scripts SQL.
- Sont exclus les artefacts locaux/sensibles et `design/**`. Seul `schema.sql`
  est exclu du CPD parce qu'il consolide les migrations. Les migrations restent
  analysées.
- `plsql:S1192` est ignoré uniquement sur `schema.sql`, `supabase/tests/**` et
  `supabase/seed*.sql`. Les occurrences dans les migrations ne sont pas masquées.
- Les configurations racine `vitest.config.ts` et `next.config.mjs` sont exclues
  de la couverture, pas les pages applicatives. L'exécution des tests SQL ne
  produit pas un pourcentage de couverture PL/SQL.

### Validation distante

La validation se fait sur la PR de livraison : contrôler l'authentification du
scanner, le quality gate et les mesures effectivement publiées dans SonarCloud.
Autoscan doit rester désactivé tant que cette chaîne CI est utilisée. Les mesures
Vitest locales ne doivent pas être présentées comme des résultats distants avant
cette vérification.

## Lot 3 « tests ciblés » — 28 décembre 2026

### Constat et périmètre

- Le run post-merge `main` `52187762937` échouait uniquement sur
  `new_coverage=72.62569832402235`, sous le seuil de 80 %. Le périmètre New code
  de la branche longue contenait 94 lignes, dont 21 sans couverture.
- Les tests ajoutés ciblent les comportements réels : échec puis nouvel essai du
  survol, invalidation du cache après un défi, sélection d'une ligne, choix d'une
  suggestion, types des boutons de signalement et association des labels aux
  champs dans les formulaires de match, défi et tournoi.
- Les trois lignes de `src/app/page.tsx` et les deux lignes de
  `scripts/preprod-demo.mjs` restent sans test dédié : les refactorer ou écrire
  des assertions sur leur seul texte pour faire monter le pourcentage serait
  artificiel. Aucun seuil, périmètre New code ou exclusion n'est modifié pour
  masquer ce reste.

### Tests et résultats locaux

- `jsdom@31.3.0` est épinglé en dépendance de développement, compatible avec Node
  26. Les composants et leurs gestionnaires d'événements sont réels ; seules les
  frontières Next et les Server Actions sont simulées.
- Neuf tests sont ajoutés dans `src/components/accessibilite-interactions.test.tsx`
  et un dans `scripts/preprod-sql-tests.test.mjs`. Ce dernier espionne
  `process.loadEnvFile` pour vérifier le chemin par défaut sans lire de secret ni
  contacter une base.
- 58 fichiers de tests Vitest et 513 tests passent. Le LCOV contient toujours les
  189 sources attendues (88 TSX, 81 TS et 20 MJS), sans erreur de parsing. Le
  rapport local global passe à 22,88 % d'instructions, 20,54 % de branches,
  20,93 % de fonctions et 23,53 % de lignes ; le runner SQL a 27 tests et 100 % de
  lignes dans ce rapport.
- Ces valeurs restent locales. La correction du quality gate distant doit être
  vérifiée sur la PR à partir du `new_coverage` publié par SonarCloud, pas déduite
  du pourcentage Vitest global.

### Validation distante — promotion 1.15.3

- Le run `main` `52239719473` et le déploiement Vercel sont verts. SonarCloud
  publie `new_coverage=87.15083798882682` et un quality gate OK sur `main` ;
  six lignes de cette période restent non couvertes.

## Lot 4 « reliability » — 28 décembre 2026

### Correction du code et tests

- Sept appels `run(...)` sont devenus `void run(...)` : quatre dans
  `genre-preferences-card.tsx`, un dans `autosave-select-field.tsx`, un dans
  `autosave-text-field.tsx` et un dans `coordonnees-autosave.tsx`.
- `useSectionStatus.run` intercepte déjà les rejets, affiche l'erreur et retourne
  un `SaveResult`. Le `void` rend explicite le choix de ne pas attendre cette
  promesse dans un gestionnaire DOM ; il ne change pas le comportement.
- Huit tests jsdom dans `src/components/profile-autosave.test.tsx` exercent les
  quatre choix de genre, le select et le blur des champs texte/téléphone, avec des
  sauvegardes résolues et rejetées. Ils vérifient les appels métier et les statuts
  « Sauvegardé » ou « Erreur d'enregistrement ».

### Clôtures SonarCloud à effectuer manuellement

Le commit ne modifie aucun statut distant. Pour chaque issue, ouvrir le détail,
choisir la résolution indiquée et coller la justification avec un lien vers ce
document.

- `javascript:S2189`, issue `AaK4pjO32VTjpFXHB4u7`,
  `scripts/ui-audit-smoke.mjs:42` — résolution **False positive**. Justification :
  `paused` est affecté dans le callback `socket.onmessage` à réception de
  `Fetch.requestPaused`. La boucle `waitPaused` attend précisément cet événement
  asynchrone ; la modifier supprimerait la synchronisation au lieu de corriger un
  défaut.
- `javascript:S2871`, issues `AaK4pjOs2VTjpFXHB4ub` et
  `AaK4pjOs2VTjpFXHB4ud`, `scripts/check-updates.mjs:58` — résolution **Accept**.
  Justification : le tri lexicographique de `findings` et `errors` est volontaire
  pour produire un rapport déterministe. Un comparateur numérique ou un
  `localeCompare` dépendant de la locale dégraderait ce contrat.
- `javascript:S2871`, issue `AaK4pjO42VTjpFXHB4vA`,
  `scripts/importer-communes-geo.mjs:104` — résolution **Accept**. Justification :
  les codes postaux sont des chaînes de cinq chiffres ; le tri lexicographique
  préserve les zéros initiaux et un ordre stable, sans conversion numérique.

### Résultat attendu et limites

- Après la prochaine analyse du correctif, les sept `typescript:S9383` devraient
  être résolus : 22 bugs avant le lot, puis 15. Après les quatre clôtures
  argumentées ci-dessus, il devrait en rester 11, tous `typescript:S1082`. Ces
  comptes et le rating reliability doivent être mesurés, pas présumés.
- Les 11 `typescript:S1082` relèvent d'un audit UI dédié avec preuves avant/après ;
  ils ne sont pas transformés en boutons ou en gestion clavier dans ce lot.
- Les 670 code smells et les 9,6 % de duplications globales restent hors périmètre.
  Aucune règle n'est désactivée et aucune alerte n'est masquée dans le code.
