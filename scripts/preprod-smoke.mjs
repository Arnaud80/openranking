#!/usr/bin/env node
// Vérifie la vraie API locale : lecture publique, inscription, confirmation et session.
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { verifierCibleLocale } from './local-target.mjs';
process.loadEnvFile('.env.local');
// URL de production lue depuis l'env pour ne pas exposer la ref dans le code public.
const prodUrl = process.env.SUPABASE_PROD_PROJECT_REF
  ? `https://${process.env.SUPABASE_PROD_PROJECT_REF}.supabase.co`
  : 'https://projet-production.supabase.co';
for (const invalid of [prodUrl, 'http://127.0.0.1:54321.evil.test', 'http://localhost:54321@evil.test']) {
  assert.throws(() => verifierCibleLocale(invalid));
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
verifierCibleLocale(url);
assert.ok(!process.env.RESEND_API_KEY && !process.env.VAPID_PRIVATE_KEY, 'Notifications réelles à désactiver.');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
const { data: profiles, error: profilesError } = await client.rpc('get_public_profiles', { p_user_ids: Array.from({ length: 18 }, (_, i) => `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa${String(i + 1).padStart(4, '0')}`) });
assert.ifError(profilesError);
assert.ok(profiles.length >= 18, 'Données de démonstration absentes.');
const { error: privateError } = await client.from('users').select('email');
// La table peut être accessible mais RLS doit retourner zéro ligne.
if (!privateError) {
  const { data } = await client.from('users').select('email');
  assert.equal(data.length, 0);
}
const email = `tmp.smoke.${randomBytes(6).toString('hex')}@openranking.invalid`;
const password = `Local.${randomBytes(18).toString('base64url')}!9a`;
let id;
try {
  const { data, error } = await client.auth.signUp({ email, password, options: {
    data: { prenom: 'Test', nom: 'Local', sexe: 'F' },
    emailRedirectTo: 'http://localhost:3000/auth/callback',
  } });
  assert.ifError(error);
  id = data.user.id;
  assert.equal(data.session, null, 'La confirmation email doit rester obligatoire.');
  const { error: confirmationError } = await admin.auth.admin.updateUserById(id, { email_confirm: true });
  assert.ifError(confirmationError);
  const { data: login, error: loginError } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(loginError);
  const { data: own, error: ownError } = await client.from('users').select('prenom,nom,sexe').eq('id', id).single();
  assert.ifError(ownError);
  assert.deepEqual(own, { prenom: 'Test', nom: 'Local', sexe: 'F' });
  const { data: sport, error: sportError } = await client.from('sport_profiles').select('elo_rating').eq('user_id', id).single();
  assert.ifError(sportError);
  assert.equal(sport.elo_rating, 1100);
  // Rejouer le format de session base64url existant sur trois requêtes SSR.
  const key = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  const encoded = 'base64-' + Buffer.from(JSON.stringify(login.session)).toString('base64url');
  const jar = new Map([[`${key}.0`, encoded.slice(0, 1000)], [`${key}.1`, encoded.slice(1000)]]);
  function requeteSSR() {
    return createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      cookieOptions: { name: key },
      cookies: {
        getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
        setAll(cookies, headers) {
          for (const { name, value, options } of cookies) {
            if (options.maxAge === 0) jar.delete(name);
            else jar.set(name, value);
          }
          assert.match(headers['Cache-Control'], /no-store/);
        },
      },
    });
  }
  const renouvellement = await requeteSSR().auth.refreshSession();
  assert.ifError(renouvellement.error);
  assert.equal(renouvellement.data.user?.id, id);
  const suivante = requeteSSR();
  const identité = await suivante.auth.getUser();
  assert.ifError(identité.error);
  assert.equal(identité.data.user?.id, id);
  assert.ifError((await suivante.auth.signOut()).error);
  assert.equal(jar.size, 0);
  assert.equal((await requeteSSR().auth.getUser()).data.user, null);
  console.log('OK : cookies SSR fragmentés, renouvellement, relecture et déconnexion.');
  console.log('OK : 18 joueurs de démonstration, lecture publique/RLS, inscription, confirmation, connexion, profil et ELO initial.');
} finally {
  await client.auth.signOut();
  if (id) {
    // Identité jetable locale uniquement, jamais de suppression en cascade d’historiques.
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: '876000h' });
    assert.ifError(error);
    const { error: profileError } = await admin.from('users').update({ is_deleted: true, prenom: null, nom: null, email: null, deleted_at: new Date().toISOString() }).eq('id', id);
    assert.ifError(profileError);
  }
}
