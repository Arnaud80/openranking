/**
 * Openranking — Validation et interprétation du score d'un match de tennis.
 *
 * Fonctions pures, sans dépendance serveur — partagées entre tous les écrans
 * de saisie de score (cf. src/components/score-entry-form.tsx), testées dans
 * score.test.ts sur le modèle d'elo.ts / elo.test.ts.
 *
 * Format unique : match en 2 sets gagnants (best of 3, pas de super
 * tie-break). Deux ordres de lecture coexistent, jamais mélangés :
 *  - Ordre de stockage (matches.score_propose en base) : toujours
 *    "joueur1 - joueur2" au sens de matches.joueur1_id / joueur2_id, stable
 *    quel que soit qui a saisi le score — c'est l'ordre que vainqueurScore()
 *    et scoreErreur() attendent en entrée.
 *  - Ordre de saisie/affichage : toujours "Vous - Adversaire" du point de vue
 *    de l'utilisateur connecté (auto-saisie, contre-proposition, "Mes
 *    derniers matchs"...). scoreDuPointDeVue() convertit dans un sens ou
 *    l'autre — même fonction utilisée à la saisie (Vous→stockage) et à
 *    l'affichage (stockage→Vous), cf. CLAUDE.md.
 * Le vainqueur n'est jamais présumé (ni le proposant, ni un vainqueur
 * sélectionné manuellement) : il est systématiquement déterminé à partir du
 * score effectivement saisi via vainqueurScore() — sauf abandon (cf.
 * scoreErreurAbandon), où l'autre joueur est vainqueur quel que soit le
 * score. C'est ce qui permet à un joueur de saisir lui-même une défaite (cf.
 * CLAUDE.md, corrigé 2026-07-29 — avant ce correctif, celui qui saisissait un
 * score était toujours déclaré vainqueur quel que soit le score entré).
 */

const SET_REGEX = /^(\d{1,2})-(\d{1,2})(?:\((\d{1,2})\))?$/;

type SetScore = { a: number; b: number };

/** Un set de tennis valide : victoire à 6 jeux avec 2 jeux d'écart minimum
 * (6-0 à 6-4), à 7-5, ou à 7-6 avec tie-break obligatoirement précisé entre
 * parenthèses. Aucune autre combinaison (6-5, 6-6, 8-6...) n'existe en
 * tennis. */
function setEstValide(jeuxGagnant: number, jeuxPerdant: number, tieBreak: number | null): boolean {
  if (jeuxGagnant === 6 && jeuxPerdant <= 4) return tieBreak === null;
  if (jeuxGagnant === 7 && jeuxPerdant === 5) return tieBreak === null;
  if (jeuxGagnant === 7 && jeuxPerdant === 6) return tieBreak !== null && tieBreak >= 0 && tieBreak <= 20;
  return false;
}

/** Aide contextuelle pour la bulle d'aide "?" du formulaire de saisie —
 * référence les noms réels des deux joueurs pour lever toute ambiguïté sur
 * l'ordre de saisie. */
export function scoreFormatHelp(nomA: string, nomB: string): string {
  return `Match en 2 sets gagnants. Un set par groupe, séparés par un espace : jeux de ${nomA} puis jeux de ${nomB} pour chaque set — le vainqueur est déterminé automatiquement à partir du score, inutile de le sélectionner. Sets valides : 6-0 à 6-4, 7-5, ou 7-6 avec le score du tie-break entre parenthèses (ex. 7-6(4)). Exemple : 6-4 3-6 7-5.`;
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
  if (estPremier) return score;
  return score
    .trim()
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
 * cf. score-entry-form.tsx, plutôt qu'un message générique.
 */
export function scoreErreur(score: string): string | null {
  const sets = score.trim().split(/\s+/).filter(Boolean);
  if (sets.length < 2) {
    return "Il manque au moins un set : un match en 2 sets gagnants comporte 2 ou 3 sets.";
  }
  if (sets.length > 3) {
    return "Trop de sets : un match en 2 sets gagnants comporte au maximum 3 sets.";
  }

  const parsedSets: SetScore[] = [];
  for (const set of sets) {
    const match = SET_REGEX.exec(set);
    if (!match) {
      return `« ${set} » n'est pas un score de set valide (format attendu : jeux-jeux, ex. 6-4).`;
    }
    const a = Number(match[1]);
    const b = Number(match[2]);
    const tieBreak = match[3] !== undefined ? Number(match[3]) : null;
    const gagnant = Math.max(a, b);
    const perdant = Math.min(a, b);
    if (gagnant === 7 && perdant === 6 && tieBreak === null) {
      return `Le set « ${set} » doit préciser le score du tie-break entre parenthèses, ex. 7-6(4).`;
    }
    if (!setEstValide(gagnant, perdant, tieBreak)) {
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

export function isScoreValide(score: string): boolean {
  return scoreErreur(score) === null;
}

/**
 * Validation allégée du score au moment d'un abandon : le match s'arrête
 * avant la fin normale (ex. "6-2 2-0"), donc les règles de set complet et de
 * décompte de sets gagnés ne s'appliquent pas — seul le format jeux-jeux de
 * chaque set est vérifié. Le vainqueur en cas d'abandon n'est jamais déduit
 * de ce score (cf. vainqueurAbandon), qui n'est conservé qu'à titre
 * informatif.
 */
export function scoreErreurAbandon(score: string): string | null {
  const sets = score.trim().split(/\s+/).filter(Boolean);
  if (sets.length === 0) {
    return "Indiquez le score au moment de l'abandon (ex. 6-2 2-0).";
  }
  for (const set of sets) {
    if (!SET_REGEX.test(set)) {
      return `« ${set} » n'est pas un score de set valide (format attendu : jeux-jeux, ex. 6-2).`;
    }
  }
  return null;
}

/** Vainqueur en cas d'abandon : toujours l'autre joueur, quel que soit le
 * score déjà joué. */
export function vainqueurAbandon(abandonParId: string, joueurAId: string, joueurBId: string): string {
  return abandonParId === joueurAId ? joueurBId : joueurAId;
}

/** Détermine le vainqueur d'un score déjà validé (scoreErreur(score) ===
 * null) : joueurAId si son nombre de jeux (premier de chaque set) est en
 * tête sur 2 sets, sinon joueurBId. Renvoie null si le score n'est pas
 * valide (garde défensive — ne devrait pas arriver en usage normal, le
 * format ayant déjà été validé en amont). */
export function vainqueurScore(score: string, joueurAId: string, joueurBId: string): string | null {
  if (!isScoreValide(score)) return null;
  const sets = score
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((set) => {
      const match = SET_REGEX.exec(set)!;
      return { a: Number(match[1]), b: Number(match[2]) };
    });
  const setsGagnesParA = sets.filter((s) => s.a > s.b).length;
  return setsGagnesParA === 2 ? joueurAId : joueurBId;
}
