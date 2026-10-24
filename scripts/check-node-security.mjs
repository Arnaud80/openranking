import { readFileSync } from "node:fs";

import {
  evaluerRuntimeNode,
  majeuresNodeVercel,
} from "./node-security-policy.mjs";

const URL_INDEX = "https://nodejs.org/dist/index.json";
const URL_VERCEL =
  "https://vercel.com/docs/functions/runtimes/node-js/node-js-versions.md";

async function lire(url) {
  const reponse = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    headers: { "user-agent": "openranking-node-security-check" },
  });
  if (!reponse.ok) {
    throw new Error(`${url} a répondu ${reponse.status}.`);
  }
  return reponse;
}

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

let indexNode;
let pageVercel;
try {
  [indexNode, pageVercel] = await Promise.all([
    lire(URL_INDEX).then((reponse) => reponse.json()),
    lire(URL_VERCEL).then((reponse) => reponse.text()),
  ]);
} catch (erreur) {
  console.error(erreur instanceof Error ? erreur.message : String(erreur));
  process.exit(1);
}

let majeuresVercel;
try {
  majeuresVercel = majeuresNodeVercel(pageVercel);
} catch (erreur) {
  console.error(erreur instanceof Error ? erreur.message : String(erreur));
  process.exit(1);
}

let resultat;
try {
  resultat = evaluerRuntimeNode({
    versionInstallee: process.version,
    enginesNode: pkg.engines?.node,
    indexNode,
    majeuresVercel,
  });
} catch (erreur) {
  console.error(erreur instanceof Error ? erreur.message : String(erreur));
  process.exit(1);
}

console.log(
  `Node.js ${process.version}, engines.node ${pkg.engines?.node}, Vercel : ${majeuresVercel.join(", ")}, majeure visée : ${resultat.majeureVisee ?? "aucune"}.`,
);
if (!resultat.ok) {
  for (const erreur of resultat.erreurs) console.error(erreur);
  process.exit(1);
}
