#!/usr/bin/env node
/**
 * Comptes temporaires de QA sur la préprod uniquement.
 * Voir AGENTS.md « Local testing — auth and email ».
 *
 *   node scripts/preprod-temp-account.mjs create --pseudo Alice --sexe F
 *   node scripts/preprod-temp-account.mjs list
 *   node scripts/preprod-temp-account.mjs wipe
 */
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { verifierCibleLocale } from "./local-target.mjs";
const EMAIL_DOMAINE = "openranking.invalid";
const STORE = resolve(process.cwd(), ".tmp-accounts.json");

function loadEnvLocal() {
  const path = resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) throw new Error(".env.local introuvable");
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

function admin() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  verifierCibleLocale(url);
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquant.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function loadStore() {
  if (!existsSync(STORE)) return [];
  return JSON.parse(readFileSync(STORE, "utf8"));
}

function saveStore(rows) {
  writeFileSync(STORE, JSON.stringify(rows, null, 2) + "\n", { mode: 0o600 });
}

function motDePasse() {
  return `Tmp.${randomBytes(12).toString("base64url")}!1a`;
}

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) return fallback;
  return process.argv[i + 1];
}

async function cmdCreate() {
  const pseudo = arg("pseudo");
  const sexe = arg("sexe");
  const classement = arg("classement") || "";
  if (!pseudo || !/^[A-Za-z0-9_-]{2,30}$/.test(pseudo)) {
    throw new Error("--pseudo obligatoire (2–30, alphanumérique/_/-).");
  }
  if (sexe !== "F" && sexe !== "M") {
    throw new Error("--sexe F ou M obligatoire.");
  }
  const slug = `${pseudo.toLowerCase()}-${randomBytes(3).toString("hex")}`;
  const emailForce = arg("email");
  const email = emailForce ?? `tmp.${slug}@${EMAIL_DOMAINE}`;
  if (!email.endsWith(`@${EMAIL_DOMAINE}`) || !email.startsWith("tmp.")) {
    throw new Error(`--email doit être tmp.*@${EMAIL_DOMAINE}`);
  }
  const password = motDePasse();
  const supabase = admin();
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      prenom: pseudo.replace(/[^A-Za-zÀ-ÿ]/g, "") || "Joueur",
      nom: "Temporaire",
      sexe,
      preference_mixite: "peu_importe",
      classement_federal: classement,
    },
  });
  if (error || !data.user) throw error ?? new Error("createUser a échoué");
  const row = {
    id: data.user.id,
    email,
    password,
    pseudo,
    sexe,
    created_at: new Date().toISOString(),
  };
  saveStore([...loadStore(), row]);
  console.log(JSON.stringify({ id: row.id, email: row.email, pseudo: row.pseudo, sexe: row.sexe }));
}

async function cmdList() {
  const rows = loadStore();
  console.log(JSON.stringify(rows.map(({ password: _p, ...rest }) => rest), null, 2));
}

async function cmdWipe() {
  const supabase = admin();
  const rows = loadStore();
  const restants = [];
  for (const row of rows) {
    if (!row.email?.endsWith(`@${EMAIL_DOMAINE}`)) {
      console.error(`skip ${row.id}: email hors convention`);
      restants.push(row);
      continue;
    }
    try {
      await supabase.from("challenges").update({ statut: "cancelled" }).eq("challenger_id", row.id).eq("statut", "pending");
      await supabase.from("challenges").update({ statut: "refused" }).eq("opponent_id", row.id).eq("statut", "pending");
      await supabase.from("invitations").update({ statut: "annulee" }).eq("created_by_id", row.id).eq("statut", "en_attente");
      await supabase.from("match_proposals").update({ statut: "annulee" }).eq("auteur_id", row.id).eq("statut", "en_attente");
      const { data: matchs } = await supabase
        .from("matches")
        .select("id, statut")
        .or(`joueur1_id.eq.${row.id},joueur2_id.eq.${row.id}`);
      const TERMINAUX = new Set(["valide", "valide_auto", "annule"]);
      for (const m of matchs ?? []) {
        if (!TERMINAUX.has(m.statut)) {
          await supabase.from("matches").update({ statut: "annule" }).eq("id", m.id);
        }
      }
      const suffix = row.id.slice(0, 8);
      const { error: upd } = await supabase
        .from("users")
        .update({
          pseudo: `deleted_${suffix}`,
          nom: null,
          prenom: null,
          email: null,
          telephone: null,
          whatsapp: null,
          facebook: null,
          contact_prefere: null,
          club: null,
          club_id: null,
          ancre_geo: null,
          code_postal: null,
          commune: null,
          latitude: null,
          longitude: null,
          numero_licence: null,
          avatar_url: null,
          avatar_source: null,
          is_deleted: true,
          deleted_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      if (upd) throw upd;
      const { error: pushError } = await supabase.from("push_subscriptions").delete().eq("user_id", row.id);
      if (pushError) throw pushError;
      for (const table of ["player_reminder_deliveries", "player_reminder_state"]) {
        const { error } = await supabase.from(table).delete().eq("user_id", row.id);
        if (error) throw error;
      }
      const { error: ban } = await supabase.auth.admin.updateUserById(row.id, {
        ban_duration: "876000h",
        email: `deleted+${row.id}@${EMAIL_DOMAINE}`,
        user_metadata: {},
      });
      if (ban) throw ban;
      console.log(`wiped ${row.email}`);
    } catch (err) {
      console.error(`échec ${row.email}:`, err.message ?? err);
      restants.push(row);
    }
  }
  saveStore(restants);
}

const cmd = process.argv[2];
const run = { create: cmdCreate, list: cmdList, wipe: cmdWipe }[cmd];
if (!run) {
  console.error("Usage: node scripts/preprod-temp-account.mjs create --pseudo Alice --sexe F [--classement 30/1]\n       node scripts/preprod-temp-account.mjs list\n       node scripts/preprod-temp-account.mjs wipe");
  process.exit(1);
}
run().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
