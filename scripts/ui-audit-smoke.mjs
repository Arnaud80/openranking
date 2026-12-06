#!/usr/bin/env node
/** QA navigateur locale de l'issue 264, sans capture ni notification réelle. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createClient} from '@supabase/supabase-js';
import {verifierCibleLocale} from './local-target.mjs';
process.loadEnvFile('.env.local');
verifierCibleLocale(process.env.NEXT_PUBLIC_SUPABASE_URL);
assert.ok(!process.env.RESEND_API_KEY&&!process.env.VAPID_PRIVATE_KEY,'Notifications réelles désactivées');
const admin=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const origin='http://localhost:3000';
const profile=await mkdtemp(join(tmpdir(),'openranking-ui264-'));
const chrome=spawn('/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
let socket,qa;
const check=r=>{assert.ifError(r.error);return r.data;};
try {
 const endpoint=await new Promise((resolve,reject)=>{
  let log='';const timeout=setTimeout(()=>reject(new Error('Chrome non disponible')),15000);
  chrome.stderr.on('data',chunk=>{log+=chunk;const m=log.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m){clearTimeout(timeout);resolve(m[1]);}});chrome.on('error',reject);
 });
 const targets=await(await fetch(new URL('/json/list',endpoint.replace('ws:','http:')))).json();
 socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
 let seq=0,paused;const pending=new Map();
 socket.onmessage=event=>{const m=JSON.parse(event.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);}if(m.method==='Fetch.requestPaused')paused=m.params;};
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=async(expression,label)=>{for(let i=0;i<100;i++){try{if(await evaluate(expression))return;}catch{}await new Promise(r=>setTimeout(r,150));}throw new Error(`Attente expirée : ${label}`);};
 const navigate=async(path,selector)=>{await evaluate('window.__uiAuditPreviousDocument=true');await cdp('Page.navigate',{url:origin+path});await wait(`!window.__uiAuditPreviousDocument && document.readyState==='complete' && !!document.querySelector(${JSON.stringify(selector)})`,path);};
 const key=async(key,code=key)=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key,code});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key,code});};
 const fill=async(selector,text)=>{await wait(`Object.keys(document.querySelector(${JSON.stringify(selector)}) ?? {}).some(k=>k.startsWith('__reactProps'))`,'Hydratation du champ');await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);await cdp('Input.insertText',{text});};
 const fits=async()=>assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'),'Pas de débordement horizontal');
 const contrast=async()=>{
  const colors=await evaluate(`Array.from(document.querySelectorAll('.auth-page .text-note,.ranking-cols')).map(el=>{let parent=el,bg='rgb(255,255,255)';while(parent){const b=getComputedStyle(parent).backgroundColor;if(b.startsWith('rgb(')){bg=b;break;}parent=parent.parentElement;}return [getComputedStyle(el).color,bg];})`);
  const luminance=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(c=>{const s=c/255;return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;}).reduce((sum,c,i)=>sum+c*[0.2126,0.7152,0.0722][i],0);
  for(const [fg,bg] of colors){const a=luminance(fg),b=luminance(bg);assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,'Contraste AA des aides et en-têtes');}
 };
 const hold=async(pattern)=>{paused=null;await cdp('Fetch.enable',{patterns:[{urlPattern:pattern,requestStage:'Request'}]});};
 const waitPaused=async()=>{for(let i=0;i<100&&!paused;i++)await new Promise(r=>setTimeout(r,100));assert.ok(paused,'Requête interceptée');};
 const failHeld=async()=>{await cdp('Fetch.failRequest',{requestId:paused.requestId,errorReason:'Failed'});await cdp('Fetch.disable');paused=null;};
 await cdp('Page.enable');
 for(const width of [1440,390]){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
  for(const path of ['/login','/signup','/tournaments','/clubs']){
   await navigate(path,'h1');await fits();await contrast();
   assert.equal(await evaluate('document.querySelectorAll("h1").length'),1);
   if(path==='/login'||path==='/signup'){
    assert.ok(await evaluate('document.querySelector("main > .page .auth-page") !== null'));
    assert.ok(await evaluate('document.querySelector("button[type=submit]").classList.contains("cta--accent")'));
    assert.ok(await evaluate('document.querySelector(".auth-page").getBoundingClientRect().width <= 440'));
   }
  }
 }
 console.log('OK : Auth, tournois et clubs à 1440/390 px, gabarits, contrastes AA des aides/en-têtes et absence de débordement.');
 await navigate('/system-design','.auth-page');
 assert.ok(await evaluate('location.pathname === "/login"'),'Catalogue privé pour les anonymes');
 await navigate('/','input[role=combobox]');
 const input='.filtre-lieu input';
 await fill(input,'a');
 await wait('document.querySelectorAll("[role=option]").length >= 2','Suggestions disponibles');
 assert.ok(await evaluate('Array.from(document.querySelectorAll("[role=option]")).every(x=>x.getAttribute("aria-selected")==="false")'));
 await key('ArrowDown');
 await wait('document.querySelector("[role=option][aria-selected=true]") !== null','Sélection au clavier');
 assert.ok(await evaluate(`document.activeElement===document.querySelector('${input}')`),'Focus conservé sur la combobox');
 const first=await evaluate(`document.querySelector('${input}').getAttribute('aria-activedescendant')`);
 await key('ArrowDown');
 assert.notEqual(await evaluate(`document.querySelector('${input}').getAttribute('aria-activedescendant')`),first);
 await key('ArrowUp');
 assert.equal(await evaluate(`document.querySelector('${input}').getAttribute('aria-activedescendant')`),first);
 await key('Escape');
 assert.equal(await evaluate(`document.querySelector('${input}').getAttribute('aria-expanded')`),'false');
 await key('ArrowDown');await key('Enter');
 await wait('location.search.includes("ville=") || location.search.includes("club=")','Choix appliqué');
 await navigate('/','input[role=combobox]');
 await fill(input,'zzzzzzzzzzzzzz');
 await wait('document.querySelector("[role=listbox]")?.textContent.includes("Aucun résultat")','Recherche vide');
 await key('Tab');
 assert.equal(await evaluate(`document.querySelector('${input}').getAttribute('aria-expanded')`),'false');
 // Une erreur réseau ne doit ni laisser un spinner actif ni réutiliser les anciens résultats.
 await navigate('/','input[role=combobox]');
 await hold(origin+'/*');await fill(input,'pa');await waitPaused();await failHeld();
 await wait('document.querySelector("[role=listbox]")?.textContent.includes("indisponible")','Erreur de recherche annoncée');
 console.log('OK : suggestions, flèches, sélection ARIA, Entrée, Échap, Tab, vide et erreur réseau.');
 const pseudo=`UI264_${Date.now()}`;
 execFileSync(process.execPath,['scripts/preprod-temp-account.mjs','create','--pseudo',pseudo,'--sexe','F'],{stdio:['ignore','pipe','pipe']});
 qa=JSON.parse(await readFile('.tmp-accounts.json','utf8')).find(x=>x.pseudo===pseudo);
 assert.ok(qa?.email.startsWith('tmp.')&&qa.email.endsWith('@openranking.invalid'));
 check(await admin.from('users').update({ancre_geo:'domicile',code_postal:'75001',commune:'Paris',latitude:48.86,longitude:2.34,notifications_email:false,notifications_push:false}).eq('id',qa.id));
 await navigate('/login?next=%2Fprofile','#login-email');
 await fill('#login-email',qa.email);await fill('#password',qa.password);
 await hold(process.env.NEXT_PUBLIC_SUPABASE_URL+'/auth/v1/token*');
 await evaluate('document.querySelector("button[type=submit]").click()');await waitPaused();
 assert.ok(await evaluate('document.querySelector("button[type=submit]").disabled && document.querySelector("button[type=submit] .spinner") !== null'));
 assert.equal(await evaluate('getComputedStyle(document.querySelector("button[type=submit]")).cursor'),'wait');
 await cdp('Fetch.continueRequest',{requestId:paused.requestId});await cdp('Fetch.disable');paused=null;
 await wait('location.pathname === "/profile" && document.querySelector(".profile-rating") !== null','Profil connecté');
 for(const width of [1440,390]){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await fits();
 }
 await fill('#new-password','court');await fill('#confirm-new-password','different');
 await evaluate('document.querySelector("#new-password").form.requestSubmit()');
 await wait('document.querySelector(".form-errors[role=alert]")?.textContent.includes("correspondent")','Validation mot de passe');
 await navigate('/system-design','.ds-page');
 assert.equal(await evaluate('document.querySelector("#audit")'),null);
 await evaluate('document.querySelector(".ds-check input").click()');
 await wait('!document.querySelector(".ds-examples > button").disabled','Activation démonstration');
 await evaluate('document.querySelector(".ds-examples > button").click()');
 await wait('document.querySelector(".ds-examples [role=status]").textContent.includes("enregistrée")','Succès démonstration');
 await navigate('/clubs/nouveau','.club-form');
 assert.notEqual(await evaluate('getComputedStyle(Array.from(document.querySelectorAll("button")).find(x=>x.textContent.includes("Vérifier les clubs"))).cursor'),'wait');
 assert.ok(await evaluate('document.querySelector(".club-editor-save button").disabled'));
 await wait(`Object.keys(document.querySelector('.club-consentement input')).some(k=>k.startsWith('__reactProps'))`,'Hydratation confirmation');
 await evaluate('document.querySelector(".club-consentement input").click()');
 await wait('!document.querySelector(".club-editor-save button").disabled','Confirmation active le bouton');
 await fill('.club-editor-identity input','Club QA UI');
 await hold(origin+'/clubs/nouveau');
 await evaluate('Array.from(document.querySelectorAll("button")).find(x=>x.textContent.includes("Vérifier les clubs")).click()');
 await waitPaused();assert.ok(await evaluate('document.querySelector(".club-form .pill--loading .spinner") !== null'));await failHeld();
 await wait('document.querySelector(".club-editor-error")?.textContent.includes("échoué")','Erreur doublons');
 const clubs=check(await admin.from('clubs').select('id').eq('archived',false).limit(1));
 assert.ok(clubs.length);
 await navigate('/clubs/'+clubs[0].id,'.club-signalement');
 await evaluate('document.querySelector(".club-signalement > button").click()');
 assert.notEqual(await evaluate('getComputedStyle(document.querySelector(".club-signalement form button")).cursor'),'wait');
 await fill('.club-signalement textarea','Test UI sans publication du signalement');
 await hold(origin+'/clubs/'+clubs[0].id);
 await evaluate('document.querySelector(".club-signalement form").requestSubmit()');await waitPaused();
 assert.ok(await evaluate('document.querySelector(".club-signalement form button").disabled && !!document.querySelector(".club-signalement .spinner")'));
 await failHeld();await wait('document.querySelector(".club-signalement [role=status]")?.textContent.includes("Réessayez")','Erreur signalement');
 console.log('OK : connexion réelle, attente, profil responsive, validation, catalogue privé, succès démo, doublons et signalement sans écriture métier.');
} finally {
 socket?.close();
 if(chrome.exitCode===null&&chrome.signalCode===null){const closed=new Promise(r=>chrome.once('exit',r));chrome.kill();await closed;}
 await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 if(qa){
  check(await admin.from('users').update({pseudo:`deleted_${qa.id.slice(0,8)}`,prenom:null,nom:null,email:null,telephone:null,whatsapp:null,facebook:null,contact_prefere:null,club:null,club_id:null,ancre_geo:null,code_postal:null,commune:null,latitude:null,longitude:null,numero_licence:null,avatar_url:null,avatar_source:null,is_deleted:true,deleted_at:new Date().toISOString()}).eq('id',qa.id));
  check(await admin.auth.admin.updateUserById(qa.id,{ban_duration:'876000h',email:`deleted+${qa.id}@openranking.invalid`,user_metadata:{}}));
  const rows=JSON.parse(await readFile('.tmp-accounts.json','utf8')).filter(x=>x.id!==qa.id);
  await writeFile('.tmp-accounts.json',JSON.stringify(rows,null,2)+'\n',{mode:0o600});
  console.log('Compte QA de cette exécution anonymisé et banni.');
 }
}
