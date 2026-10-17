#!/usr/bin/env node
/**
 * Invente un prénom, un nom et une ancre (club ou domicile) sur les profils
 * préprod qui n'en ont pas. Refuse toute URL qui n'est pas la préprod.
 * N'écrase jamais un prénom, un nom ou une ancre déjà présents.
 *
 *   node scripts/preprod-identite-lieu.mjs
 *   node scripts/preprod-identite-lieu.mjs --apply
 *
 * Sans --apply, affiche le plan et n'écrit rien. N'envoie aucun email.
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const PREPROD_REF = "dldrcvloqomuyovbwcem";
const GEO_API = "https://geo.api.gouv.fr/communes";

const PRENOMS = [
  "Camille", "Léa", "Lucas", "Hugo", "Chloé", "Emma", "Louis", "Jade",
  "Adam", "Inès", "Nina", "Tom", "Sarah", "Paul", "Manon", "Arthur",
];
const NOMS = [
  "Martin", "Bernard", "Dubois", "Thomas", "Robert", "Petit", "Durand", "Leroy",
  "Moreau", "Laurent", "Simon", "Michel", "Garcia", "David", "Bertrand", "Roux",
];
const CODES_POSTAUX = [
  "75004", "69002", "13008", "31000", "33000", "44000", "59000", "67000",
  "35000", "34000", "06000", "38000", "21000", "37000", "63000", "29200",
];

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

function admin() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url.includes(PREPROD_REF)) {
    throw new Error(`Refus : NEXT_PUBLIC_SUPABASE_URL n'est pas la préprod (${PREPROD_REF}).`);
  }
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquant.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function hash(id) {
  let h = 2166136261;
  for (const c of id) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function vide(valeur) {
  return !valeur || !String(valeur).trim();
}

function estUnClub(id) {
  const dernier = Number.parseInt(id.replace(/-/g, "").at(-1), 16);
  return dernier % 2 === 0;
}

function cleNomClub(nom) {
  return nom.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function enFrance(latitude, longitude) {
  if (latitude === 0 && longitude === 0) return false;
  return latitude >= -25 && latitude <= 52 && longitude >= -65 && longitude <= 56;
}

const cacheCommunes = new Map();

async function communesDuCode(cp) {
  if (cacheCommunes.has(cp)) return cacheCommunes.get(cp);
  const response = await fetch(`${GEO_API}?codePostal=${cp}&fields=nom,code,centre`);
  if (!response.ok) throw new Error(`geo.api ${cp} : ${response.status}`);
  const json = await response.json();
  const communes = [];
  for (const row of json) {
    const coordinates = row?.centre?.coordinates;
    if (!row?.nom || !row?.code || !Array.isArray(coordinates) || coordinates.length < 2) continue;
    const longitude = coordinates[0];
    const latitude = coordinates[1];
    if (!enFrance(latitude, longitude)) continue;
    communes.push({ code: row.code, nom: row.nom.trim(), latitude, longitude });
  }
  if (communes.length === 0) throw new Error(`Aucune commune exploitable pour ${cp}`);
  cacheCommunes.set(cp, communes);
  return communes;
}

async function joueursIncomplets(supabase) {
  const rows = [];
  const page = 500;
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from("users")
      .select("id, prenom, nom, ancre_geo")
      .eq("is_deleted", false)
      .order("id")
      .range(from, from + page - 1);
    if (error) throw error;
    rows.push(...(data ?? []).filter((j) => vide(j.prenom) || vide(j.nom) || !j.ancre_geo));
    if (!data || data.length < page) break;
  }
  return rows;
}

async function assurerClub(supabase, club) {
  const nomNormalise = cleNomClub(club.nom);
  const { error: insertError } = await supabase.from("clubs").insert({
    nom: club.nom,
    nom_normalise: nomNormalise,
    code_postal: club.codePostal,
    commune: club.commune,
    code_commune: club.codeCommune,
    latitude: club.latitude,
    longitude: club.longitude,
  });
  if (insertError && insertError.code !== "23505") throw insertError;
  const { data, error } = await supabase
    .from("clubs")
    .select("id, nom, code_postal, commune, latitude, longitude")
    .eq("nom_normalise", nomNormalise)
    .eq("code_postal", club.codePostal)
    .eq("commune", club.commune)
    .maybeSingle();
  if (error || !data) throw error ?? new Error(`club introuvable après insert : ${club.nom}`);
  return data;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const supabase = admin();
  const joueurs = await joueursIncomplets(supabase);
  let noms = 0;
  let clubs = 0;
  let domiciles = 0;
  for (const joueur of joueurs) {
    const h = hash(joueur.id);
    const prenom = vide(joueur.prenom) ? PRENOMS[h % PRENOMS.length] : joueur.prenom;
    const nom = vide(joueur.nom) ? NOMS[(h >>> 4) % NOMS.length] : joueur.nom;
    const manqueLieu = !joueur.ancre_geo;
    const cp = CODES_POSTAUX[h % CODES_POSTAUX.length];
    const communes = manqueLieu ? await communesDuCode(cp) : null;
    const commune = communes ? communes[(h >>> 8) % communes.length] : null;
    const estClub = estUnClub(joueur.id);
    if (!apply) {
      const lieu = !manqueLieu ? joueur.ancre_geo : estClub ? `club Tennis Club de ${commune.nom}` : `domicile ${commune.nom}`;
      console.log(`${joueur.id}\t${prenom} ${nom}\t${lieu}`);
      if (vide(joueur.prenom) || vide(joueur.nom)) noms += 1;
      if (manqueLieu && estClub) clubs += 1;
      else if (manqueLieu) domiciles += 1;
      continue;
    }
    const patch = {};
    if (vide(joueur.prenom)) patch.prenom = prenom;
    if (vide(joueur.nom)) patch.nom = nom;
    if (vide(joueur.prenom) || vide(joueur.nom)) noms += 1;
    if (manqueLieu && estClub) {
      const fiche = await assurerClub(supabase, {
        nom: `Tennis Club de ${commune.nom}`.slice(0, 80),
        codePostal: cp,
        commune: commune.nom,
        codeCommune: commune.code,
        latitude: commune.latitude,
        longitude: commune.longitude,
      });
      Object.assign(patch, {
        ancre_geo: "club",
        club: fiche.nom,
        club_id: fiche.id,
        code_postal: fiche.code_postal,
        commune: fiche.commune,
        latitude: fiche.latitude,
        longitude: fiche.longitude,
      });
      clubs += 1;
    } else if (manqueLieu) {
      Object.assign(patch, {
        ancre_geo: "domicile",
        club: null,
        club_id: null,
        code_postal: cp,
        commune: commune.nom,
        latitude: commune.latitude,
        longitude: commune.longitude,
      });
      domiciles += 1;
    }
    if (Object.keys(patch).length === 0) continue;
    const { error } = await supabase.from("users").update(patch).eq("id", joueur.id).eq("is_deleted", false);
    if (error) throw error;
    console.log(`${joueur.id}\t${prenom} ${nom}\t${patch.ancre_geo ?? joueur.ancre_geo}`);
  }
  console.log(
    `${apply ? "écrit" : "prévu"} : ${joueurs.length} profils, ${noms} identités, ${clubs} clubs, ${domiciles} domiciles.`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
