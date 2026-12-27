#!/usr/bin/env node
/**
 * Copie le référentiel public des communes (geo.api.gouv.fr) dans
 * public.communes_geo, puis marque l'import prêt. À lancer une fois par
 * environnement, juste après la migration 047. Pas à l'inscription.
 *
 *   node scripts/importer-communes-geo.mjs
 *   node scripts/importer-communes-geo.mjs --prod
 *
 * Sans --prod, refuse toute URL qui n'est pas la préprod. Avec --prod, refuse
 * toute URL qui n'est pas la production. Tant que `prete` reste faux, la
 * saisie d'un code postal continue d'appeler l'API.
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { verifierCibleLocale } from "./local-target.mjs";
// Ref de production lu depuis SUPABASE_PROD_PROJECT_REF (défini dans .env.local,
// jamais commité) pour ne pas exposer l'infrastructure dans le code source public.
const PROD_REF = process.env.SUPABASE_PROD_PROJECT_REF ?? "";
const GEO_API = "https://geo.api.gouv.fr/communes?fields=nom,code,codesPostaux,centre";
const DELAI_MS = 180_000;
const ESSAIS = 2;
const LOT = 400;
const MINIMUM = 30_000;

function loadEnvLocal() {
  const path = resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) throw new Error(".env.local introuvable");
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

function admin(prod) {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (prod) {
    if (!PROD_REF) throw new Error("SUPABASE_PROD_PROJECT_REF manquant dans .env.local.");
    if (url !== `https://${PROD_REF}.supabase.co`) throw new Error("Refus : cible de production inattendue.");
  } else {
    verifierCibleLocale(url);
  }
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquant.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function message(err) {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") return "délai dépassé";
    return err.message;
  }
  return String(err);
}

async function telecharger() {
  let dernier;
  for (let essai = 0; essai < ESSAIS; essai++) {
    try {
      const response = await fetch(GEO_API, { signal: AbortSignal.timeout(DELAI_MS) });
      if (!response.ok) throw new Error(`géocodage ${response.status}`);
      return response.json();
    } catch (err) {
      dernier = err;
      console.error("[import communes]", message(err));
    }
  }
  throw dernier instanceof Error ? dernier : new Error("géocodage");
}

function codeValide(code) {
  return typeof code === "string" && /^[0-9][0-9ABab][0-9]{3}$/.test(code);
}

function enFrance(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude === 0 && longitude === 0) return false;
  return latitude >= -25 && latitude <= 52 && longitude >= -65 && longitude <= 56;
}

function lignes(json) {
  if (!Array.isArray(json)) throw new Error("Réponse geo.api.gouv.fr inattendue.");
  const parCode = new Map();
  let ignorees = 0;
  for (const row of json) {
    if (!row || typeof row !== "object") {
      ignorees += 1;
      continue;
    }
    const code = row.code;
    const nom = typeof row.nom === "string" ? row.nom.trim() : "";
    const coords = row.centre?.coordinates;
    const longitude = Array.isArray(coords) ? coords[0] : null;
    const latitude = Array.isArray(coords) ? coords[1] : null;
    const codes = Array.isArray(row.codesPostaux)
      ? [...new Set(row.codesPostaux.filter((cp) => typeof cp === "string" && /^[0-9]{5}$/.test(cp)))].sort()
      : [];
    if (!codeValide(code) || !nom || nom.length > 200 || codes.length === 0 || !enFrance(latitude, longitude)) {
      ignorees += 1;
      continue;
    }
    parCode.set(code, { code, nom, codes_postaux: codes, latitude, longitude });
  }
  return { lignes: [...parCode.values()], ignorees };
}

async function main() {
  const prod = process.argv.includes("--prod");
  const client = admin(prod);
  console.log(`Téléchargement du référentiel (${prod ? "production" : "préprod"})…`);
  const { lignes: toutes, ignorees } = lignes(await telecharger());
  if (toutes.length < MINIMUM) {
    throw new Error(`Seulement ${toutes.length} communes valides (minimum ${MINIMUM}). Import non publié.`);
  }

  const { error: pauseError } = await client.from("communes_geo_etat").update({ prete: false }).eq("id", 1);
  if (pauseError) throw pauseError;

  for (let i = 0; i < toutes.length; i += LOT) {
    const lot = toutes.slice(i, i + LOT);
    const { error } = await client.from("communes_geo").upsert(lot, { onConflict: "code" });
    if (error) throw error;
    console.log(`${Math.min(i + LOT, toutes.length)} / ${toutes.length}`);
  }

  const { error: preteError } = await client.from("communes_geo_etat").update({ prete: true }).eq("id", 1);
  if (preteError) throw preteError;
  console.log(`Import prêt : ${toutes.length} communes, ${ignorees} lignes ignorées.`);
}

main().catch((err) => {
  console.error(message(err));
  process.exit(1);
});
