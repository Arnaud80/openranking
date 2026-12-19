/** Politique de runtime Node.js partagée par la CI et le contrôle quotidien. */

export function versionNode(texte) {
  const trouve = String(texte).trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!trouve) {
    throw new Error(`Version Node.js illisible : ${texte}`);
  }
  return [Number(trouve[1]), Number(trouve[2]), Number(trouve[3])];
}

export function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/** Vercel ne déploie qu'une majeure (`24.x`). Un intervalle du type `>=22` partirait sur une autre. */
export function majeureEngines(enginesNode) {
  const trouve = String(enginesNode ?? "").trim().match(/^(\d+)\.x$/);
  if (!trouve) {
    throw new Error(
      `engines.node doit être une majeure, par exemple "24.x" (reçu : ${enginesNode}).`,
    );
  }
  return Number(trouve[1]);
}

/**
 * Majeures annoncées sous les libellés historiquement utilisés dans la doc Vercel.
 * Échoue si aucun libellé connu n'est présent : un contrôle qui n'a pas lu la liste ne passe pas.
 */
export function majeuresNodeVercel(markdown) {
  const marqueurs = [
    "Current available versions are:",
    "Vercel supports these Node.js major versions:",
  ];
  const marqueurTrouve = marqueurs
    .map((marqueur) => ({ marqueur, index: markdown.indexOf(marqueur) }))
    .filter(({ index }) => index !== -1)
    .sort((a, b) => a.index - b.index)[0];
  if (!marqueurTrouve) {
    throw new Error(
      "Liste des versions Node.js Vercel introuvable (documentation changée ?).",
    );
  }
  const { marqueur, index } = marqueurTrouve;
  const majeures = [];
  for (const ligne of markdown.slice(index + marqueur.length).split("\n")) {
    const trouve = ligne.match(/^\s*[-*]\s+\*{0,2}(\d+)\.x\b/);
    if (trouve) {
      majeures.push(Number(trouve[1]));
      continue;
    }
    if (majeures.length > 0 && (ligne.trim() === "" || /^#{1,6}\s/.test(ligne))) break;
  }
  if (majeures.length === 0) {
    throw new Error("Aucune majeure Node.js lue dans la documentation Vercel.");
  }
  return majeures;
}

export function derniereLivraisonSecurity(index, majeure) {
  let meilleure = null;
  for (const entree of index) {
    if (!entree || entree.security !== true) continue;
    let version;
    try {
      version = versionNode(entree.version);
    } catch {
      continue;
    }
    if (version[0] !== majeure) continue;
    if (!meilleure || compareVersions(version, meilleure) > 0) meilleure = version;
  }
  return meilleure;
}

/** 24 tant que Vercel ne liste pas 26, puis 26. */
export function majeureVisee(majeuresVercel) {
  if (majeuresVercel.includes(26)) return 26;
  if (majeuresVercel.includes(24)) return 24;
  return null;
}

function formaterVersion(version) {
  return version.join(".");
}

export function evaluerRuntimeNode({
  versionInstallee,
  enginesNode,
  indexNode,
  majeuresVercel,
}) {
  const erreurs = [];
  const installee = versionNode(versionInstallee);
  const majeureDeclaree = majeureEngines(enginesNode);
  const visee = majeureVisee(majeuresVercel);

  if (visee === null) {
    erreurs.push(
      `Vercel ne propose ni Node.js 24 ni 26 (majeures lues : ${majeuresVercel.join(", ")}).`,
    );
  } else if (majeureDeclaree !== visee) {
    erreurs.push(
      visee === 26
        ? `Vercel propose Node.js 26. Passer engines.node de ${enginesNode} à 26.x. La CI suit package.json.`
        : `engines.node est ${enginesNode}. La majeure visée est ${visee}.x.`,
    );
  }

  if (installee[0] !== majeureDeclaree) {
    erreurs.push(
      `Node.js ${versionInstallee} ne suit pas engines.node ${enginesNode}.`,
    );
  }

  const plancher = derniereLivraisonSecurity(indexNode, installee[0]);
  if (!plancher) {
    erreurs.push(
      `Aucune livraison security pour Node.js ${installee[0]} dans l'index nodejs.org.`,
    );
  } else if (compareVersions(installee, plancher) < 0) {
    erreurs.push(
      `Node.js ${versionInstallee} est antérieur à la livraison security ${formaterVersion(plancher)}.`,
    );
  }

  return { ok: erreurs.length === 0, erreurs, majeureVisee: visee };
}
