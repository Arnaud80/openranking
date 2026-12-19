import { describe, expect, it } from "vitest";

import {
  derniereLivraisonSecurity,
  evaluerRuntimeNode,
  majeureEngines,
  majeuresNodeVercel,
  majeureVisee,
} from "./node-security-policy.mjs";

const index = [
  { version: "v26.12.1", security: true },
  { version: "v26.12.0", security: false },
  { version: "v24.22.1", security: true },
  { version: "v24.22.0", security: true },
  { version: "v24.21.0", security: false },
  { version: "v22.23.4", security: true },
  { version: "pas-une-version", security: true },
];

const pageVercel = `
Current available versions are:

- **24.x** (default)
- **22.x**

Only major versions are available.
`;

const pageVercelActuelle = `
Vercel supports these Node.js major versions:

- **26.x** (default)
- **24.x**
- **22.x**

Only major versions are available.
`;

describe("majeuresNodeVercel", () => {
  it("lit les majeures annoncées", () => {
    expect(majeuresNodeVercel(pageVercel)).toEqual([24, 22]);
  });

  it("lit le nouveau libellé Vercel", () => {
    expect(majeuresNodeVercel(pageVercelActuelle)).toEqual([26, 24, 22]);
  });

  it("échoue si le libellé a disparu", () => {
    expect(() => majeuresNodeVercel("rien")).toThrow(/introuvable/);
  });
});

describe("moteur de version", () => {
  it("n'accepte qu'une majeure explicite", () => {
    expect(majeureEngines("24.x")).toBe(24);
    expect(() => majeureEngines(">=22.0.0")).toThrow(/24\.x/);
  });

  it("retient la dernière livraison security de la majeure", () => {
    expect(derniereLivraisonSecurity(index, 24)).toEqual([24, 22, 1]);
    expect(derniereLivraisonSecurity(index, 20)).toBeNull();
  });

  it("vise 26 dès que Vercel le liste", () => {
    expect(majeureVisee([24, 22])).toBe(24);
    expect(majeureVisee([26, 24, 22])).toBe(26);
    expect(majeureVisee([22])).toBeNull();
  });
});

describe("evaluerRuntimeNode", () => {
  const vercel = majeuresNodeVercel(pageVercel);

  it("accepte 24.22.1 tant que Vercel ne liste pas 26", () => {
    const resultat = evaluerRuntimeNode({
      versionInstallee: "v24.22.1",
      enginesNode: "24.x",
      indexNode: index,
      majeuresVercel: vercel,
    });
    expect(resultat.ok).toBe(true);
    expect(resultat.majeureVisee).toBe(24);
  });

  it("accepte un correctif plus récent que la livraison security", () => {
    const resultat = evaluerRuntimeNode({
      versionInstallee: "v24.23.0",
      enginesNode: "24.x",
      indexNode: index,
      majeuresVercel: vercel,
    });
    expect(resultat.ok).toBe(true);
  });

  it("refuse un Node antérieur à la livraison security", () => {
    const resultat = evaluerRuntimeNode({
      versionInstallee: "v24.22.0",
      enginesNode: "24.x",
      indexNode: index,
      majeuresVercel: vercel,
    });
    expect(resultat.ok).toBe(false);
    expect(resultat.erreurs.join("\n")).toMatch(/24\.22\.1/);
  });

  it("demande le passage à 26.x quand Vercel le propose", () => {
    const resultat = evaluerRuntimeNode({
      versionInstallee: "v24.22.1",
      enginesNode: "24.x",
      indexNode: index,
      majeuresVercel: [26, 24, 22],
    });
    expect(resultat.ok).toBe(false);
    expect(resultat.majeureVisee).toBe(26);
    expect(resultat.erreurs.join("\n")).toMatch(/26\.x/);
  });

  it("accepte 26 une fois la bascule faite", () => {
    const resultat = evaluerRuntimeNode({
      versionInstallee: "v26.12.1",
      enginesNode: "26.x",
      indexNode: index,
      majeuresVercel: [26, 24, 22],
    });
    expect(resultat.ok).toBe(true);
  });

  it("refuse une machine qui n'est pas sur la majeure déclarée", () => {
    const resultat = evaluerRuntimeNode({
      versionInstallee: "v26.12.1",
      enginesNode: "24.x",
      indexNode: index,
      majeuresVercel: vercel,
    });
    expect(resultat.ok).toBe(false);
    expect(resultat.erreurs.join("\n")).toMatch(/ne suit pas engines\.node/);
  });
});
