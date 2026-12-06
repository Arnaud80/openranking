/** Types et validation partagés, sans dépendance serveur. */
export const SURFACES_CLUB = ["Terre battue traditionnelle", "Terre artificielle", "Béton poreux", "Résine synthétique", "Gazon synthétique", "Gazon naturel", "Moquette", "Autre surface", "Surface inconnue"] as const;
export type TerrainClub = { surface: string; couverts: number; exterieurs: number };
export type MembreClub = { prenom: string; nom: string; fonction: string; userId: string | null };
export type AdresseClub = { id: string; label: string; rue: string; codePostal: string; commune: string; codeCommune: string; latitude: number; longitude: number };
export type InformationsClub = { site: string; reservation: string; email: string; telephone: string; facebook: string; instagram: string; whatsapp: string; whatsappDisponible?:boolean; terrains: TerrainClub[]; bureau: MembreClub[] };
export const INFORMATIONS_CLUB_VIDES: InformationsClub = { site: "", reservation: "", email: "", telephone: "", facebook: "", instagram: "", whatsapp: "", terrains: [], bureau: [] };
export const UUID_CLUB = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type SaisieFicheClub = { nom: string; adresseId: string; adresseRecherche: string; adresseCommune?:string; informations: InformationsClub; consentement: boolean };

export function validerInformationsClub(input: unknown): InformationsClub {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Informations invalides.");
  const r = input as Record<string, unknown>;
  const texte = (key: string, max: number) => {
    if (typeof r[key] !== "string") throw new Error("Informations invalides.");
    const v = (r[key] as string).trim();
    if (v.length > max || /[\u0000-\u001f]/.test(v)) throw new Error(`Le champ ${key} est trop long ou invalide.`);
    return v;
  };
  const url = (key: string, hosts?: string[]) => {
    const v = texte(key, 500);
    if (!v) return "";
    let u: URL;
    try { u = new URL(v); } catch { throw new Error(`Lien ${key} invalide : utilisez une adresse https:// complète.`); }
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || (hosts && !hosts.includes(u.hostname))) throw new Error(`Lien ${key} invalide.`);
    return u.href;
  };
  const email = texte("email", 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Adresse email invalide.");
  const telephone = texte("telephone", 30);
  if(r.whatsappDisponible!==undefined && typeof r.whatsappDisponible!=="boolean")throw new Error("Choix WhatsApp invalide.");
  const whatsapp = r.whatsappDisponible===undefined?texte("whatsapp",30):r.whatsappDisponible?telephone:"";
  if(r.whatsappDisponible===true && !telephone)throw new Error("Renseignez le téléphone du club pour activer WhatsApp.");
  for (const n of [telephone, whatsapp]) if (n && !/^\+?[\d ().-]{6,30}$/.test(n)) throw new Error("Numéro de téléphone invalide.");
  if (!Array.isArray(r.terrains) || r.terrains.length > SURFACES_CLUB.length) throw new Error("Liste des terrains invalide.");
  const surfaces = new Set<string>();
  const terrains = r.terrains.map((t: TerrainClub) => {
    if (!t || !(SURFACES_CLUB as readonly string[]).includes(t.surface) || surfaces.has(t.surface)) throw new Error("Surface invalide ou répétée.");
    surfaces.add(t.surface);
    if (![t.couverts, t.exterieurs].every(n => Number.isInteger(n) && n >= 0 && n <= 100) || t.couverts + t.exterieurs < 1) throw new Error("Indiquez entre 1 et 100 terrains par catégorie.");
    return { surface: t.surface, couverts: t.couverts, exterieurs: t.exterieurs };
  });
  if (!Array.isArray(r.bureau) || r.bureau.length > 30) throw new Error("Le bureau est limité à 30 personnes.");
  const bureau = r.bureau.map((m: MembreClub) => {
    if (!m || ![m.prenom, m.nom, m.fonction].every(v => typeof v === "string" && v.trim().length > 0 && v.trim().length <= 80 && !/[\u0000-\u001f]/.test(v))) throw new Error("Indiquez le prénom, le nom et la fonction de chaque membre du bureau.");
    if (m.userId !== null && (typeof m.userId !== "string" || !UUID_CLUB.test(m.userId))) throw new Error("Joueur associé invalide.");
    return { prenom: m.prenom.trim(), nom: m.nom.trim(), fonction: m.fonction.trim(), userId: m.userId };
  });
  return { site: url("site"), reservation: url("reservation"), facebook: url("facebook", ["facebook.com", "www.facebook.com", "m.facebook.com"]), instagram: url("instagram", ["instagram.com", "www.instagram.com"]), email, telephone, whatsapp, whatsappDisponible:r.whatsappDisponible===undefined?!!whatsapp:r.whatsappDisponible===true, terrains, bureau };
}
