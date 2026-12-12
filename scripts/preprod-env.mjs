import { chmodSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function preparerEnvLocal(root = process.cwd()) {
  const fichier = join(root, '.env.local');
  const sauvegarde = join(root, '.env.before-local-preprod');
  for (const chemin of [fichier, sauvegarde, join(root, '.env.test.local')]) {
    const stat = lstatSync(chemin, { throwIfNoEntry: false });
    if (!stat) continue;
    if (!stat.isFile()) throw new Error(`Fichier local non régulier : ${chemin}`);
    chmodSync(chemin, 0o600);
  }
  if (!lstatSync(fichier, { throwIfNoEntry: false })) return '';
  const contenu = readFileSync(fichier, 'utf8');
  if (contenu && !lstatSync(sauvegarde, { throwIfNoEntry: false })) {
    writeFileSync(sauvegarde, contenu, { mode: 0o600, flag: 'wx' });
  }
  return contenu;
}
