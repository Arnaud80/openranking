import { describe, expect, it } from "vitest";

import {
  auditDoitEchouer,
  deciderAlerte,
  empreinte,
  fusionnerFailles,
  lireRapport,
} from "./security-alert.mjs";

function rapport(vulnerabilities) {
  return { auditReportVersion: 2, vulnerabilities };
}

const next = {
  next: {
    severity: "critical",
    via: [
      { severity: "high", title: "DoS", url: "https://example.test/dos" },
      {
        severity: "critical",
        title: "Exécution à distance",
        url: "https://example.test/rce",
      },
    ],
  },
};

const vitest = {
  vitest: {
    severity: "critical",
    via: [
      {
        severity: "critical",
        title: "API Vitest",
        url: "https://example.test/vitest",
      },
    ],
  },
};

describe("fusionnerFailles", () => {
  it("ne retient que les avis critiques et distingue production et outils", () => {
    const failles = fusionnerFailles(rapport(next), rapport({ ...next, ...vitest }));
    expect(failles).toEqual([
      {
        paquet: "next",
        titre: "Exécution à distance",
        url: "https://example.test/rce",
        portee: "production",
      },
      {
        paquet: "vitest",
        titre: "API Vitest",
        url: "https://example.test/vitest",
        portee: "outil",
      },
    ]);
  });

  it("refuse un rapport qui n'est pas un audit", () => {
    expect(() => lireRapport({ error: "réseau" })).toThrow(/inutilisable/);
  });
});

describe("auditDoitEchouer", () => {
  it("échoue sur une sévérité haute en production ou une critique d'outil", () => {
    expect(auditDoitEchouer(rapport(next), rapport(next))).toBe(true);
    expect(
      auditDoitEchouer(
        rapport({ cookie: { severity: "low", via: [] } }),
        rapport(vitest),
      ),
    ).toBe(true);
    expect(
      auditDoitEchouer(
        rapport({ cookie: { severity: "low", via: [] } }),
        rapport({ cookie: { severity: "low", via: [] } }),
      ),
    ).toBe(false);
  });
});

describe("deciderAlerte", () => {
  const failles = fusionnerFailles(rapport(next), rapport(next));
  const actuelle = empreinte(failles);

  it("prévient à la première liste de critiques", () => {
    const decision = deciderAlerte({
      failles,
      empreintePrecedente: "",
      nodeOk: true,
      messageNode: "",
    });
    expect(decision.envoyer).toBe(true);
    expect(decision.sujet).toBe("Openranking — 1 faille critique");
    expect(decision.texte).toMatch(/\[production\] next/);
    expect(decision.empreinte).toBe(actuelle);
  });

  it("se tait si la liste est inchangée et que Node.js est à jour", () => {
    const decision = deciderAlerte({
      failles,
      empreintePrecedente: actuelle,
      nodeOk: true,
      messageNode: "",
    });
    expect(decision.envoyer).toBe(false);
  });

  it("prévient à chaque échec Node.js, même sans critique nouvelle", () => {
    const decision = deciderAlerte({
      failles,
      empreintePrecedente: actuelle,
      nodeOk: false,
      messageNode: "Node.js v24.22.0 est antérieur à la livraison security 24.22.1.",
    });
    expect(decision.envoyer).toBe(true);
    expect(decision.sujet).toMatch(/Node\.js/);
    expect(decision.texte).toMatch(/24\.22\.1/);
    expect(decision.texte).not.toMatch(/Exécution à distance/);
  });

  it("prévient quand les critiques disparaissent", () => {
    const decision = deciderAlerte({
      failles: [],
      empreintePrecedente: actuelle,
      nodeOk: true,
      messageNode: "",
    });
    expect(decision.envoyer).toBe(true);
    expect(decision.sujet).toMatch(/plus de faille/);
  });
});
