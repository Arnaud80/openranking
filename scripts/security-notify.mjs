import { readFileSync, writeFileSync } from "node:fs";

import { deciderAlerte, fusionnerFailles, lireRapport } from "./security-alert.mjs";

const DESTINATAIRE = "contact@openranking.fr";
const EXPEDITEUR = "Openranking <no-reply@openranking.fr>";
const FICHIER_EMPREINTE = "security-fingerprint.txt";
const LIMITE_CHAT = 4000;

function lireTexte(chemin) {
  try {
    return readFileSync(chemin, "utf8");
  } catch (erreur) {
    if (erreur && erreur.code === "ENOENT") return null;
    throw erreur;
  }
}

function rapport(chemin) {
  const texte = lireTexte(chemin);
  if (texte === null) {
    throw new Error(`Rapport manquant : ${chemin}`);
  }
  return lireRapport(JSON.parse(texte));
}

async function envoyerGoogleChat(url, texte) {
  const reponse = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ text: texte.slice(0, LIMITE_CHAT) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!reponse.ok) {
    const corps = (await reponse.text()).slice(0, 180);
    throw new Error(`Google Chat a répondu ${reponse.status} (${corps}).`);
  }
}

async function envoyerEmail(cle, sujet, texte) {
  const reponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cle}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: EXPEDITEUR,
      to: [DESTINATAIRE],
      subject: sujet,
      text: texte,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!reponse.ok) {
    const corps = (await reponse.text()).slice(0, 180);
    throw new Error(`Resend a répondu ${reponse.status} (${corps}).`);
  }
}

const updatesMode = process.env.UPDATES_NOTIFY === "1";
const decision = updatesMode ? (() => {
  const report = JSON.parse(lireTexte("updates-report.json") ?? "null");
  if (!report || !Array.isArray(report.findings) || !Array.isArray(report.errors)) throw new Error("Rapport mises à jour absent ou invalide");
  const lignes = [...report.findings, ...report.errors.map(e => `Contrôle impossible : ${e}`)];
  return { envoyer: lignes.length > 0, empreinte: "", sujet: "Openranking — composants à mettre à jour / vérifier", texte: lignes.join("\n") };
})() : deciderAlerte({
  failles: fusionnerFailles(rapport("audit-prod.json"), rapport("audit-all.json")),
  empreintePrecedente: (lireTexte(FICHIER_EMPREINTE) ?? "").trim(),
  nodeOk: Number((lireTexte("node-check.exit") ?? "1").trim()) === 0,
  messageNode: lireTexte("node-check.log") ?? "",
});

if (!decision.envoyer) {
  if (!updatesMode) writeFileSync(FICHIER_EMPREINTE, `${decision.empreinte}\n`);
  console.log("Aucune nouvelle alerte.");
  process.exit(0);
}

const texte = `${decision.sujet}\n\n${decision.texte}`;
if (process.env.SECURITY_NOTIFY_DRY_RUN === "1") {
  console.log(texte);
  if (!updatesMode) writeFileSync(FICHIER_EMPREINTE, `${decision.empreinte}\n`);
  process.exit(0);
}

const results = await Promise.allSettled([
  (async () => {
    if (!process.env.GOOGLE_CHAT_WEBHOOK_URL) throw new Error("GOOGLE_CHAT_WEBHOOK_URL absente");
    await envoyerGoogleChat(process.env.GOOGLE_CHAT_WEBHOOK_URL, texte);
    console.log("Google Chat : message envoyé.");
  })(),
  (async () => {
    if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY absente");
    await envoyerEmail(process.env.RESEND_API_KEY, decision.sujet, decision.texte);
    console.log(`Email envoyé à ${DESTINATAIRE}.`);
  })(),
]);
for (const result of results) if (result.status === "rejected") console.error(result.reason.message);
if (results.some(result => result.status === "rejected")) process.exit(1);

if (!updatesMode) writeFileSync(FICHIER_EMPREINTE, `${decision.empreinte}\n`);
