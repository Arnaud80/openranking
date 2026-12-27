#!/usr/bin/env node
/** Complément de démonstration, exclusivement sur le conteneur Openranking local. */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { verifierCibleLocale } from './local-target.mjs';

// Ne jamais résoudre Docker dans un PATH hérité modifiable : uniquement les
// répertoires système habituels de Linux/macOS, le reste de l'environnement
// (HOME, DOCKER_CONFIG…) étant conservé pour le CLI.
const PATH_SYSTEME = '/usr/local/bin:/usr/bin:/bin';

process.loadEnvFile('.env.local');
try {
  verifierCibleLocale(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if(process.env.RESEND_API_KEY || process.env.VAPID_PRIVATE_KEY)throw new Error('Désactiver Resend et Web Push avant le chargement.');
  if(!process.argv.includes('--apply')) {
    console.log('Plan local : ajouter 20 clubs, 50 joueurs, plus de 200 matchs terminés, 6 tournois et 24 défis fictifs. Aucun remplacement. Relancer avec --apply.');
  } else {
    const sql=readFileSync(new URL('../supabase/seed_demo_significatif.sql',import.meta.url),'utf8');
    const result=spawnSync('docker',['exec','-i','supabase_db_openranking-local','psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8',env:{...process.env,PATH:PATH_SYSTEME}});
    if(result.stdout)process.stdout.write(result.stdout);
    if(result.stderr)process.stderr.write(result.stderr);
    if(result.error)throw result.error;
    if(result.status!==0)throw new Error('Chargement annulé : aucune donnée partiellement écrite.');
  }
} catch(e){console.error(e.message);process.exitCode=1;}
