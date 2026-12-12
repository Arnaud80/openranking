import { cpSync, existsSync, readFileSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

/** Active Google uniquement dans une copie d'exécution locale du config.
 * Le config versionné reste utilisable en CI sans identifiants OAuth. */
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
  const workdir = mkdtempSync(join(tmpdir(), 'openranking-google-local-'));
  const target = join(workdir, 'supabase');
  try {
    mkdirSync(target);
    for (const entry of readdirSync(source)) {
      if (entry === 'config.toml' || entry.startsWith('.')) continue;
      // Le CLI refuse les content_path qui sortent du projet temporaire via un lien.
      if (entry === 'email-templates') {
        cpSync(join(source, entry), join(target, entry), { recursive: true });
        continue;
      }
      symlinkSync(join(source, entry), join(target, entry));
    }
    writeFileSync(join(target, 'config.toml'), active, { mode: 0o600 });
  } catch (error) { rmSync(workdir, { recursive: true, force: true }); throw error; }
  return { workdir, env, cleanup() { rmSync(workdir, { recursive: true, force: true }); } };
}
