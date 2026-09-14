/**
 * Validation d'une adresse saisie pour inviter un non-inscrit — fonctions
 * pures, sans import serveur : le formulaire client (/challenges/new,
 * panneau d'invitation tournoi) doit pouvoir les charger sans tirer
 * next/headers via invitations.ts / email.ts. Même séparation que
 * challenge-message.ts vs challenges.ts.
 */

const EMAIL_VALIDE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** RFC 5321 : 254 caractères max pour une adresse. */
export const EMAIL_INVITE_MAX = 254;

export function normaliserEmailInvite(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

export function emailInviteErreur(email: string | null | undefined): string | null {
  const brut = (email ?? "").trim();
  if (!brut) return "L'adresse email est obligatoire.";
  if (brut.length > EMAIL_INVITE_MAX || /[\r\n]/.test(brut)) {
    return "Adresse email invalide.";
  }
  const normalise = normaliserEmailInvite(brut);
  if (!EMAIL_VALIDE.test(normalise)) return "Adresse email invalide.";
  return null;
}

/** `a***@gmail.com` — affichage côté invitant, pas de fuite de l'adresse complète. */
export function masquerEmail(email: string | null | undefined): string {
  const e = normaliserEmailInvite(email);
  const at = e.indexOf("@");
  if (at <= 0) return "email";
  const local = e.slice(0, at);
  const domaine = e.slice(at);
  return `${local[0]}***${domaine}`;
}
