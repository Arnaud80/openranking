import { describe, it, expect } from "vitest";
import { ajouterMois, prochaineRelance, type EtatRelance } from "./reminder-schedule";
const base: EtatRelance = {user_id: "u", base_at: "2026-01-01T00:00:00Z", paused_at: null, paused_ms: 0, stopped_at: null, step: 0, monthly_at: null, nb_matchs: 0, last_played: null};
const jour = 86400000;
const at = (days: number) => new Date(Date.parse(base.base_at) + days * jour);
describe("premier match", () => {
  it("respecte chaque échéance et n'envoie rien avant J+7", () => {
    expect(prochaineRelance(base, at(6))).toBeNull();
    for (const [i, day] of [7,30,51,65,72,79].entries()) {
      expect(prochaineRelance({...base, step: i}, at(day))?.step).toBe(i+1);
      expect(prochaineRelance({...base, step: i+1}, at(day))).toBeNull();
    }
  });
  it("rattrape seulement l'étape la plus récente et termine à trois mois", () => {
    expect(prochaineRelance(base, at(78))?.step).toBe(5);
    expect(prochaineRelance(base, new Date("2026-04-01T00:00:00Z"))?.kind).toBe("final");
  });
  it("suspend et décale le calendrier de dix jours", () => {
    expect(prochaineRelance({...base, paused_at: base.base_at}, at(100))).toBeNull();
    expect(prochaineRelance({...base, paused_ms: 10*jour}, at(7))).toBeNull();
    expect(prochaineRelance({...base, paused_ms: 10*jour}, at(17))?.step).toBe(1);
    expect(prochaineRelance({...base, paused_ms: 10*jour}, new Date("2026-04-01"))?.kind).toBe("first");
    expect(prochaineRelance({...base, paused_ms: 10*jour}, new Date("2026-04-11"))?.kind).toBe("final");
  });
  it("ne redémarre pas après la fin même si la date du défi change", () => {
    expect(prochaineRelance({...base, stopped_at: base.base_at, base_at: "2026-05-01"}, new Date("2026-09-01"))).toBeNull();
  });
});
describe("rappel mensuel", () => {
  const played = {...base, nb_matchs: 1, stopped_at: base.base_at, last_played: base.base_at};
  it("commence à 30 jours, respecte le mois suivant et la reprise", () => {
    expect(prochaineRelance(played, at(29))).toBeNull();
    expect(prochaineRelance(played, at(30))?.kind).toBe("monthly");
    expect(prochaineRelance({...played, monthly_at: at(30).toISOString()}, new Date("2026-02-27"))).toBeNull();
    expect(prochaineRelance({...played, monthly_at: at(30).toISOString()}, new Date("2026-02-28"))?.kind).toBe("monthly");
    expect(prochaineRelance({...played, last_played: at(40).toISOString()}, at(50))).toBeNull();
  });
  it("suspend aussi les joueurs classés en attente d'un score", () => {
    expect(prochaineRelance({...played, paused_at: at(29).toISOString()}, at(80))).toBeNull();
  });
  it("gère la fin de mois et les années bissextiles", () => {
    expect(ajouterMois(new Date("2028-01-31T12:00:00Z"),1).toISOString()).toBe("2028-02-29T12:00:00.000Z");
  });
});
