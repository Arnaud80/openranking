export const PREMIER_MATCH_JOURS = [7, 30, 51, 65, 72, 79] as const;
const JOUR = 86_400_000;

/** Ajout de mois calendaires UTC avec dernier jour du mois comme borne. */
export function ajouterMois(date: Date, mois: number): Date {
  const copie = new Date(date);
  const jour = copie.getUTCDate();
  copie.setUTCDate(1);
  copie.setUTCMonth(copie.getUTCMonth() + mois);
  const fin = new Date(Date.UTC(copie.getUTCFullYear(), copie.getUTCMonth() + 1, 0)).getUTCDate();
  copie.setUTCDate(Math.min(jour, fin));
  return copie;
}

export type EtatRelance = {
  user_id: string;
  base_at: string;
  paused_at: string | null;
  paused_ms: number;
  stopped_at: string | null;
  step: number;
  monthly_at: string | null;
  nb_matchs: number;
  last_played: string | null;
};
export type RelanceDue = { kind: "first" | "final" | "monthly"; step: number; key: string };

export function prochaineRelance(etat: EtatRelance, now = new Date()): RelanceDue | null {
  if (etat.paused_at) return null;
  if (etat.nb_matchs > 0) {
    if (!etat.last_played) return null;
    const reprise = Date.parse(etat.last_played) + 30 * JOUR;
    const due = Math.max(reprise, etat.monthly_at ? ajouterMois(new Date(etat.monthly_at), 1).getTime() : 0);
    return now.getTime() >= due ? { kind: "monthly", step: 0, key: `monthly:${due}` } : null;
  }
  if (etat.stopped_at) return null;
  const base = new Date(etat.base_at);
  const duree = now.getTime() - base.getTime() - etat.paused_ms;
  if (now.getTime() >= ajouterMois(base, 3).getTime() + etat.paused_ms) {
    return { kind: "final", step: 6, key: "final" };
  }
  // Un seul rappel dû, le plus récent, même après une interruption du cron.
  const step = PREMIER_MATCH_JOURS.filter(jours => duree >= jours * JOUR).length;
  if (step <= etat.step) return null;
  return { kind: "first", step, key: `first:${base.getTime()}:${step}` };
}
