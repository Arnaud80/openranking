# Audit UI #264 — comparaison visuelle

Les visuels ci-dessous sont les propositions historiques. Lors du traitement de
l’issue, le demandeur a explicitement dispensé de refaire les captures avant/après
(6 décembre 2026). Les vérifications navigateur se font sans nouvelles images.

Captures du 6 décembre 2026 sur la préprod locale, page `/signup`, sans connexion.
Ordinateur : fenêtre 1440 × 1000 ; mobile : 390 × 844. Images recadrées sur le
formulaire, mêmes données vides et même largeur pour chaque paire.

**Avant** : rendu actuel de l’application. **Après proposé** : aperçu du même écran
avec les aides en `--text-2` et le bouton principal en `.cta.cta--accent`, appliqués
uniquement dans un navigateur temporaire. Ces corrections ne sont pas livrées.
Les captures du bouton inactif simulent l’attribut `disabled` dans les deux versions,
sans envoyer le formulaire ni créer de compte. Elles montrent le remplacement de
l’opacité par le fond gris du design system.

## Ordinateur — aides et action principale

| Avant : interface actuelle | Après proposé : aperçu visuel |
| --- | --- |
| ![Inscription actuelle](desktop-avant.png) | ![Inscription harmonisée proposée](desktop-apres-propose.png) |

## Ordinateur — bouton inactif

| Avant : interface actuelle | Après proposé : aperçu visuel |
| --- | --- |
| ![Bouton inactif actuel](desktop-inactif-avant.png) | ![Bouton inactif proposé](desktop-inactif-apres-propose.png) |

## Mobile — aides et action principale

| Avant : interface actuelle | Après proposé : aperçu visuel |
| --- | --- |
| ![Inscription mobile actuelle](mobile-avant.png) | ![Inscription mobile harmonisée proposée](mobile-apres-propose.png) |

## Mobile — bouton inactif

| Avant : interface actuelle | Après proposé : aperçu visuel |
| --- | --- |
| ![Bouton mobile inactif actuel](mobile-inactif-avant.png) | ![Bouton mobile inactif proposé](mobile-inactif-apres-propose.png) |

## Périmètre des preuves

Ces images illustrent les constats « textes secondaires » et « familles de boutons ».
Elles ne prétendent pas illustrer les autres parcours ni prouver un correctif livré.
Les changements d’accessibilité sans différence visuelle (aria-selected) et la
suppression de CSS inutilisé requièrent aussi des vérifications techniques.
Pour chaque autre écran modifié dans l’issue, ajouter sa propre paire comparable.
Après implémentation, compléter les aperçus par les captures du résultat réel.

Régénération : `node docs/audits/264/generate-previews.mjs`, préprod locale lancée.
Le script utilise un profil Chrome jetable et n’altère aucun fichier produit.
