import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = resolve('scripts/security-notify.mjs');
function run(report) {
  const cwd = mkdtempSync(join(tmpdir(), 'updates-notify-'));
  try {
    if (report) writeFileSync(join(cwd, 'updates-report.json'), JSON.stringify(report));
    return spawnSync("node", [script], { cwd, encoding: 'utf8', env: { ...process.env, UPDATES_NOTIFY: '1', SECURITY_NOTIFY_DRY_RUN: '1' } });
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}
describe('alertes composants', () => {
  it('reste silencieux sans mise à jour', () => {
    const result = run({ findings: [], errors: [] });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Aucune nouvelle alerte');
  });
  it('inclut les versions disponibles et les contrôles impossibles', () => {
    const result = run({ findings: ['next: 15 → 16'], errors: ['GitHub: HTTP 403'] });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('next: 15 → 16');
    expect(result.stdout).toContain('Contrôle impossible : GitHub: HTTP 403');
  });
  it('échoue si le rapport manque', () => {
    expect(run(null).status).not.toBe(0);
  });
});
