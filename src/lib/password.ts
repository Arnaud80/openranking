/**
 * Openranking — Politique de mot de passe pour l'inscription par email.
 *
 * Supabase Auth (GoTrue) hache déjà les mots de passe côté service avant
 * stockage (bcrypt) ; cette validation ne fait que refuser en amont les
 * mots de passe trop faibles, elle ne gère aucun stockage/chiffrement.
 */

export interface PasswordCheck {
  valid: boolean;
  errors: string[];
}

const MIN_LENGTH = 12;

export function validatePassword(password: string): PasswordCheck {
  const errors: string[] = [];

  if (password.length < MIN_LENGTH) {
    errors.push(`Au moins ${MIN_LENGTH} caractères.`);
  }
  if (!/[A-Z]/.test(password)) {
    errors.push("Au moins une majuscule.");
  }
  if (!/[a-z]/.test(password)) {
    errors.push("Au moins une minuscule.");
  }
  if (!/[0-9]/.test(password)) {
    errors.push("Au moins un chiffre.");
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    errors.push("Au moins un caractère spécial.");
  }

  return { valid: errors.length === 0, errors };
}
