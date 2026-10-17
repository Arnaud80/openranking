/** Helpers d'affichage partagés par les vues (handoff UI). */

import { ELO_INITIAL_PAR_DEFAUT } from "@/lib/elo";
import type { BaremeClassementFederal } from "@/lib/federal-ranking";

type UserLike = {
  prenom?: string | null;
  nom?: string | null;
  is_deleted?: boolean | null;
} | null | undefined;

/** Nom affiché : « Prénom Nom », ou « Joueur » tant que les deux manquent.
 * « Joueur supprimé » pour un compte anonymisé — le pseudo technique restant
 * en base ne doit jamais être montré (cf. src/lib/account.ts). */
export function nomAffiche(u: UserLike): string {
  if (!u) return "Joueur";
  if (u.is_deleted) return "Joueur supprimé";
  const prenom = u.prenom?.trim();
  const nom = u.nom?.trim();
  if (prenom && nom) return `${prenom} ${nom}`;
  return "Joueur";
}

const NOM_PERSONNE = /^[\p{L}]+(?:[ '\u2019-][\p{L}]+)*$/u;

/** Prénom ou nom saisi par le joueur : obligatoire, 2 à 60 caractères,
 * lettres (accents compris), espaces, traits d'union et apostrophes. */
export function normaliserNomPersonne(
  valeur: string,
  champ: "prénom" | "nom"
): { ok: true; valeur: string } | { ok: false; erreur: string } {
  const net = valeur.trim().replace(/\s+/g, " ");
  if (!net) return { ok: false, erreur: `Le ${champ} est obligatoire.` };
  if (net.length < 2 || net.length > 60) {
    return { ok: false, erreur: `Le ${champ} doit contenir entre 2 et 60 caractères.` };
  }
  if (!NOM_PERSONNE.test(net)) {
    return {
      ok: false,
      erreur: `Le ${champ} ne peut contenir que des lettres, des espaces, des traits d'union et des apostrophes.`,
    };
  }
  return { ok: true, valeur: net };
}

/** Initiales pour les avatars : "Arnaud Duhamel" → "AD", "arnaud_3f2a" → "AR". */
export function initiales(nom: string | null | undefined): string {
  if (!nom) return "?";
  const mots = nom.trim().split(/[\s_-]+/).filter(Boolean);
  if (mots.length >= 2) return (mots[0][0] + mots[1][0]).toUpperCase();
  return mots[0].slice(0, 2).toUpperCase();
}

/** Grand nombre formaté fr-FR avec espace insécable : 1654 → « 1 654 ». */
export function formatElo(elo: number): string {
  return Math.round(elo).toLocaleString("fr-FR");
}

/** Delta signé avec le signe moins typographique du design : +12 / −5 / 0. */
export function formatDelta(delta: number): string {
  const d = Math.round(delta);
  if (d > 0) return `+${d}`;
  if (d < 0) return `−${Math.abs(d)}`;
  return "0";
}

/** Heures restantes (arrondi supérieur, plancher 0) avant une échéance ISO. */
export function heuresRestantes(dateIso: string): number {
  return Math.max(0, Math.ceil((new Date(dateIso).getTime() - Date.now()) / 3_600_000));
}

/** Libellé court d'un délai restant : heures en dessous de 48 h, jours au-delà
 * (un défi vers un non-inscrit expire à 7 jours — « 168 h » n'est pas lisible). */
export function libelleDelaiRestant(dateIso: string): string {
  const heures = heuresRestantes(dateIso);
  if (heures >= 48) {
    const jours = Math.max(1, Math.ceil(heures / 24));
    return `${jours} j`;
  }
  return `${heures} h`;
}

/** Période « 20 – 31 juillet » (même mois) ou « 28 juillet – 3 août ». */
export function formatPeriode(
  debut: string | null | undefined,
  fin: string | null | undefined
): string | null {
  if (!debut && !fin) return null;
  const jourMois = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
  const jour = new Intl.DateTimeFormat("fr-FR", { day: "numeric" });
  const d = debut ? new Date(debut) : null;
  const f = fin ? new Date(fin) : null;
  if (d && f) {
    if (d.getMonth() === f.getMonth() && d.getFullYear() === f.getFullYear()) {
      return `${jour.format(d)} – ${jourMois.format(f)}`;
    }
    return `${jourMois.format(d)} – ${jourMois.format(f)}`;
  }
  return jourMois.format((d ?? f) as Date);
}

/** Date unique « 20 juillet 2026 » (création, date limite d'inscription...). */
export function formatDate(dateIso: string | null | undefined): string | null {
  if (!dateIso) return null;
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(dateIso)
  );
}

/** Jour abrégé pour les blocs date : « sam ». */
export function jourAbrege(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short" }).format(date).replace(".", "");
}

/** Badge compact de résultat : V (victoire) ou D (défaite), avec un "a" en
 * suffixe si le match s'est terminé par abandon (Va / Da) — cf. AGENTS.md,
 * convention établie 2026-07-30 : le score s'affiche toujours du point de
 * vue du vainqueur, ce badge indique le résultat du point de vue du joueur
 * consulté. */
export function resultatBadge(victoire: boolean, abandon: boolean): string {
  return `${victoire ? "V" : "D"}${abandon ? "a" : ""}`;
}

type ContactLike = {
  contact_prefere?: "email" | "telephone" | "whatsapp" | "facebook" | null;
  email?: string | null;
  telephone?: string | null;
  whatsapp?: string | null;
  facebook?: string | null;
} | null | undefined;

const LIBELLES_CONTACT: Record<"email" | "telephone" | "whatsapp" | "facebook", string> = {
  email: "✉️",
  telephone: "📞",
  whatsapp: "💬 WhatsApp :",
  facebook: "👤 Facebook :",
};

/** Moyen de contact préféré d'un joueur, prêt à afficher : "📞 06..." — null
 * si aucun moyen préféré n'est déclaré ou si le champ correspondant est
 * vide. */
export function libelleContact(u: ContactLike): string | null {
  const pref = u?.contact_prefere;
  if (!pref) return null;
  const valeur = u?.[pref];
  if (!valeur) return null;
  return `${LIBELLES_CONTACT[pref]} ${valeur}`;
}

/** Normalise la saisie du champ "Pseudo Facebook" : accepte aussi bien un
 * pseudo nu ("arnaud.duhamel") qu'une URL collée par réflexe
 * ("https://www.facebook.com/arnaud.duhamel/") — on ne demande que le
 * pseudo (cf. AGENTS.md, un pseudo public suffit à construire un lien
 * Messenger/profil, pas besoin d'une URL complète). */
export function normaliserPseudoFacebook(input: string): string | null {
  const trim = input.trim();
  if (!trim) return null;
  const sansUrl = trim.replace(/^https?:\/\/(www\.)?facebook\.com\//i, "");
  const pseudo = sansUrl.split(/[/?#]/)[0].trim();
  return pseudo || null;
}

/** Lien profil + lien Messenger construits à partir du pseudo Facebook —
 * m.me/{pseudo} fonctionne pour un profil personnel public (pas seulement
 * les Pages) et permet de contacter quelqu'un même sans être ami Facebook,
 * contrairement à l'API Graph (id app-scoped, champ `link` réservé aux amis)
 * qui ne peut pas produire de lien utilisable par un tiers. */
export function facebookLiens(pseudo: string | null | undefined): { messenger: string; profil: string } | null {
  if (!pseudo) return null;
  return { messenger: `https://m.me/${pseudo}`, profil: `https://facebook.com/${pseudo}` };
}

/** Lien "cliquer pour contacter" par moyen de contact, pour la carte de
 * survol joueur et /players/[id] — contrairement à libelleContact() qui
 * reste un texte brut ailleurs dans l'app (cf. AGENTS.md, tableau des
 * participants d'un tournoi), ces deux écrans affichent explicitement un
 * lien cliquable, comme demandé côté produit. Le lien WhatsApp est un
 * meilleur effort (numéros stockés au format FR local, préfixés en +33) —
 * pas de garantie pour un numéro étranger saisi tel quel.
 */
export function lienContact(type: "email" | "telephone" | "whatsapp" | "facebook", valeur: string): string | null {
  switch (type) {
    case "email":
      return `mailto:${valeur}`;
    case "telephone":
      return `tel:${valeur.replace(/[\s.-]/g, "")}`;
    case "whatsapp": {
      const chiffres = valeur.replace(/\D/g, "");
      if (!chiffres) return null;
      const e164 = chiffres.startsWith("0") ? `33${chiffres.slice(1)}` : chiffres;
      return `https://wa.me/${e164}`;
    }
    case "facebook":
      return facebookLiens(valeur)?.messenger ?? null;
  }
}

/** Options d'un <select> de classement fédéral : "non communiqué" en tête
 * (valeur vide, ELO par défaut), puis le barème (src/lib/federal-ranking.ts)
 * du plus faible au plus fort. Utilisé par /signup et /profile — ici plutôt
 * que dans federal-ranking.ts pour rester importable depuis un composant
 * client (federal-ranking.ts passe par le client Supabase à cookies,
 * server-only). */
export function optionsClassementFederal(bareme: BaremeClassementFederal[]) {
  return [
    { value: "", label: `Non communiqué (ELO ${ELO_INITIAL_PAR_DEFAUT})` },
    ...bareme.map((b) => ({
      value: b.classement_federal,
      label: `${b.classement_federal} (ELO ${b.elo_initial})`,
    })),
  ];
}
