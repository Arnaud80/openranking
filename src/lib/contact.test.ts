import { describe, expect, it } from "vitest";
import {
  analyserUserAgent,
  DELAI_MAX_MS,
  DELAI_MIN_MS,
  estSpamHoneypot,
  MAX_TAILLE_DATAURL,
  motifRefusTemporel,
  validerDemandeContact,
  type DemandeContact,
} from "./contact";

const UA_WINDOWS_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const UA_MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const UA_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const UA_ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:126.0) Gecko/126.0 Firefox/126.0";
const UA_WINDOWS_EDGE =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0";
const UA_LINUX_CHROME =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function demandeBase(surcharges: Partial<DemandeContact> = {}): DemandeContact {
  return {
    type: "autre",
    message: "Bonjour, ceci est un message de test suffisamment long.",
    prenom: "Camille",
    nom: "Martin",
    email: "camille@example.fr",
    siteWeb: "",
    t: Date.now(),
    ...surcharges,
  };
}

const DATAURL_JPEG_VALIDE = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

describe("analyserUserAgent", () => {
  it("détecte Windows + Chrome", () => {
    expect(analyserUserAgent(UA_WINDOWS_CHROME)).toEqual({ os: "Windows", navigateur: "Chrome" });
  });

  it("détecte macOS + Safari (Chrome absent)", () => {
    expect(analyserUserAgent(UA_MAC_SAFARI)).toEqual({ os: "macOS", navigateur: "Safari" });
  });

  it("détecte iOS avant macOS (UA iPhone contenant « like Mac OS X »)", () => {
    expect(analyserUserAgent(UA_IOS).os).toBe("iOS");
  });

  it("détecte Android avant Linux, et Firefox", () => {
    expect(analyserUserAgent(UA_ANDROID_FIREFOX)).toEqual({ os: "Android", navigateur: "Firefox" });
  });

  it("détecte Edge avant Chrome (UA Edge contenant Chrome/)", () => {
    expect(analyserUserAgent(UA_WINDOWS_EDGE).navigateur).toBe("Edge");
  });

  it("détecte Linux", () => {
    expect(analyserUserAgent(UA_LINUX_CHROME).os).toBe("Linux");
  });

  it("renvoie des champs vides pour un UA inconnu", () => {
    expect(analyserUserAgent("curl/8.5.0")).toEqual({ os: "", navigateur: "" });
  });
});

describe("validerDemandeContact", () => {
  it("accepte une demande « autre » complète", () => {
    expect(validerDemandeContact(demandeBase(), false)).toEqual([]);
  });

  it("rejette un type inconnu", () => {
    expect(validerDemandeContact(demandeBase({ type: "hack" as never }), true)).toEqual([
      "Type de demande invalide.",
    ]);
  });

  it("rejette bug et feedback pour un visiteur non connecté", () => {
    for (const type of ["bug", "feedback"] as const) {
      expect(validerDemandeContact(demandeBase({ type }), false)).toEqual([
        "Connectez-vous pour envoyer ce type de demande.",
      ]);
    }
  });

  it("accepte un bug d'un joueur connecté sans exiger prénom/nom/email", () => {
    const demande = demandeBase({
      type: "bug",
      prenom: undefined,
      nom: undefined,
      email: undefined,
      os: "Linux",
      navigateur: "Firefox",
      page: "/classement",
      images: [{ nom: "capture.jpg", dataUrl: DATAURL_JPEG_VALIDE }],
    });
    expect(validerDemandeContact(demande, true)).toEqual([]);
  });

  it("rejette un message trop court ou trop long", () => {
    expect(validerDemandeContact(demandeBase({ message: "court" }), false)).toEqual([
      "Le message est trop court (10 caractères minimum).",
    ]);
    expect(validerDemandeContact(demandeBase({ message: "x".repeat(5001) }), false)).toEqual([
      "Le message est trop long (5000 caractères maximum).",
    ]);
  });

  it("exige prénom, nom, société et email pour un partenariat", () => {
    const erreurs = validerDemandeContact(
      demandeBase({ type: "partenariat", prenom: "", nom: "", societe: "", email: "" }),
      false
    );
    expect(erreurs).toContain("Le prénom est obligatoire.");
    expect(erreurs).toContain("Le nom est obligatoire.");
    expect(erreurs).toContain("La société est obligatoire.");
    expect(erreurs).toContain("L'adresse email est obligatoire.");
  });

  it("n'exige pas la société pour « autre »", () => {
    expect(validerDemandeContact(demandeBase({ societe: undefined }), false)).toEqual([]);
  });

  it("rejette un email invalide ou contenant un saut de ligne", () => {
    for (const email of ["pas-un-email", "a@b", "a@b.fr\nBcc: spam@evil.com"]) {
      expect(validerDemandeContact(demandeBase({ email }), false)).toEqual([
        "L'adresse email est invalide.",
      ]);
    }
  });

  it("rejette plus de 3 images", () => {
    const image = { nom: "c.jpg", dataUrl: DATAURL_JPEG_VALIDE };
    const demande = demandeBase({ type: "bug", images: [image, image, image, image] });
    expect(validerDemandeContact(demande, true)).toEqual(["3 captures d'écran maximum."]);
  });

  it("rejette un dataURL qui n'est pas une image autorisée", () => {
    const demande = demandeBase({
      type: "bug",
      images: [{ nom: "page.html", dataUrl: "data:text/html;base64,PHNjcmlwdD4=" }],
    });
    expect(validerDemandeContact(demande, true)).toEqual([
      "Une des captures d'écran n'est pas une image valide.",
    ]);
  });

  it("rejette un dataURL trop volumineux", () => {
    const demande = demandeBase({
      type: "bug",
      images: [{ nom: "c.jpg", dataUrl: `data:image/jpeg;base64,${"A".repeat(MAX_TAILLE_DATAURL)}` }],
    });
    expect(validerDemandeContact(demande, true)).toEqual([
      "Une des captures d'écran est trop volumineuse.",
    ]);
  });

  it("rejette des images sur un type autre que bug", () => {
    const demande = demandeBase({ images: [{ nom: "c.jpg", dataUrl: DATAURL_JPEG_VALIDE }] });
    expect(validerDemandeContact(demande, false)).toEqual([
      "Les captures d'écran ne sont possibles que pour un signalement de bug.",
    ]);
  });
});

describe("estSpamHoneypot / motifRefusTemporel", () => {
  it("détecte le honeypot rempli", () => {
    expect(estSpamHoneypot({ siteWeb: "" })).toBe(false);
    expect(estSpamHoneypot({ siteWeb: "   " })).toBe(false);
    expect(estSpamHoneypot({ siteWeb: "https://spam.example" })).toBe(true);
  });

  it("rejette une soumission plus rapide que le délai minimal", () => {
    const maintenant = 1_000_000;
    expect(motifRefusTemporel({ t: maintenant - DELAI_MIN_MS + 1 }, maintenant)).toBe("trop_rapide");
    expect(motifRefusTemporel({ t: maintenant - DELAI_MIN_MS - 1 }, maintenant)).toBeNull();
  });

  it("distingue un timestamp périmé d'une soumission trop rapide", () => {
    const maintenant = 1_000_000_000;
    expect(motifRefusTemporel({ t: maintenant - DELAI_MAX_MS - 1 }, maintenant)).toBe("perime");
  });

  it("traite un timestamp futur comme une soumission trop rapide", () => {
    const maintenant = 1_000_000_000;
    expect(motifRefusTemporel({ t: maintenant + 60_000 }, maintenant)).toBe("trop_rapide");
  });
});
