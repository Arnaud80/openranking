import { afterEach, describe, expect, it, vi } from "vitest";
import type { DemandeContact } from "./contact";
import {
  adresseIpContact,
  construireEmailContact,
  FENETRE_QUOTA_MS,
  QUOTA_IP,
  verifierQuotaCompte,
  verifierQuotaIp,
} from "./contact-email";

afterEach(() => vi.unstubAllEnvs());

const ORIGINE = "https://openranking.fr";

function demandeBug(surcharges: Partial<DemandeContact> = {}): DemandeContact {
  return {
    type: "bug",
    message: "Le classement ne se charge pas.\nErreur 500 affichée.",
    os: "Linux",
    navigateur: "Firefox",
    page: "/classement",
    images: [],
    siteWeb: "",
    t: Date.now(),
    ...surcharges,
  };
}

describe("construireEmailContact", () => {
  it("construit le sujet de chaque type", () => {
    const expediteur = { nom: "Arnaud Martin", email: "a@b.fr", userId: "u1" };
    expect(construireEmailContact(demandeBug(), expediteur, ORIGINE).sujet).toBe(
      "[Contact] Bug signalé par Arnaud Martin"
    );
    expect(
      construireEmailContact(demandeBug({ type: "feedback" }), expediteur, ORIGINE).sujet
    ).toBe("[Contact] Feedback de Arnaud Martin");
    expect(
      construireEmailContact(
        demandeBug({ type: "partenariat", prenom: "Camille", nom: "Martin", societe: "TC Amiens", email: "c@m.fr" }),
        { email: "c@m.fr" },
        ORIGINE
      ).sujet
    ).toBe("[Contact] Demande de partenariat — Camille Martin (TC Amiens)");
    expect(
      construireEmailContact(
        demandeBug({ type: "autre", prenom: "Camille", nom: "Martin", email: "c@m.fr" }),
        { email: "c@m.fr" },
        ORIGINE
      ).sujet
    ).toBe("[Contact] Message de Camille Martin");
  });

  it("retombe sur l'email quand le nom est absent", () => {
    expect(construireEmailContact(demandeBug(), { email: "a@b.fr", userId: "u1" }, ORIGINE).sujet).toBe(
      "[Contact] Bug signalé par a@b.fr"
    );
  });

  it("échappe le HTML des valeurs utilisateur et convertit les sauts de ligne", () => {
    const { html } = construireEmailContact(
      demandeBug({ message: "Ligne 1\nLigne 2 <script>alert(1)</script>", page: "/x?a=<b>" }),
      { nom: "Arnaud Martin", email: "a@b.fr", userId: "u1" },
      ORIGINE
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Ligne 1<br/>Ligne 2");
    expect(html).toContain("/x?a=&lt;b&gt;");
  });

  it("garde le sujet sur une seule ligne malgré un nom piégé", () => {
    const { sujet } = construireEmailContact(
      demandeBug({ type: "autre", prenom: "Camille\r\nBcc: spam@evil.com", nom: "Martin", email: "c@m.fr" }),
      { email: "c@m.fr" },
      ORIGINE
    );
    expect(sujet).not.toMatch(/[\r\n]/);
  });

  it("inclut le lien du profil du joueur connecté", () => {
    const { html } = construireEmailContact(
      demandeBug(),
      { nom: "Arnaud Martin", email: "a@b.fr", userId: "abc-123" },
      ORIGINE
    );
    expect(html).toContain("https://openranking.fr/players/abc-123");
  });

  it("transforme les images en pièces jointes base64 sans préfixe dataURL", () => {
    const { attachments } = construireEmailContact(
      demandeBug({
        images: [
          { nom: "a.jpg", dataUrl: "data:image/jpeg;base64,AAAA" },
          { nom: "b.png", dataUrl: "data:image/png;base64,BBBB" },
        ],
      }),
      { nom: "Arnaud Martin", email: "a@b.fr" },
      ORIGINE
    );
    expect(attachments).toEqual([
      { filename: "capture-1.jpg", content: "AAAA" },
      { filename: "capture-2.png", content: "BBBB" },
    ]);
  });
});

describe("verifierQuotaIp", () => {
  it("accepte jusqu'au quota puis refuse, par IP indépendante", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < QUOTA_IP; i++) {
      expect(verifierQuotaIp("1.2.3.4", t0 + i)).toBe(true);
    }
    expect(verifierQuotaIp("1.2.3.4", t0 + QUOTA_IP)).toBe(false);
    expect(verifierQuotaIp("5.6.7.8", t0 + QUOTA_IP)).toBe(true);
  });

  it("réaccepte une fois la fenêtre écoulée", () => {
    const t0 = 50_000_000;
    for (let i = 0; i < QUOTA_IP; i++) {
      expect(verifierQuotaIp("9.9.9.9", t0)).toBe(true);
    }
    expect(verifierQuotaIp("9.9.9.9", t0 + 1)).toBe(false);
    expect(verifierQuotaIp("9.9.9.9", t0 + FENETRE_QUOTA_MS + 1)).toBe(true);
  });

  it("sépare les quotas IP et compte même avec une clé forgée", () => {
    const t0 = 90_000_000;
    const victime = "victime-quota";
    for (let i = 0; i < QUOTA_IP; i++) {
      expect(verifierQuotaCompte(victime, t0 + i)).toBe(true);
    }
    expect(verifierQuotaCompte(victime, t0 + QUOTA_IP)).toBe(false);
    expect(verifierQuotaIp(`compte:${victime}`, t0 + QUOTA_IP)).toBe(true);
  });
});

describe("adresseIpContact", () => {
  it("privilégie l'en-tête Vercel et ignore le X-Forwarded-For forgé", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");
    const entetes = new Headers({
      "x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1",
      "x-forwarded-for": "compte:victime",
    });
    expect(adresseIpContact(entetes)).toBe("203.0.113.10");
    expect(adresseIpContact(new Headers({ "x-forwarded-for": "198.51.100.20" }))).toBe("inconnue");
  });

  it("garde un repli local valide hors production", () => {
    vi.stubEnv("VERCEL_ENV", "development");
    vi.stubEnv("NODE_ENV", "development");
    expect(adresseIpContact(new Headers({ "x-forwarded-for": "198.51.100.20" }))).toBe("198.51.100.20");
    expect(adresseIpContact(new Headers())).toBe("127.0.0.1");
  });
});
