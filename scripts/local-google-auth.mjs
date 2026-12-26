import { cpSync, existsSync, readFileSync, mkdirSync, readdirSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Active Google uniquement dans une copie d'exécution locale du config.
 * Le config versionné reste utilisable en CI sans identifiants OAuth.
 *
 * La copie vit dans `supabase/.temp/google-local/` (gitignoré, persistant)
 * et non dans un répertoire temporaire : les conteneurs Docker montent des
 * fichiers de cette copie (templates d'emails Kong, snippets Studio) et une
 * monture bind se résout à CHAQUE (re)démarrage de conteneur. Un workdir dans
 * /tmp — effacé au reboot — ou supprimé par cleanup() en fin de script
 * rendait les conteneurs impossibles à redémarrer (Kong exit 127, API 54321
 * muette, Server Actions en échec). La copie est reconstruite à chaque
 * lancement ; cleanup() ne la supprime plus. */
export function configGoogleLocale(root = process.cwd()) {
  const file = join(root, '.env.local');
  const local = Object.fromEntries((existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').flatMap(line => {
    const m = line.match(/^(SUPABASE_AUTH_EXTERNAL_GOOGLE_(?:CLIENT_ID|SECRET))=(.*)$/);
    return m ? [[m[1], m[2].trim().replace(/^['"]|['"]$/g, '')]] : [];
  }));
  const env = { ...process.env, ...local };
  const id = env.SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID;
  const secret = env.SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET;
  if (!id && !secret) return { env, cleanup() {} };
  if (!id || !secret) throw new Error('Google local exige un Client ID et un secret dans .env.local.');
  if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(id) || /[\r\n]/.test(secret)) throw new Error('Identifiants Google locaux invalides.');
  const source = resolve(root, 'supabase');
  const config = readFileSync(join(source, 'config.toml'), 'utf8');
  const active = config.replace(/(\[auth\.external\.google\]\s*\n)enabled = false/, '$1enabled = true');
  if (active === config) throw new Error('Section Google locale introuvable.');
  const workdir = join(root, 'supabase', '.temp', 'google-local');
  const target = join(workdir, 'supabase');
  // Reconstruit à chaque lancement (config et liens à jour). Les conteneurs
  // déjà lancés gardent leurs montures (inodes épinglés) ; les prochains
  // (re)démarrages résolvent les fichiers présents ici, sur disque persistant.
  rmSync(workdir, { recursive: true, force: true });
  try {
    mkdirSync(target, { recursive: true });
    for (const entry of readdirSync(source)) {
      if (entry === 'config.toml' || entry.startsWith('.')) continue;
      // Le CLI refuse les content_path qui sortent de la copie locale via un lien.
      if (entry === 'email-templates') {
        cpSync(join(source, entry), join(target, entry), { recursive: true });
        continue;
      }
      symlinkSync(join(source, entry), join(target, entry));
    }
    writeFileSync(join(target, 'config.toml'), active, { mode: 0o600 });
  } catch (error) { rmSync(workdir, { recursive: true, force: true }); throw error; }
  // cleanup() conservé pour l'appelant (preprod-local.mjs) mais ne supprime
  // plus le workdir : les montures des conteneurs en dépendent entre deux
  // lancements et à travers les redémarrages.
  return { workdir, env, cleanup() {} };
}
