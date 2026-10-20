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

export interface QualifiePhaseFinale {
  userId: string;
  poolId: string;
  /** Rang final dans la poule (1 = vainqueur). */
  rang: number;
  elo: number;
}

/** Qualifiés d'une phase finale, à partir des joueurs qui ont un classement
 * de poule. L'effectif est celui de la poule classée : 3 joueurs ou moins,
 * seul le 1er ; 4 ou 5, les 2 premiers. */
export function qualifiePhaseFinale<T extends { userId: string; poolId: string; rang: number }>(
  classes: T[]
): T[] {
  const parPoule = new Map<string, T[]>();
  for (const joueur of classes) {
    const liste = parPoule.get(joueur.poolId) ?? [];
    liste.push(joueur);
    parPoule.set(joueur.poolId, liste);
  }
  const qualifies: T[] = [];
  for (const joueurs of parPoule.values()) {
    const places = joueurs.length <= 3 ? 1 : 2;
    for (const joueur of joueurs) {
      if (joueur.rang >= 1 && joueur.rang <= places) qualifies.push(joueur);
    }
  }
  return qualifies;
}

function comparerEloPuisId(a: { elo: number; userId: string }, b: { elo: number; userId: string }): number {
  return b.elo - a.elo || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
}

/** Place les qualifiés dans un tableau à élimination directe. Les deux
 * qualifiés d'une même poule sont dans des moitiés opposées (ils ne se
 * retrouvent qu'en finale). Dans chaque moitié, les exempts vont aux 1ers
 * les mieux classés, et un match du premier tour oppose un 1er à un 2e
 * d'une autre poule quand les deux sont là. Renvoie null s'il n'y a pas
 * au moins deux qualifiés. */
export function tiragePhaseFinale(qualifies: QualifiePhaseFinale[]): BracketResult | null {
  if (qualifies.length < 2) return null;

  const dimension = nextPowerOfTwo(qualifies.length);
  const tailleMoitie = dimension / 2;

  const parPoule = new Map<string, QualifiePhaseFinale[]>();
  for (const joueur of qualifies) {
    const liste = parPoule.get(joueur.poolId) ?? [];
    liste.push(joueur);
    parPoule.set(joueur.poolId, liste);
  }

  const duos: { premier: QualifiePhaseFinale; second: QualifiePhaseFinale }[] = [];
  const solos: QualifiePhaseFinale[] = [];
  for (const joueurs of parPoule.values()) {
    const premier = joueurs.find((j) => j.rang === 1) ?? null;
    const second = joueurs.find((j) => j.rang === 2) ?? null;
    if (premier && second) duos.push({ premier, second });
    else solos.push(premier ?? joueurs[0]);
  }
  duos.sort((a, b) => comparerEloPuisId(a.premier, b.premier));
  solos.sort(comparerEloPuisId);

  const listes: QualifiePhaseFinale[][] = [[], []];
  duos.forEach((duo, i) => {
    const cote = i % 2;
    listes[cote].push(duo.premier);
    listes[1 - cote].push(duo.second);
  });
  for (const solo of solos) {
    const candidats = ([0, 1] as const).filter((cote) => listes[cote].length < tailleMoitie);
    if (candidats.length === 0) {
      throw new Error("Phase finale : une moitié du tableau est trop pleine");
    }
    candidats.sort((a, b) => {
      if (listes[a].length !== listes[b].length) return listes[a].length - listes[b].length;
      const rang1 = (cote: number) => listes[cote].filter((j) => j.rang === 1).length;
      if (rang1(a) !== rang1(b)) return rang1(a) - rang1(b);
      return a - b;
    });
    listes[candidats[0]].push(solo);
  }

  const feuilles = [
    ...arrangerMoitie(listes[0], tailleMoitie),
    ...arrangerMoitie(listes[1], tailleMoitie),
  ];

  const entries: BracketEntry[] = [];
  for (let pos = 0; pos < feuilles.length; pos++) {
    const joueur = feuilles[pos];
    if (!joueur) continue;
    entries.push({
      userId: joueur.userId,
      bracketPosition: pos,
      teteDeSerie: joueur.rang === 1 && feuilles[pos ^ 1] == null,
    });
  }

  const matches: BracketMatch[] = [];
  const totalTours = Math.round(Math.log2(dimension));

  function resoudre(tour: number, indexPaire: number): { connu: boolean; userId?: string } {
    if (tour === 1) {
      const a = feuilles[indexPaire * 2];
      const b = feuilles[indexPaire * 2 + 1];
      if (a && b) {
        matches.push({
          round: 1,
          bracketPosition: indexPaire,
          joueur1UserId: a.userId,
          joueur2UserId: b.userId,
        });
        return { connu: false };
      }
      const exempt = a ?? b;
      return exempt ? { connu: true, userId: exempt.userId } : { connu: false };
    }
    const gauche = resoudre(tour - 1, indexPaire * 2);
    const droite = resoudre(tour - 1, indexPaire * 2 + 1);
    if (gauche.connu && droite.connu && gauche.userId && droite.userId) {
      matches.push({
        round: tour,
        bracketPosition: indexPaire,
        joueur1UserId: gauche.userId,
        joueur2UserId: droite.userId,
      });
    }
    return { connu: false };
  }

  resoudre(totalTours, 0);

  if (entries.length !== qualifies.length) {
    throw new Error("Phase finale : un qualifié manque au tableau");
  }
  if (qualifies.length > 2) {
    const parId = new Map(qualifies.map((q) => [q.userId, q]));
    for (const match of matches) {
      if (match.round !== 1) continue;
      const a = parId.get(match.joueur1UserId);
      const b = parId.get(match.joueur2UserId);
      if (a && b && a.poolId === b.poolId) {
        throw new Error("Phase finale : deux joueurs de la même poule au premier tour");
      }
    }
    for (const duo of duos) {
      const pos1 = entries.find((e) => e.userId === duo.premier.userId)?.bracketPosition ?? 0;
      const pos2 = entries.find((e) => e.userId === duo.second.userId)?.bracketPosition ?? 0;
      const memeMoitie = pos1 < tailleMoitie === pos2 < tailleMoitie;
      if (memeMoitie) {
        throw new Error("Phase finale : une poule retrouve ses deux qualifiés dans la même moitié");
      }
    }
  }

  return { entries, matches };
}

/** Répartit une moitié du tableau : exempts d'abord pour les 1ers les mieux
 * classés, puis les matchs (un 1er contre le 2e le plus faible disponible). */
function arrangerMoitie(
  joueurs: QualifiePhaseFinale[],
  taille: number
): (QualifiePhaseFinale | null)[] {
  if (joueurs.length > taille) {
    throw new Error("Phase finale : une moitié du tableau est trop pleine");
  }
  if (taille === 1) return [joueurs[0] ?? null];

  const parEloDesc = (a: QualifiePhaseFinale, b: QualifiePhaseFinale) => comparerEloPuisId(a, b);
  const parEloAsc = (a: QualifiePhaseFinale, b: QualifiePhaseFinale) => comparerEloPuisId(b, a);
  const premiers = joueurs.filter((j) => j.rang === 1).sort(parEloDesc);
  const autres = joueurs.filter((j) => j.rang !== 1).sort(parEloDesc);
  const nbExempts = taille - joueurs.length;
  const exempts: QualifiePhaseFinale[] = [];
  for (const joueur of [...premiers, ...autres]) {
    if (exempts.length >= nbExempts) break;
    exempts.push(joueur);
  }
  const exemptIds = new Set(exempts.map((j) => j.userId));
  const restePremiers = premiers.filter((j) => !exemptIds.has(j.userId));
  const resteAutres = autres.filter((j) => !exemptIds.has(j.userId)).sort(parEloAsc);

  const paires: [QualifiePhaseFinale, QualifiePhaseFinale][] = [];
  while (restePremiers.length > 0 && resteAutres.length > 0) {
    paires.push([restePremiers.shift()!, resteAutres.shift()!]);
  }
  const reste = [...restePremiers, ...resteAutres];
  while (reste.length >= 2) {
    paires.push([reste.shift()!, reste.shift()!]);
  }
  if (reste.length > 0) {
    throw new Error("Phase finale : joueur sans exempt ni adversaire");
  }

  const slots: (QualifiePhaseFinale | null)[] = Array(taille).fill(null);
  let index = 0;
  for (const exempt of exempts) {
    slots[index] = exempt;
    slots[index + 1] = null;
    index += 2;
  }
  for (const [a, b] of paires) {
    slots[index] = a;
    slots[index + 1] = b;
    index += 2;
  }
  return slots;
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
