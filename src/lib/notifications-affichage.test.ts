import { describe, expect, it } from "vitest";
import { affichageNotifications, type ContexteNotifications } from "@/lib/notifications-affichage";

function contexte(partiel: Partial<ContexteNotifications> = {}): ContexteNotifications {
  return {
    ios: false,
    installe: false,
    connecte: true,
    permission: "default",
    abonne: false,
    clePresente: true,
    installMasque: false,
    pushMasque: false,
    ...partiel,
  };
}

describe("affichageNotifications", () => {
  it("propose l'activation sur un ordinateur qui n'a pas installé le site", () => {
    const affichage = affichageNotifications(contexte());
    expect(affichage.exigerEcranAccueil).toBe(false);
    expect(affichage.notificationsPossibles).toBe(true);
    expect(affichage.montrerBoutonActivation).toBe(true);
    expect(affichage.montrerBandeauNotifications).toBe(true);
  });

  it("demande l'écran d'accueil sur iOS tant que le site n'est pas ouvert depuis l'icône", () => {
    const affichage = affichageNotifications(contexte({ ios: true }));
    expect(affichage.exigerEcranAccueil).toBe(true);
    expect(affichage.notificationsPossibles).toBe(false);
    expect(affichage.montrerBoutonActivation).toBe(false);
    expect(affichage.montrerBandeauNotifications).toBe(false);
    expect(affichage.montrerBandeauInstallation).toBe(true);
  });

  it("autorise l'activation une fois iOS installé", () => {
    const affichage = affichageNotifications(contexte({ ios: true, installe: true }));
    expect(affichage.exigerEcranAccueil).toBe(false);
    expect(affichage.montrerBoutonActivation).toBe(true);
    expect(affichage.montrerBandeauInstallation).toBe(false);
  });

  it("retire le bouton quand la permission est refusée ou que ce navigateur est déjà abonné", () => {
    expect(affichageNotifications(contexte({ permission: "denied" })).montrerBoutonActivation).toBe(false);
    expect(affichageNotifications(contexte({ abonne: true })).montrerBoutonActivation).toBe(false);
    expect(affichageNotifications(contexte({ permission: "unsupported" })).notificationsPossibles).toBe(false);
    expect(affichageNotifications(contexte({ clePresente: false })).montrerBandeauNotifications).toBe(false);
  });

  it("masque seulement le bandeau quand le joueur a choisi Plus tard", () => {
    const affichage = affichageNotifications(contexte({ pushMasque: true }));
    expect(affichage.montrerBandeauNotifications).toBe(false);
    expect(affichage.montrerBoutonActivation).toBe(true);
  });

  it("garde le bandeau d'installation tant qu'il n'est pas fermé, sans l'exiger pour s'abonner", () => {
    expect(affichageNotifications(contexte()).montrerBandeauInstallation).toBe(true);
    expect(affichageNotifications(contexte({ installMasque: true })).montrerBandeauInstallation).toBe(false);
    expect(affichageNotifications(contexte({ connecte: false })).montrerBoutonActivation).toBe(false);
  });
});
