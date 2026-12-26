import { coordonneesEnFrance } from "@/lib/geo";
import type { AdresseClub } from "@/lib/club-fiche";

/** Géoplateforme IGN/BAN : origine fixe, aucun URL client accepté. */
export async function chercherAdressesClub(texte: string, commune?:string): Promise<AdresseClub[]> {
  const q = texte.trim();
  if (q.length < (commune ? 2 : 5) || q.length > 200) return [];
  const url = new URL("https://data.geopf.fr/geocodage/search");
  url.searchParams.set("q", q);
  url.searchParams.set("index", "address");
  url.searchParams.set("limit", "8");
  if(commune) {
    if(!/^[0-9][0-9ABab][0-9]{3}$/.test(commune))return [];
    url.searchParams.set("citycode",commune);url.searchParams.set("type","street");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } });
  if (!response.ok) throw new Error("Le service d’adresses est indisponible. Réessayez.");
  const data = await response.json();
  return (data.features ?? []).flatMap((f: { properties?: Record<string, unknown>; geometry?: { coordinates?: unknown[] } }) => {
    const p = f.properties;
    const c = f.geometry?.coordinates;
    if (!p || !c || !["housenumber", "street"].includes(String(p.type))) return [];
    const normaliser=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
    const nomRue=normaliser(String(p.name ?? p.street ?? ""));
    if(commune && !nomRue.startsWith(normaliser(q)) && !nomRue.replace(/^(rue|avenue|boulevard|chemin|impasse|allee|place|route|quai|cours|passage)\s+/,"").startsWith(normaliser(q)))return [];
    const code=String(p.citycode);
    const memeVille=!commune||code===commune||(commune==="75056"&&/^751\d{2}$/.test(code))||(commune==="69123"&&/^6938\d$/.test(code))||(commune==="13055"&&/^132\d{2}$/.test(code));
    if(!memeVille||(commune&&p.type!=="street"))return [];
    const longitude = c[0], latitude = c[1];
    if (typeof latitude !== "number" || typeof longitude !== "number" || !coordonneesEnFrance(latitude, longitude) || typeof p.id !== "string" || typeof p.label !== "string" || !/^\d{5}$/.test(String(p.postcode)) || !/^[0-9][0-9ABab][0-9]{3}$/.test(String(p.citycode))) return [];
    return [{ id: p.id, label: p.label, rue: String(p.name ?? p.street ?? ""), codePostal: String(p.postcode), commune: String(p.city), codeCommune: String(p.citycode), latitude, longitude }];
  });
}

export type VilleClub = { code:string; nom:string; codesPostaux:string[] };
export async function chercherVillesClub(texte:string):Promise<VilleClub[]> {
  const q=texte.trim();if(q.length<2||q.length>100)return [];
  const url=new URL("https://geo.api.gouv.fr/communes");
  url.searchParams.set("nom",q);url.searchParams.set("boost","population");url.searchParams.set("limit","8");url.searchParams.set("fields","nom,code,codesPostaux");
  const r=await fetch(url,{signal:AbortSignal.timeout(8000),next:{revalidate:86400}});
  if(!r.ok)throw new Error("La recherche de villes est indisponible.");
  const rows=await r.json();
  // Issue #286 : tirets et espaces équivalents des deux côtés, comme dans les
  // RPC (rechercher_communes_lieu, suggesters) — l'API renvoie déjà la ville
  // dans les deux orthographes, c'est ce filtre qui la rejetait.
  const normaliser=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/-/g," ");
  return rows.filter((v:VilleClub)=>typeof v.nom==="string"&&normaliser(v.nom).startsWith(normaliser(q))&&/^[0-9][0-9ABab][0-9]{3}$/.test(v.code)&&Array.isArray(v.codesPostaux));
}
