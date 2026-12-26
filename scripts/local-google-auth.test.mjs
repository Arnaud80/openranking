import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { configGoogleLocale } from './local-google-auth.mjs';
const dirs=[];
function fixture(env='') {
  const root=mkdtempSync(join(tmpdir(),'oauth-config-test-'));dirs.push(root);
  mkdirSync(join(root,'supabase'));
  writeFileSync(join(root,'supabase/config.toml'),'project_id = "openranking-local"\n[auth.external.google]\nenabled = false\nclient_id = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"\nsecret = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)"\n');
  writeFileSync(join(root,'supabase/schema.sql'),'-- test');
  writeFileSync(join(root,'.env.local'),env);
  return root;
}
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});vi.unstubAllEnvs();});
describe('Google local',()=>{
  it('garde le démarrage CI sans identifiants',()=>{
    vi.stubEnv('SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID','');vi.stubEnv('SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET','');
    const runtime=configGoogleLocale(fixture());expect(runtime.workdir).toBeUndefined();runtime.cleanup();
  });
  it('active dans une copie persistante sans écrire le secret dans le config versionné ou la copie',()=>{
    const root=fixture('SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=test.apps.googleusercontent.com\nSUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=GOCSPX-fixture-only\n');
    const runtime=configGoogleLocale(root);dirs.push(runtime.workdir);
    expect(readFileSync(join(root,'supabase/config.toml'),'utf8')).toContain('enabled = false');
    const copied=readFileSync(join(runtime.workdir,'supabase/config.toml'),'utf8');
    expect(copied).toContain('enabled = true');expect(copied).not.toContain('GOCSPX-fixture-only');
    expect(runtime.env.SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET).toBe('GOCSPX-fixture-only');
    expect(readFileSync(join(runtime.workdir,'supabase/schema.sql'),'utf8')).toBe('-- test');
    // Le workdir persiste après cleanup() : les montages Docker des conteneurs
    // en dépendent entre deux lancements et à travers les redémarrages.
    runtime.cleanup();expect(existsSync(runtime.workdir)).toBe(true);
    expect(readFileSync(join(runtime.workdir,'supabase/config.toml'),'utf8')).toContain('enabled = true');
  });
  it('copie les quatre modèles Auth dans la copie locale persistante sans modifier le HTML', () => {
    const root = fixture('SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=test.apps.googleusercontent.com\nSUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=fixture-only\n');
    const dossier = 'supabase/email-templates';
    const fichiers = ['confirmation.html', 'recovery.html', 'magic_link.html', 'email_change.html'];
    mkdirSync(join(root, dossier));
    for (const nom of fichiers) {
      writeFileSync(join(root, dossier, nom), readFileSync(join(dossier, nom)));
    }
    const runtime = configGoogleLocale(root);
    try {
      for (const nom of fichiers) {
        const copie = join(runtime.workdir, dossier, nom);
        expect(realpathSync(copie)).toBe(join(realpathSync(runtime.workdir), dossier, nom));
        expect(readFileSync(copie)).toEqual(readFileSync(join(dossier, nom)));
      }
    } finally {
      runtime.cleanup();
    }
  });
  it('refuse une paire incomplète sans exposer sa valeur',()=>{
    vi.stubEnv('SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET','');
    expect(()=>configGoogleLocale(fixture('SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=test.apps.googleusercontent.com'))).toThrow('exige un Client ID et un secret');
  });
});
