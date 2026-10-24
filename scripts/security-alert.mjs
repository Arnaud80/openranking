/** Décision d'alerte du contrôle quotidien : critiques npm, et échec du contrôle Node.js. */

const SEVERITES_HAUTES = new Set(["high", "critical"]);

export function lireRapport(json) {
  if (!json || json.auditReportVersion !== 2 || !json.vulnerabilities) {
    throw new Error("Rapport npm audit inutilisable.");
  }
  return json;
}

function cleFaille(faille) {
  return `${faille.paquet}\t${faille.titre}\t${faille.url}`;
}

export function faillesCritiques(audit, portee) {
  const failles = [];
  for (const [paquet, vuln] of Object.entries(audit.vulnerabilities)) {
    for (const via of vuln.via ?? []) {
      if (!via || typeof via !== "object" || via.severity !== "critical") continue;
      failles.push({
        paquet,
        titre: via.title || paquet,
        url: via.url || "",
        portee,
      });
    }
  }
  return failles;
}

/** Une faille présente dans l'audit production reste marquée production. */
export function fusionnerFailles(production, tout) {
  const parCle = new Map();
  for (const faille of faillesCritiques(production, "production")) {
    parCle.set(cleFaille(faille), faille);
  }
  for (const faille of faillesCritiques(tout, "outil")) {
    const cle = cleFaille(faille);
    if (!parCle.has(cle)) parCle.set(cle, faille);
  }
  return [...parCle.values()].sort((a, b) => {
    if (a.portee !== b.portee) return a.portee === "production" ? -1 : 1;
    return cleFaille(a).localeCompare(cleFaille(b));
  });
}

export function empreinte(failles) {
  return failles.map((faille) => `${faille.portee}\t${cleFaille(faille)}`).join("\n");
}

export function auditDoitEchouer(production, tout) {
  const prodHaute = Object.values(production.vulnerabilities).some((vuln) =>
    SEVERITES_HAUTES.has(vuln.severity),
  );
  const critique = Object.values(tout.vulnerabilities).some(
    (vuln) => vuln.severity === "critical",
  );
  return prodHaute || critique;
}

/**
 * Envoie quand le contrôle Node échoue, ou quand la liste des critiques
 * change (y compris lorsqu'elle revient à zéro). Une liste inchangée ne
 * répète pas le message.
 */
export function deciderAlerte({ failles, empreintePrecedente, nodeOk, messageNode }) {
  const actuelle = empreinte(failles);
  const precedente = empreintePrecedente ?? "";
  const listeChange = actuelle !== precedente;
  const critiquesNouvelles = listeChange && (failles.length > 0 || precedente !== "");
  const envoyer = !nodeOk || critiquesNouvelles;
  return {
    envoyer,
    empreinte: actuelle,
    sujet: sujetAlerte({ failles, nodeOk, listeChange }),
    texte: texteAlerte({ failles, nodeOk, messageNode, listeChange }),
  };
}

function sujetAlerte({ failles, nodeOk, listeChange }) {
  if (!nodeOk && listeChange && failles.length > 0) {
    return "Openranking — Node.js et failles critiques";
  }
  if (!nodeOk) return "Openranking — Node.js en retard sur le correctif";
  if (failles.length === 0) return "Openranking — plus de faille critique";
  const nombre = failles.length;
  return `Openranking — ${nombre} faille${nombre > 1 ? "s" : ""} critique${nombre > 1 ? "s" : ""}`;
}

export function texteAlerte({ failles, nodeOk, messageNode, listeChange }) {
  const lignes = [];
  if (!nodeOk) {
    lignes.push("Node.js");
    lignes.push(messageNode?.trim() || "Le contrôle Node.js a échoué.");
    lignes.push("");
  }
  if (listeChange) {
    if (failles.length === 0) {
      lignes.push("Plus aucune faille critique dans les dépendances.");
    } else {
      lignes.push(
        `${failles.length} faille${failles.length > 1 ? "s" : ""} critique${failles.length > 1 ? "s" : ""}`,
      );
      for (const faille of failles) {
        const portee = faille.portee === "production" ? "production" : "outil";
        lignes.push(`- [${portee}] ${faille.paquet} — ${faille.titre}`);
        if (faille.url) lignes.push(`  ${faille.url}`);
      }
    }
  }
  return lignes.join("\n").trim();
}
