import { describe, expect, it } from "vitest";
import {
  MESSAGE_PROFIL_INCOMPLET,
  doitForcerCompletionProfil,
  raisonProfilIncomplet,
} from "./profil-complet";

const complet = { prenom: "Jean", nom: "Dupont", sexe: "M" as const, ancre_geo: "club" as const };

describe("raisonProfilIncomplet", () => {
  it("accepte un prénom, un nom, un genre et un club", () => {
    expect(raisonProfilIncomplet(complet)).toBeNull();
  });

  it("accepte une ville de résidence à la place du club", () => {
    expect(raisonProfilIncomplet({ ...complet, ancre_geo: "domicile", sexe: "F" })).toBeNull();
  });

  it("refuse un profil sans nom, sans genre ou sans lieu", () => {
    expect(raisonProfilIncomplet({ ...complet, nom: "  " })).toBe(MESSAGE_PROFIL_INCOMPLET);
    expect(raisonProfilIncomplet({ ...complet, sexe: null })).toBe(MESSAGE_PROFIL_INCOMPLET);
    expect(raisonProfilIncomplet({ ...complet, sexe: "" })).toBe(MESSAGE_PROFIL_INCOMPLET);
    expect(raisonProfilIncomplet({ ...complet, ancre_geo: null })).toBe(MESSAGE_PROFIL_INCOMPLET);
    expect(raisonProfilIncomplet(null)).toBe(MESSAGE_PROFIL_INCOMPLET);
  });
});

describe("doitForcerCompletionProfil", () => {
  it("laisse passer la page de profil, l'auth, l'API et le compte supprimé", () => {
    expect(doitForcerCompletionProfil("/profile")).toBe(false);
    expect(doitForcerCompletionProfil("/auth/callback")).toBe(false);
    expect(doitForcerCompletionProfil("/api/cron")).toBe(false);
    expect(doitForcerCompletionProfil("/compte-supprime")).toBe(false);
  });

  it("autorise la contribution aux clubs sans imposer genre et lieu de jeu",()=>{
    expect(doitForcerCompletionProfil("/clubs")).toBe(false);
    expect(doitForcerCompletionProfil("/clubs/nouveau")).toBe(false);
    expect(doitForcerCompletionProfil("/clubs/id/modifier")).toBe(false);
    expect(doitForcerCompletionProfil("/clubs-autre")).toBe(true);
  });
  it("renvoie le reste du site vers la complétion", () => {
    expect(doitForcerCompletionProfil("/")).toBe(true);
    expect(doitForcerCompletionProfil("/classement")).toBe(true);
    expect(doitForcerCompletionProfil("/signup")).toBe(true);
    expect(doitForcerCompletionProfil("/challenges")).toBe(true);
  });
});
