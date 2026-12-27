#!/usr/bin/env node
/** Exécute les tests SQL sur le seul conteneur local, chacun dans une transaction annulée. */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifierCibleLocale } from './local-target.mjs';

export const PATH_SYSTEME = '/usr/local/bin:/usr/bin:/bin';
export const CONTENEUR_SQL = 'supabase_db_openranking-local';
export const BASE_SQL_DEFAUT = 'postgres';
export const UTILISATEUR_SQL = 'supabase_admin';

/** postgres en CI ; une base jetable séparée peut être choisie en local. */
export function baseSql(env) {
  const base = env.SUPABASE_SQL_TEST_DATABASE || BASE_SQL_DEFAUT;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(base)) {
    throw new Error('Nom de base SQL local invalide (lettres minuscules, chiffres et underscores uniquement).');
  }
  return base;
}

/** Tri par points de code, identique quelle que soit la locale du runner. */
function comparerChemins(a, b) {
  if (a.chemin === b.chemin) return 0;
  return a.chemin < b.chemin ? -1 : 1;
}

/** Découvre les fichiers dans un ordre stable, sans exécuter de SQL à l'import. */
export function chargerTests() {
  const repertoire = new URL('../supabase/tests/', import.meta.url);
  return readdirSync(repertoire, { withFileTypes: true })
    .filter((entree) => entree.isFile() && entree.name.endsWith('.sql'))
    .map((entree) => ({
      chemin: `supabase/tests/${entree.name}`,
      sql: readFileSync(new URL(entree.name, repertoire), 'utf8'),
    }))
    .sort(comparerChemins);
}

/**
 * Préserve une transaction déjà bornée, ajoute begin/rollback si absente et
 * refuse toute structure ambiguë ou tout COMMIT susceptible de persister des données.
 */
export function preparerTransaction(sql, chemin) {
  const begins = sql.match(/^[ \t]*begin[ \t]*;/gim) ?? [];
  const rollbacks = sql.match(/^[ \t]*rollback[ \t]*;/gim) ?? [];
  const commits = sql.match(/^[ \t]*commit\b[^;]*;/gim) ?? [];
  const rollbackFinal = /rollback[ \t]*;(?:[ \t\r\n]|--[^\r\n]*(?:\r?\n|$))*$/i.test(sql);
  if (commits.length > 0) {
    throw new Error(`COMMIT interdit dans ${chemin} : un test local ne doit jamais persister de données.`);
  }
  if (begins.length === 0 && rollbacks.length === 0) {
    return `begin;\n${sql.trimEnd()}\nrollback;\n`;
  }
  if (begins.length === 1 && rollbacks.length === 1 && rollbackFinal) return sql;
  throw new Error(
    `Structure de transaction ambiguë dans ${chemin} ` +
    `(begin: ${begins.length}, rollback: ${rollbacks.length}, rollback final: ${rollbackFinal ? 'oui' : 'non'}) ; ` +
    'Bornes attendues : un begin puis un rollback terminal, ou aucune borne.',
  );
}

/** Exécution séquentielle avec injection des dépendances pour les tests unitaires. */
export function executerTestsSql({
  tests = chargerTests(),
  env = process.env,
  spawn = spawnSync,
  logger = console,
} = {}) {
  verifierCibleLocale(env.NEXT_PUBLIC_SUPABASE_URL);
  if (env.RESEND_API_KEY || env.VAPID_PRIVATE_KEY) {
    throw new Error('Désactiver RESEND_API_KEY et VAPID_PRIVATE_KEY avant les tests SQL locaux.');
  }
  const base = baseSql(env);
  const ordonnes = [...tests].sort(comparerChemins);
  if (ordonnes.length === 0) throw new Error('Aucun fichier supabase/tests/*.sql à exécuter.');

  for (const test of ordonnes) {
    const sql = preparerTransaction(test.sql, test.chemin);
    const resultat = spawn(
      'docker',
      [
        'exec', '-i', CONTENEUR_SQL,
        'psql', '-U', UTILISATEUR_SQL, '-d', base,
        '-v', 'ON_ERROR_STOP=1', '-f', '-',
      ],
      {
        input: sql,
        encoding: 'utf8',
        env: { ...env, PATH: PATH_SYSTEME },
        maxBuffer: 10 * 1024 * 1024,
      },
    );
    if (resultat.error) throw resultat.error;
    if (resultat.status !== 0) {
      const details = (resultat.stderr || resultat.stdout || '').trim();
      throw new Error(
        `Échec de ${test.chemin} (code ${resultat.status}) ; la connexion psql est fermée et sa transaction annulée.` +
        (details ? `\n${details}` : ''),
      );
    }
    logger.log(`OK : ${test.chemin} — transaction annulée`);
  }
  return ordonnes.length;
}

export function main({
  loadEnv = () => process.loadEnvFile('.env.local'),
  executer = executerTestsSql,
  logger = console,
} = {}) {
  try {
    loadEnv();
    const nombre = executer();
    logger.log(`${nombre} fichiers SQL validés sur la préprod locale ; aucune donnée conservée.`);
    return 0;
  } catch (erreur) {
    logger.error(erreur instanceof Error ? erreur.message : erreur);
    return 1;
  }
}

const estScriptPrincipal = process.argv[1]
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (estScriptPrincipal) process.exitCode = main();
