import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdirSync, chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preparerEnvLocal } from './preprod-env.mjs';

const root = mkdtempSync(join(tmpdir(), 'preprod-env-'));
const env = join(root, '.env.local');
const backup = join(root, '.env.before-local-preprod');
const test = join(root, '.env.test.local');
beforeEach(() => mkdirSync(root, { recursive: true }));
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('sécurise les fichiers existants et conserve la première sauvegarde', () => {
  expect(preparerEnvLocal(root)).toBe('');
  writeFileSync(env, 'initial');
  writeFileSync(test, 'test');
  expect(preparerEnvLocal(root)).toBe('initial');
  expect(statSync(backup).mode & 0o777).toBe(0o600);
  writeFileSync(env, 'local');
  for (const file of [env, backup, test]) chmodSync(file, 0o664);
  expect(preparerEnvLocal(root)).toBe('local');
  for (const file of [env, backup, test]) expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(backup, 'utf8')).toBe('initial');
});

it('refuse une sauvegarde liée à un autre fichier', () => {
  symlinkSync(test, backup);
  expect(() => preparerEnvLocal(root)).toThrow('non régulier');
});
