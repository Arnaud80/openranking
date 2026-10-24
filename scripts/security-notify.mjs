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

const production = rapport("audit-prod.json");
const tout = rapport("audit-all.json");
const codeNode = Number((lireTexte("node-check.exit") ?? "1").trim());
const nodeOk = codeNode === 0;
const decision = deciderAlerte({
  failles: fusionnerFailles(production, tout),
  empreintePrecedente: (lireTexte(FICHIER_EMPREINTE) ?? "").trim(),
  nodeOk,
  messageNode: lireTexte("node-check.log") ?? "",
});

if (!decision.envoyer) {
  writeFileSync(FICHIER_EMPREINTE, `${decision.empreinte}\n`);
  console.log("Alerte non envoyée : liste critique inchangée, Node.js à jour.");
  process.exit(0);
}

const texte = `${decision.sujet}\n\n${decision.texte}`;
if (process.env.SECURITY_NOTIFY_DRY_RUN === "1") {
  console.log(texte);
  writeFileSync(FICHIER_EMPREINTE, `${decision.empreinte}\n`);
  process.exit(0);
}

const webhook = process.env.GOOGLE_CHAT_WEBHOOK_URL;
if (!webhook) {
  console.error("GOOGLE_CHAT_WEBHOOK_URL absente : alerte non envoyée.");
  process.exit(1);
}

await envoyerGoogleChat(webhook, texte);
console.log("Google Chat : message envoyé.");

const cleResend = process.env.RESEND_API_KEY;
if (!cleResend) {
  console.warn(
    `RESEND_API_KEY absente : email non envoyé à ${DESTINATAIRE}.`,
  );
} else {
  await envoyerEmail(cleResend, decision.sujet, decision.texte);
  console.log(`Email envoyé à ${DESTINATAIRE}.`);
}

writeFileSync(FICHIER_EMPREINTE, `${decision.empreinte}\n`);
