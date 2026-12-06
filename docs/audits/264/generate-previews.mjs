/** Captures locales sans authentification ni envoi de formulaire.
 * L'après est une proposition appliquée au DOM isolé, jamais au code produit.
 * Prérequis : préprod sur localhost:3000 et Google Chrome installé.
 */
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const out=dirname(fileURLToPath(import.meta.url));
const profile=await mkdtemp(join(tmpdir(),'openranking-audit-'));
const chrome=spawn('/usr/bin/google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
let socket;
try {
 const endpoint=await new Promise((resolve,reject)=>{
  let log=''; const timeout=setTimeout(()=>reject(new Error('Chrome non disponible')),15000);
  chrome.stderr.on('data',chunk=>{log+=chunk;const match=log.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timeout);resolve(match[1]);}});
  chrome.on('error',reject);
 });
 const targets=await (await fetch(new URL('/json/list',endpoint.replace('ws:','http:')))).json();
 socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
 let seq=0; const pending=new Map();
 socket.onmessage=event=>{const message=JSON.parse(event.data);const p=pending.get(message.id);if(p){pending.delete(message.id);message.error?p.reject(new Error(JSON.stringify(message.error))):p.resolve(message.result);}};
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 await cdp('Page.enable');
 await mkdir(out,{recursive:true});
 for (const [view,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await cdp('Page.navigate',{url:'http://localhost:3000/signup'});
  for(let i=0;i<100;i++){try{if(await evaluate('document.querySelector(".auth-page button[type=submit]") !== null'))break;}catch{}await new Promise(r=>setTimeout(r,200));}
  await evaluate('document.fonts.ready');
  await new Promise(r=>setTimeout(r,500));
  // Enlever uniquement les outils de développement hors produit.
  await evaluate('document.querySelector("nextjs-portal")?.remove()');
  const rect=await evaluate(`(()=>{const r=document.querySelector('.auth-page').getBoundingClientRect();return {x:Math.max(0,r.x-16),y:r.y+scrollY-16,width:Math.min(innerWidth,r.width+32),height:r.height+32,scale:1}})()`);
  const capture=async (name,clip)=>{const r=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip});await writeFile(join(out,name),Buffer.from(r.data,'base64'));};
  await capture(`${view}-avant.png`,rect);
  await evaluate(`(()=>{
   document.querySelectorAll('.auth-page [style*="--text-3"]').forEach(el=>el.style.setProperty('color','var(--text-2)','important'));
   const b=document.querySelector('.auth-page button[type=submit]');b.className='cta cta--accent';
  })()`);
  await capture(`${view}-apres-propose.png`,rect);
  // État désactivé : simulation DOM, aucune requête d'inscription n'est émise.
  await evaluate(`(()=>{const b=document.querySelector('.auth-page button[type=submit]');b.disabled=true;b.className='btn-primary';})()`);
  const buttonRect=await evaluate(`(()=>{const r=document.querySelector('.auth-page button[type=submit]').getBoundingClientRect();return {x:Math.max(0,r.x-16),y:r.y+scrollY-16,width:Math.min(innerWidth,r.width+32),height:r.height+32,scale:1}})()`);
  await capture(`${view}-inactif-avant.png`,buttonRect);
  await evaluate(`document.querySelector('.auth-page button[type=submit]').className='cta cta--accent'`);
  await capture(`${view}-inactif-apres-propose.png`,buttonRect);
 }
 console.log('8 captures générées : état actuel et proposition, ordinateur et mobile.');
} finally {socket?.close();chrome.kill();await new Promise(r=>chrome.once('exit',r));await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
