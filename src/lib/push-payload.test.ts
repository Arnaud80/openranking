import { describe, expect, it } from "vitest";
import { cheminNotification, payloadNotification, texteDepuisHtml } from "@/lib/push-payload";

describe("cheminNotification", () => {
  it("garde un chemin du site", () => {
    expect(cheminNotification("/challenges")).toBe("/challenges");
    expect(cheminNotification("/tournaments/abc?x=1")).toBe("/tournaments/abc?x=1");
  });

  it("réduit une URL absolue à son chemin", () => {
    expect(cheminNotification("https://openranking.fr/challenges")).toBe("/challenges");
    expect(cheminNotification("https://staging.openranking.fr/classement")).toBe("/classement");
  });

  it("refuse un schéma ou un chemin qui ne s'ouvre pas sur le site", () => {
    expect(cheminNotification("javascript:alert(1)")).toBeNull();
    expect(cheminNotification("//evil.example/challenges")).toBeNull();
    expect(cheminNotification("")).toBeNull();
  });

  it("ne conserve que le chemin d'une origine inconnue", () => {
    expect(cheminNotification("https://evil.example/challenges")).toBe("/challenges");
  });
});

describe("payloadNotification", () => {
  it("reprend l'objet et la phrase, sans le balisage", () => {
    const payload = payloadNotification(
      "Nouveau défi de Camille",
      "<strong>Camille</strong> vous a défié sur Openranking. Répondez avant le 1 octobre.",
      "https://openranking.fr/challenges"
    );
    expect(payload).toEqual({
      titre: "Nouveau défi de Camille",
      corps: "Camille vous a défié sur Openranking. Répondez avant le 1 octobre.",
      url: "/challenges",
    });
  });

  it("tronque un texte trop long et retombe sur un titre", () => {
    const payload = payloadNotification("   ", "x".repeat(400), "/");
    expect(payload?.titre).toBe("Openranking");
    expect(payload?.corps.endsWith("…")).toBe(true);
    expect(payload?.corps.length).toBeLessThanOrEqual(180);
  });

  it("ne produit rien si l'adresse n'est pas ouvrable", () => {
    expect(payloadNotification("Sujet", "Phrase", "javascript:alert(1)")).toBeNull();
  });
});

describe("texteDepuisHtml", () => {
  it("décode les entités échappées pour l'e-mail", () => {
    expect(texteDepuisHtml("Tom &amp; Jerry a joué 6&lt;0")).toBe("Tom & Jerry a joué 6<0");
  });
});
