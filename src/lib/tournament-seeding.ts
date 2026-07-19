/**
 * Openranking — Tirage au sort des tournois (poules et tableau à
 * élimination directe).
 *
 * Fonctions pures, sans dépendance serveur (pas de Supabase, pas de
 * next/headers) — importables aussi bien depuis src/lib/tournaments.ts
 * (Server Actions) que depuis un composant client (aperçu du tirage avant
 * confirmation, cf. src/components/tournament-generate-panel.tsx). Testées
 * dans tournament-seeding.test.ts, sur le modèle d'elo.ts / elo.test.ts.
 */

export interface SeedablePlayer {
  userId: string;
  elo: number;
}

export interface Pool {
  nom: string;
  participants: SeedablePlayer[];
}

/** Répartit les joueurs en poules par niveau (snake draft sur l'ELO
 * décroissant) pour équilibrer le niveau moyen de chaque poule. */
export function seedPools(players: SeedablePlayer[], poolSize: number): Pool[] {
  if (poolSize < 3 || poolSize > 5) {
    throw new Error("La taille de poule doit être comprise entre 3 et 5");
  }
  if (players.length < poolSize) {
    throw new Error("Pas assez de joueurs pour former une poule");
  }

  const sorted = [...players].sort((a, b) => b.elo - a.elo);
  const nbPools = Math.ceil(sorted.length / poolSize);
  const pools: Pool[] = Array.from({ length: nbPools }, (_, i) => ({
    nom: `Poule ${String.fromCharCode(65 + i)}`,
    participants: [],
  }));

  let pool = 0;
  let direction = 1;
  for (const player of sorted) {
    pools[pool].participants.push(player);
    const next = pool + direction;
    if (next < 0 || next >= nbPools) {
      direction *= -1;
    } else {
      pool = next;
    }
  }
  return pools;
}

export interface BracketEntry {
  userId: string;
  bracketPosition: number;
  teteDeSerie: boolean;
}

export interface BracketMatch {
  round: number;
  bracketPosition: number;
  joueur1UserId: string;
  joueur2UserId: string;
}

export interface BracketResult {
  entries: BracketEntry[];
  matches: BracketMatch[];
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Positions standard des têtes de série dans un tableau de taille `size`
 * (puissance de 2) : result[i] = emplacement (0-indexé) de la tête de série
 * de rang i (0 = la plus forte). Algorithme récursif classique (chaque
 * nouvelle paire de têtes de série est placée aux deux extrémités de la plus
 * petite fraction du tableau ne contenant pas encore de tête de série),
 * cohérent avec la règle FFT "en haut/bas des moitiés, quarts, huitièmes...". */
function standardSeedPositions(size: number): number[] {
  let seeds = [0];
  let n = 1;
  while (n < size) {
    const next: number[] = [];
    for (const s of seeds) {
      next.push(s);
      next.push(2 * n - 1 - s);
    }
    seeds = next;
    n *= 2;
  }
  return seeds;
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

type PairSlot =
  | { type: "empty" }
  | { type: "bye"; userId: string }
  | { type: "match"; userIdA: string; userIdB: string };

/**
 * Génère un tableau à élimination directe inspiré de la méthode FFT
 * ("Méthode d'Elaboration des Tableaux") : dimension = puissance de 2 >=
 * effectif, exempts = dimension - effectif (les joueurs les mieux classés,
 * traités comme têtes de série — simplification assumée : NTS = exempts, cf.
 * plan de cette fonctionnalité), placés aux positions standard
 * (moitiés/quarts/huitièmes...). Les joueurs de "prétour" restants sont
 * appariés aléatoirement entre eux ("tirage au sort").
 *
 * Retourne les entrées de tableau (position initiale + tête de série) pour
 * TOUS les joueurs, et la liste des matchs immédiatement connaissables : tout
 * le 1er tour, plus tout match de tour 2+ dont les deux occupants sont déjà
 * connus sans résultat nécessaire (deux exempts voisins dans l'arbre). Les
 * tours suivants sont créés au fil de l'eau par la RPC
 * advance_tournament_bracket à mesure que les résultats arrivent.
 */
export function seedBracket(players: SeedablePlayer[]): BracketResult {
  const n = players.length;
  if (n < 2) {
    throw new Error("Il faut au moins 2 joueurs pour générer un tableau");
  }

  const dimension = nextPowerOfTwo(n);
  const nbExempts = dimension - n;
  const sorted = [...players].sort((a, b) => b.elo - a.elo);
  const exempts = sorted.slice(0, nbExempts);
  const pretour = shuffle(sorted.slice(nbExempts));

  const nbPairSlots = dimension / 2;
  const seedSlots = standardSeedPositions(dimension).slice(0, nbExempts);
  const pairSlots: PairSlot[] = Array.from({ length: nbPairSlots }, () => ({ type: "empty" }));

  exempts.forEach((player, i) => {
    const slot = seedSlots[i];
    pairSlots[Math.floor(slot / 2)] = { type: "bye", userId: player.userId };
  });

  let pretourIndex = 0;
  for (let p = 0; p < nbPairSlots; p++) {
    if (pairSlots[p].type === "empty") {
      const userIdA = pretour[pretourIndex++].userId;
      const userIdB = pretour[pretourIndex++].userId;
      pairSlots[p] = { type: "match", userIdA, userIdB };
    }
  }

  const entries: BracketEntry[] = [];
  for (let p = 0; p < nbPairSlots; p++) {
    const slot = pairSlots[p];
    if (slot.type === "bye") {
      entries.push({ userId: slot.userId, bracketPosition: 2 * p, teteDeSerie: true });
    } else if (slot.type === "match") {
      entries.push({ userId: slot.userIdA, bracketPosition: 2 * p, teteDeSerie: false });
      entries.push({ userId: slot.userIdB, bracketPosition: 2 * p + 1, teteDeSerie: false });
    }
  }

  const matches: BracketMatch[] = [];
  const totalRounds = Math.round(Math.log2(dimension));

  function resolve(round: number, pairIndex: number): { known: boolean; userId?: string } {
    if (round === 1) {
      const slot = pairSlots[pairIndex];
      if (slot.type === "bye") return { known: true, userId: slot.userId };
      if (slot.type === "match") {
        matches.push({
          round: 1,
          bracketPosition: pairIndex,
          joueur1UserId: slot.userIdA,
          joueur2UserId: slot.userIdB,
        });
      }
      return { known: false };
    }
    const left = resolve(round - 1, pairIndex * 2);
    const right = resolve(round - 1, pairIndex * 2 + 1);
    if (left.known && right.known && left.userId && right.userId) {
      matches.push({ round, bracketPosition: pairIndex, joueur1UserId: left.userId, joueur2UserId: right.userId });
    }
    return { known: false };
  }

  resolve(totalRounds, 0);

  return { entries, matches };
}
