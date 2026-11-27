#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, copyFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifierCibleLocale } from './local-target.mjs';
import { configGoogleLocale } from './local-google-auth.mjs';
let runtime;

const cli = resolve('node_modules/.bin/supabase');
const action = process.argv[2] ?? 'start';
function run(args, capture = false) {
  const effectiveArgs = runtime?.workdir ? [...args, '--workdir', runtime.workdir] : args;
  const result = spawnSync(cli, effectiveArgs, { env: runtime?.env ?? process.env, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Supabase ${args[0]} a échoué (${result.status}).`);
  return result.stdout;
}
function configure() {
  // Ne jamais journaliser la sortie status : elle contient la clé service-role.
  const values = Object.fromEntries(run(['status', '-o', 'env'], true).split('\n').flatMap(line => {
    const match = line.match(/^([A-Z_]+)="(.*)"$/);
    return match ? [[match[1], match[2]]] : [];
  }));
  const url = values.API_URL;
  verifierCibleLocale(url);
  if (!values.ANON_KEY || !values.SERVICE_ROLE_KEY) throw new Error('Clés locales manquantes dans supabase status.');
  const file = '.env.local';
  const old = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const backup = '.env.before-local-preprod';
  if (old && !existsSync(backup)) copyFileSync(file, backup);
  const replacements = {
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: values.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: values.SERVICE_ROLE_KEY,
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    RESEND_API_KEY: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '',
    VERCEL_ENV: 'development',
  };
  const lines = old.split('\n').filter(line => !Object.keys(replacements).some(key => new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`).test(line)));
  writeFileSync(file, lines.join('\n').trimEnd() + '\n\n# Préprod locale — générée par npm run preprod:start\n' +
    Object.entries(replacements).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { mode: 0o600 });
  console.log('Préprod locale configurée. Site : http://localhost:3000 ; Studio : http://127.0.0.1:54323 ; emails Auth : http://127.0.0.1:54324');
  console.log('Les clés Resend et Web Push sont désactivées. Lancez npm run dev.');
}
try {
  runtime = configGoogleLocale();
  // Ne transmettre aucun argument libre : ces commandes ne ciblent jamais un projet distant.
  if (action === 'start') { run(['start'], true); configure(); }
  else if (action === 'env') configure();
  else if (action === 'stop') run(['stop']);
  else if (action === 'reset') {
    if (!process.argv.includes('--confirm-local-reset')) throw new Error('Efface les données LOCALES : ajouter --confirm-local-reset.');
    run(['db', 'reset', '--yes']);
    if (existsSync('.tmp-accounts.json')) unlinkSync('.tmp-accounts.json');
    configure();
  } else throw new Error('Action attendue : start, stop, env ou reset.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { runtime?.cleanup(); }
