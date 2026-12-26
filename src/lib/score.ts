/**
 * Openranking — Validation et interprétation du score d'un match de tennis.
 *
 * Fonctions pures, sans dépendance serveur — partagées entre tous les écrans
 * de saisie de score (cf. src/components/score-entry-form.tsx), testées dans
 * score.test.ts sur le modèle d'elo.ts / elo.test.ts.
 *
 * Deux formats de jeu (ajouté 2026-09-12) : match en 2 sets gagnants
 * classique (best of 3, le 3e set — si nécessaire — étant un set normal),
 * ou 2 sets gagnants avec super tie-break en 10 points au 3e set. Le format
 * par défaut est toujours le classique (`FORMAT_JEU_PAR_DEFAUT`) — seul un
 * tournoi peut choisir l'autre format, fixé à sa création
 * (`tournaments.format_jeu`, cf. AGENTS.md) ; un match né d'un défi ou
 * déclaré directement (sans tournoi) utilise toujours le format par défaut,
 * faute de sélecteur sur ces parcours. `scoreErreur`/`isScoreValide`/
 * `vainqueurScore`/`scoreFormatHelp` prennent donc toutes un paramètre
 * `formatJeu` optionnel (défaut `FORMAT_JEU_PAR_DEFAUT`) plutôt que deux
 * jeux de fonctions séparées — seule la légalité du 3e set en dépend, tout le
 * reste (nombre de sets, répartition 1-1 avant un 3e set, sets 1 et 2)
 * est identique dans les deux formats. Deux ordres de lecture coexistent,
 * jamais mélangés :
 *  - Ordre de stockage (matches.score_propose en base) : toujours
 *    "joueur1 - joueur2" au sens de matches.joueur1_id / joueur2_id, stable
 *    quel que soit qui a saisi le score — c'est l'ordre que vainqueurScore()
 *    et scoreErreur() attendent en entrée.
 *  - Ordre de saisie/affichage : toujours "Vous - Adversaire" du point de vue
 *    de l'utilisateur connecté (auto-saisie, contre-proposition, "Mes
 *    derniers matchs"...). scoreDuPointDeVue() convertit dans un sens ou
 *    l'autre — même fonction utilisée à la saisie (Vous→stockage) et à
 *    l'affichage (stockage→Vous), cf. AGENTS.md.
 * Le vainqueur n'est jamais présumé (ni le proposant, ni un vainqueur
 * sélectionné manuellement) : il est systématiquement déterminé à partir du
 * score effectivement saisi via vainqueurScore() — sauf abandon (cf.
 * scoreErreurAbandon), où l'autre joueur est vainqueur quel que soit le
 * score. C'est ce qui permet à un joueur de saisir lui-même une défaite (cf.
 * AGENTS.md, corrigé 2026-07-29 — avant ce correctif, celui qui saisissait un
 * score était toujours déclaré vainqueur quel que soit le score entré).
 */

const SET_REGEX = /^(\d{1,2})-(\d{1,2})(?:\((\d{1,2})\))?$/;

/** Remplace la barre oblique par un tiret (`6/4` → `6-4`) et resserre les
 * espaces. La barre n'est acceptée qu'à la saisie : le score stocké, affiché
 * et lu par le départage des poules reste en tirets. */
export function canoniserScore(score: string): string {
  return score
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((set) => set.replaceAll("/", "-"))
    .join(" ");
}

/** Vrai quand le score canonisé comporte un 3e set. Sert à ne poser
 * l'exception « super tie-break » que si ce set a vraiment été joué. */
export function scoreCompteTroisSets(score: string): boolean {
  return canoniserScore(score).split(/\s+/).filter(Boolean).length === 3;
}

/** Écart d'un set pour le départage d'une poule, du point de vue du joueur
 * `pour` (l'autre côté est `contre`). Un super tie-break — le gagnant a au
 * moins 10, ce qu'aucun set en jeux n'atteint — compte 1 set et 1 jeu, pas
 * ses points. Même lecture que `cloturer_poule_si_terminee`. */
export function ecartSetPoule(pour: number, contre: number): { sets: number; jeux: number } {
  const sets = pour > contre ? 1 : contre > pour ? -1 : 0;
  const jeux = Math.max(pour, contre) >= 10 ? sets : pour - contre;
  return { sets, jeux };
}

type SetScore = { a: number; b: number };

/** Les deux formats de jeu supportés (cf. en-tête de ce fichier) —
 * `tournaments.format_jeu` en base utilise les mêmes valeurs. */
export type FormatJeu = "deux_sets_gagnants" | "deux_sets_gagnants_super_tie_break";

/** Format par défaut : 2 sets gagnants classiques — celui de tout match hors
 * tournoi, et celui d'un tournoi qui n'a pas choisi l'autre format. */
export const FORMAT_JEU_PAR_DEFAUT: FormatJeu = "deux_sets_gagnants";

/** Un set de tennis valide : victoire à 6 jeux avec 2 jeux d'écart minimum
 * (6-0 à 6-4), à 7-5, ou à 7-6. Le score du tie-break n'est pas saisi (ne pas
 * confondre avec le super tie-break du 3e set en format
 * `deux_sets_gagnants_super_tie_break`, qui reste indiqué en points — cf.
 * `superTieBreakEstValide`) — il reste accepté entre parenthèses en entrée
 * pour ne pas invalider un score déjà saisi/en attente avant ce changement
 * (cf. `scoreDuPointDeVue`), mais n'est ni requis ni affiché. Aucune autre
 * combinaison (6-5, 6-6, 8-6...) n'existe en tennis. */
function setEstValide(jeuxGagnant: number, jeuxPerdant: number, tieBreak: number | null): boolean {
  if (jeuxGagnant === 6 && jeuxPerdant <= 4) return tieBreak === null;
  if (jeuxGagnant === 7 && jeuxPerdant === 5) return tieBreak === null;
  if (jeuxGagnant === 7 && jeuxPerdant === 6) return tieBreak === null || (tieBreak >= 0 && tieBreak <= 20);
  return false;
}

/** Un super tie-break valide : premier à 10 points avec 2 points d'écart
 * minimum (10-0 à 10-8, 11-9, 12-10...) — pas de plafond, comme un tie-break
 * de set classique. Indiqué directement en points, jamais entre parenthèses
 * (contrairement au tie-break d'un set à 7-6) puisqu'il tient lieu de set à
 * part entière. */
function superTieBreakEstValide(pointsGagnant: number, pointsPerdant: number): boolean {
  return pointsGagnant >= 10 && pointsGagnant - pointsPerdant >= 2;
}

/** Libellé court d'un format de jeu — réutilisé partout où le format doit
 * être rappelé à l'utilisateur (récapitulatif de création de tournoi, note
 * en lecture seule sur ScoreEntryForm quand le format n'est pas modifiable,
 * historique des rencontres). */
export function libelleFormatJeu(formatJeu: FormatJeu): string {
  return formatJeu === "deux_sets_gagnants_super_tie_break"
    ? "2 sets gagnants + super tie-break"
    : "2 sets gagnants classiques";
}

/** Aide contextuelle pour la bulle d'aide "?" du formulaire de saisie.
 *
 * Réécrite le 2026-09-13 : le texte précédent décrivait un ordre de saisie
 * "joueur1 puis joueur2" fixe et affirmait que le vainqueur était déduit
 * automatiquement du score, "inutile de le sélectionner" — les deux étaient
 * faux depuis la convention du 2026-07-31 (cf. AGENTS.md) qui impose de
 * choisir "Qui a gagné ?" *avant* de saisir le score, dans l'ordre
 * vainqueur-perdant (le champ « Score du vainqueur » et la phrase sous le
 * champ nomment déjà les deux joueurs — inutile de les répéter ici). */
export function scoreFormatHelp(formatJeu: FormatJeu = FORMAT_JEU_PAR_DEFAUT): string {
  const base =
    "Sélectionnez d'abord qui a gagné le match. Le score se saisit ensuite du point de vue du vainqueur : ses jeux d'abord, puis ceux de son adversaire, pour chaque set, séparés par un espace. Sets valides : 6-0 à 6-4, 7-5, ou 7-6 (le score du tie-break ne se saisit pas). Le tiret et la barre sont acceptés (6-4 ou 6/4).";
  if (formatJeu === "deux_sets_gagnants_super_tie_break") {
    return `${base} Si un 3e set est nécessaire, c'est un super tie-break en 10 points (2 points d'écart minimum), indiqué directement en points sans parenthèses (ex. 10-6). Exemple : 6-4 3-6 10-6.`;
  }
  return `${base} Exemple : 6-4 3-6 7-5.`;
}

/**
 * Réordonne un score entre l'ordre de stockage (joueur1/joueur2) et l'ordre
 * "point de vue d'un joueur donné" — les deux sens utilisent la même
 * fonction : si ce joueur est déjà en première position (`estPremier`), le
 * score est renvoyé tel quel, sinon chaque set est inversé. Un tie-break
 * "7-6(4)" devient "6-7(4)" : le nombre entre parenthèses représente
 * toujours les jeux/points du perdant du set, jamais une position fixe, donc
 * il ne change pas en inversant les deux nombres qui le précèdent.
 */
export function scoreDuPointDeVue(score: string, estPremier: boolean): string {
  const canon = canoniserScore(score);
  if (estPremier) return canon;
  return canon
    .split(/\s+/)
    .filter(Boolean)
    .map((set) => {
      const match = SET_REGEX.exec(set);
      if (!match) return set;
      const [, a, b, tieBreak] = match;
      return tieBreak !== undefined ? `${b}-${a}(${tieBreak})` : `${b}-${a}`;
    })
    .join(" ");
}

/**
 * Valide le format du score et renvoie la raison précise en cas d'échec (ou
 * null si le score est valide) — affichée telle quelle à l'utilisateur,
 * cf. score-entry-form.tsx, plutôt qu'un message générique. `formatJeu`
 * (cf. en-tête de ce fichier) ne change que la légalité du 3e set : les deux
 * premiers sets et les règles de nombre de sets sont identiques dans les
 * deux formats.
 */
export function scoreErreur(score: string, formatJeu: FormatJeu = FORMAT_JEU_PAR_DEFAUT): string | null {
  const sets = canoniserScore(score).split(/\s+/).filter(Boolean);
  if (sets.length < 2) {
    return "Il manque au moins un set : un match en 2 sets gagnants comporte 2 ou 3 sets.";
  }
  if (sets.length > 3) {
    return "Trop de sets : un match en 2 sets gagnants comporte au maximum 3 sets.";
  }

  const parsedSets: SetScore[] = [];
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i];
    const match = SET_REGEX.exec(set);
    if (!match) {
      return `« ${set} » n'est pas un score de set valide (format attendu : jeux-jeux ou jeux/jeux, ex. 6-4).`;
    }
    const a = Number(match[1]);
    const b = Number(match[2]);
    const tieBreak = match[3] !== undefined ? Number(match[3]) : null;
    const gagnant = Math.max(a, b);
    const perdant = Math.min(a, b);

    // Le 3e set d'un match en super tie-break se joue en points, pas en
    // jeux : légalité différente, jamais de parenthèses (il tient lieu de
    // set entier, contrairement au tie-break d'un set à 7-6).
    const estSuperTieBreak = i === 2 && sets.length === 3 && formatJeu === "deux_sets_gagnants_super_tie_break";
    if (estSuperTieBreak) {
      if (tieBreak !== null) {
        return `Le 3e set (super tie-break) s'indique directement en points, sans parenthèses (ex. 10-6), pas « ${set} ».`;
      }
      if (!superTieBreakEstValide(gagnant, perdant)) {
        return `« ${set} » n'est pas un score de super tie-break possible (10 points minimum, 2 points d'écart).`;
      }
    } else if (
      i === 2 &&
      sets.length === 3 &&
      tieBreak === null &&
      superTieBreakEstValide(gagnant, perdant)
    ) {
      return `« ${set} » est un super tie-break, pas un set en jeux. Indiquez que le 3e set s'est joué en super tie-break.`;
    } else if (!setEstValide(gagnant, perdant, tieBreak)) {
      return `« ${set} » n'est pas un score de set possible au tennis.`;
    }
    parsedSets.push({ a, b });
  }

  if (parsedSets.length === 2) {
    const setsGagnesParA = parsedSets.filter((s) => s.a > s.b).length;
    if (setsGagnesParA === 1) {
      return "Le score est incomplet : les 2 sets sont partagés (1 partout), un 3e set décisif est nécessaire.";
    }
    return null; // 2-0 pour l'un ou l'autre joueur : valide
  }

  // 3 sets : le 3e n'est possible que si les 2 premiers sont partagés (sinon
  // le match se serait arrêté après 2 sets, y compris un improbable 3-0).
  const premiersDeuxGagnesParA = parsedSets.slice(0, 2).filter((s) => s.a > s.b).length;
  if (premiersDeuxGagnesParA !== 1) {
    return "Le match se serait arrêté après 2 sets : un 3e set n'est possible que si les 2 premiers sont partagés (1 set chacun).";
  }

  return null;
}

export function isScoreValide(score: string, formatJeu: FormatJeu = FORMAT_JEU_PAR_DEFAUT): boolean {
  return scoreErreur(score, formatJeu) === null;
}

/**
 * Validation du score au moment d'un abandon. Le dernier set peut être
 * incomplet (« 3-2 », « 6-2 2-0 »), mais les sets précédents doivent être
 * terminés et le match ne doit pas déjà avoir été décidé avant eux. Cela
 * conserve les abandons réels tout en refusant « 0-0 », « 99-99 », quatre
 * sets ou un troisième set après une victoire en deux sets.
 */
export function scoreErreurAbandon(
  score: string,
  formatJeu: FormatJeu = FORMAT_JEU_PAR_DEFAUT
): string | null {
  const sets = canoniserScore(score).split(/\s+/).filter(Boolean);
  if (sets.length === 0) {
    return "Indiquez le score au moment de l'abandon (ex. 6-2 2-0).";
  }
  if (sets.length > 3) {
    return "Trop de sets : un match comporte au maximum 3 sets, même en cas d'abandon.";
  }

  const parsed: { a: number; b: number }[] = [];
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i];
    const match = SET_REGEX.exec(set);
    if (!match) {
      return `« ${set} » n'est pas un score de set valide (format attendu : jeux-jeux ou jeux/jeux, ex. 6-2).`;
    }
    const a = Number(match[1]);
    const b = Number(match[2]);
    const tieBreak = match[3] !== undefined ? Number(match[3]) : null;
    if (a === 0 && b === 0) return "Le score 0-0 ne peut pas être enregistré comme score d'abandon.";

    const dernier = i === sets.length - 1;
    const superTieBreak = i === 2 && formatJeu === "deux_sets_gagnants_super_tie_break";
    const gagnant = Math.max(a, b);
    const perdant = Math.min(a, b);

    if (superTieBreak) {
      if (tieBreak !== null) return `Le super tie-break s'indique sans parenthèses, pas « ${set} ».`;
      // Le dernier super tie-break peut être interrompu à tout moment. Une
      // borne haute évite les valeurs aberrantes saisies comme « 99-99 ».
      if (gagnant > 50) return `« ${set} » n'est pas un score de super tie-break plausible.`;
    } else {
      // Dans un set en jeux, 7-7 et au-delà sont impossibles : le tie-break
      // se joue à 6-6 et le set se termine au plus tard à 7-6.
      if (gagnant > 7 || (gagnant === 7 && perdant < 5) || (a === 7 && b === 7)) {
        return `« ${set} » n'est pas un score de set possible au tennis.`;
      }
      if (!dernier) {
        if (!setEstValide(gagnant, perdant, tieBreak)) {
          return `Le set « ${set} » doit être terminé avant le set suivant.`;
        }
      } else if (tieBreak !== null && !setEstValide(gagnant, perdant, tieBreak)) {
        return `« ${set} » n'est pas un score de tie-break possible.`;
      }
    }
    parsed.push({ a, b });
  }

  // Avant le dernier set (éventuellement interrompu), personne ne peut déjà
  // avoir gagné les deux sets. Pour trois sets, les deux premiers sont donc
  // obligatoirement partagés.
  for (let i = 0; i < parsed.length - 1; i++) {
    const precedent = parsed.slice(0, i + 1);
    const setsA = precedent.filter((s) => s.a > s.b).length;
    const setsB = precedent.length - setsA;
    if (setsA === 2 || setsB === 2) {
      return "Le match se serait terminé avant ce set : vérifiez les sets saisis.";
    }
  }
  return null;
}

/** Vainqueur en cas d'abandon : toujours l'autre joueur. Null si l'auteur de
 * l'abandon n'est pas un participant — ne jamais lui attribuer une victoire
 * par défaut dans ce cas. */
export function vainqueurAbandon(
  abandonParId: string,
  joueurAId: string,
  joueurBId: string
): string | null {
  if (joueurAId === joueurBId) return null;
  if (abandonParId === joueurAId) return joueurBId;
  if (abandonParId === joueurBId) return joueurAId;
  return null;
}

/** Détermine le vainqueur d'un score déjà validé (scoreErreur(score,
 * formatJeu) === null) : joueurAId si son nombre de jeux (premier de chaque
 * set) est en tête sur 2 sets, sinon joueurBId. Renvoie null si le score
 * n'est pas valide pour le format donné (garde défensive — ne devrait pas
 * arriver en usage normal, le format ayant déjà été validé en amont).
 * `formatJeu` doit être celui du match (tournoi le cas échéant, cf. en-tête
 * de ce fichier) : un score valide en super tie-break serait sinon rejeté à
 * tort par la validation par défaut. */
export function vainqueurScore(
  score: string,
  joueurAId: string,
  joueurBId: string,
  formatJeu: FormatJeu = FORMAT_JEU_PAR_DEFAUT
): string | null {
  if (!isScoreValide(score, formatJeu)) return null;
  const sets = canoniserScore(score)
    .split(/\s+/)
    .filter(Boolean)
    .map((set) => {
      const match = SET_REGEX.exec(set)!;
      return { a: Number(match[1]), b: Number(match[2]) };
    });
  const setsGagnesParA = sets.filter((s) => s.a > s.b).length;
  return setsGagnesParA === 2 ? joueurAId : joueurBId;
}
