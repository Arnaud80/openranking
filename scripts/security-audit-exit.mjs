import { readFileSync } from "node:fs";

import { auditDoitEchouer, lireRapport } from "./security-alert.mjs";

const production = lireRapport(JSON.parse(readFileSync("audit-prod.json", "utf8")));
const tout = lireRapport(JSON.parse(readFileSync("audit-all.json", "utf8")));

if (auditDoitEchouer(production, tout)) {
  console.error("Audit npm : sévérité haute en production, ou critique.");
  process.exit(1);
}
console.log("Audit npm : aucune sévérité haute en production, aucune critique.");
