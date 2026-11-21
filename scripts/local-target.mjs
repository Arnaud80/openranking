/** Les outils de QA ne doivent jamais pouvoir écrire sur un projet hébergé. */
export function verifierCibleLocale(value) {
  if (value !== 'http://127.0.0.1:54321' && value !== 'http://localhost:54321') {
    throw new Error('Refus : cet outil exige Supabase local (http://127.0.0.1:54321).');
  }
}
