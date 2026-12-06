#!/usr/bin/env node
/** QA API/HTTP locale, sessions et mots de passe uniquement en mémoire. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { verifierCibleLocale } from './local-target.mjs';
process.loadEnvFile('.env.local');
verifierCibleLocale(process.env.NEXT_PUBLIC_SUPABASE_URL);
assert.ok(!process.env.RESEND_API_KEY&&!process.env.VAPID_PRIVATE_KEY,'Notifications réelles désactivées');
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const anon=createClient(url,key,{auth:{persistSession:false}});
const qa=JSON.parse(readFileSync('.tmp-accounts.json','utf8')).find(x=>x.pseudo===(process.env.QA_PSEUDO ?? 'ClubQA'));
assert.ok(qa,'Créer le compte ClubQA via preprod-temp-account.mjs');
assert.ok(qa.email.startsWith('tmp.') && qa.email.endsWith('@openranking.invalid'),'Compte QA jetable requis');
const crees=[];
const cookies=new Map();
const client=createServerClient(url,key,{cookies:{get:n=>cookies.get(n),set:(n,v)=>cookies.set(n,v),remove:n=>cookies.delete(n)}});
const {data:session,error:loginError}=await client.auth.signInWithPassword({email:qa.email,password:qa.password});
assert.ifError(loginError);
const userId=session.user.id;
const check=r=>{assert.ifError(r.error);return r.data;};
const privateTables=['clubs','club_revisions','club_quotas','club_restrictions','club_signalements'];
for(const c of [anon,client]) {
  for(const t of privateTables){const r=await c.from(t).select('*');assert.ok(r.error||!r.data?.length,`${t} doit être privé`);}
  for(const fn of ['enregistrer_fiche_club','moderer_fiche_club']) {
    const args=fn==='enregistrer_fiche_club'?{p_auteur:userId,p_id:null,p_revision:0,p_fiche:{}}:{p_id:userId,p_action:'archiver',p_motif:'QA'};
    assert.ok((await c.rpc(fn,args)).error,`${fn} doit être privé`);
  }
}
const origin='http://localhost:3000';
const cookieHeader=[...cookies].map(([n,v])=>`${n}=${v}`).join('; ');
async function action(path,name,args) {
  const html=await (await fetch(origin+path,{headers:{cookie:cookieHeader}})).text();
  // Références de Server Actions réellement livrées par Next dans les chunks.
  const sources=[...html.matchAll(/src="([^" ]+\.js[^" ]*)"/g)].map(m=>m[1]);
  let id;
  for(const src of sources) {
    const code=await (await fetch(new URL(src,origin))).text();
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const regex=new RegExp('createServerReference[^;\\n]{0,1600}?([a-f0-9]{40,64})[^;\\n]{0,200}?'+escaped);
    const match=code.match(regex);
    if(match){id=match[1];break;}
  }
  assert.ok(id,`Référence action ${name} trouvée`);
  const res=await fetch(origin+path,{method:'POST',headers:{cookie:cookieHeader,origin,'Next-Action':id,'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(args)});
  assert.equal(res.status,200);
  const body=await res.text();
  const line=body.split('\n').find(l=>l.startsWith('1:'));
  assert.ok(line,`Résultat ${name} présent`);
  return JSON.parse(line.slice(2));
}
let clubId;
try {
  // Le compte QA n'a pas d'ancre : /clubs doit rester accessible.
  check(await admin.from('users').update({ancre_geo:null,club_id:null,club:null,code_postal:null,commune:null,latitude:null,longitude:null}).eq('id',userId));
  const page=await fetch(origin+'/clubs/nouveau',{headers:{cookie:cookieHeader},redirect:'manual'});
  assert.equal(page.status,200);assert.ok((await page.text()).includes('Créer la fiche du club'));
  const villes=await action('/clubs/nouveau','rechercherVillesClubAction',['Lill']);
  assert.ok(villes.villes.some(v=>v.code==='59350'));
  const rues=await action('/clubs/nouveau','rechercherAdressesAction',['rue','59350']);
  assert.ok(rues.adresses.length>0 && rues.adresses.every(a=>a.codeCommune==='59350'));
  const found=await action('/clubs/nouveau','rechercherAdressesAction',['10 avenue de France Paris']);
  assert.ok(found.adresses?.length,JSON.stringify(found));
  const a=found.adresses[0];
  const nom=`Club QA ${Date.now()}`;
  const informations={site:'https://example.org/',reservation:'',email:'',telephone:'',facebook:'',instagram:'',whatsapp:'',terrains:[{surface:'Béton poreux',couverts:1,exterieurs:2}],bureau:[{prenom:'QA',nom:'Clubs',fonction:'Présidente',userId}]};
  const saisie={nom,adresseId:a.id,adresseRecherche:'10 avenue de France Paris',informations,consentement:true};
  const sansConsentement=await action('/clubs/nouveau','enregistrerClubAction',[null,0,{...saisie,consentement:false}]);
  assert.match(sansConsentement.erreur,/autorisation/);
  const fausseAdresse=await action('/clubs/nouveau','enregistrerClubAction',[null,0,{...saisie,adresseId:'falsifie'}]);
  assert.match(fausseAdresse.erreur,/adresse/);
  const cree=await action('/clubs/nouveau','enregistrerClubAction',[null,0,saisie]);
  assert.ok(cree.id,JSON.stringify(cree));clubId=cree.id;crees.push(clubId);
  let club=check(await admin.from('clubs').select('*').eq('id',clubId).single());
  assert.equal(club.revision,1);assert.equal(club.adresse.id,a.id);
  const recherche=await fetch(origin+'/clubs?'+new URLSearchParams({q:nom}));
  assert.ok((await recherche.text()).includes(clubId));
  const plan=await fetch(origin+'/sitemap.xml');assert.ok((await plan.text()).includes(`/clubs/${clubId}`));
  const publicPage=await fetch(origin+`/clubs/${clubId}`);
  assert.equal(publicPage.status,200);assert.ok((await publicPage.text()).includes(nom));
  const maj=await action(`/clubs/${clubId}/modifier`,'enregistrerClubAction',[clubId,1,{...saisie,informations:{...informations,telephone:'+33 1 23 45 67 89'}}]);
  assert.equal(maj.id,clubId,JSON.stringify(maj));
  const conflit=await action(`/clubs/${clubId}/modifier`,'enregistrerClubAction',[clubId,1,saisie]);
  assert.match(conflit.erreur,/modifiée/);
  const signal=await action(`/clubs/${clubId}`,'signalerClubAction',[clubId,'Signalement QA sans email réel']);
  assert.equal(signal.ok,true,JSON.stringify(signal));
  assert.equal(check(await admin.from('club_signalements').select('id').eq('club_id',clubId)).length,1);
  // Concurrence réelle : huit places restantes, quinze créations simultanées.
  const results=await Promise.all(Array.from({length:15},(_,n)=>admin.rpc('enregistrer_fiche_club',{p_auteur:userId,p_id:null,p_revision:0,p_fiche:{nom:`${nom} parallèle ${n}`,nom_normalise:`${nom.toLowerCase()} parallele ${n}`,code_postal:a.codePostal,commune:a.commune,code_commune:a.codeCommune,latitude:a.latitude,longitude:a.longitude,adresse:a,informations:{...informations,bureau:[]}}})));
  crees.push(...results.filter(r=>!r.error).map(r=>r.data));
  assert.equal(results.filter(r=>!r.error).length,8);
  assert.ok(results.filter(r=>r.error).every(r=>r.error.message.includes('Limite de 10')));
  console.log('OK : droits anon/joueur, profil sans lieu, adresse IGN réelle, création et modification par Server Actions, conflit, fiche publique, signalement et quota concurrent.');
} finally {
  // Retire exclusivement les fiches et écritures de cette QA ; aucun joueur réel rattaché.
  const ids=crees;
  if(ids.length){check(await admin.from('club_signalements').delete().in('club_id',ids));check(await admin.from('club_revisions').delete().in('club_id',ids));check(await admin.from('clubs').delete().in('id',ids));}
  check(await admin.from('club_quotas').delete().eq('user_id',userId));
  await client.auth.signOut();
}
