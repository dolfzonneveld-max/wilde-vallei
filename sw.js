/* houdt de app op het apparaat, zodat hij ook zonder internet start. Een nieuwe versie wordt eerst helemaal binnengehaald en pas daarna gebruikt */
const V='7c1a38e251',SCHIL=["./","index.html","manifest.webmanifest","fonts/hanken-grotesk-latin-400-normal.woff2","fonts/hanken-grotesk-latin-600-normal.woff2","fonts/marcellus-latin-400-normal.woff2","lib/BufferGeometryUtils.js","lib/GLTFLoader.js","lib/SkeletonUtils.js","lib/fflate.js","lib/three.js","icoon-180.png","icoon-192.png","icoon-512.png","icoon-rond-512.png"],PK={"dal":"f9439417a4","deel":"cd7079606b","draak_fire":"a6e5d39f74","draak_forest":"77af412963","draak_ice":"d5ee9f2dbe","fries":"f83b627ff9","ijs":"d70f314e3c","jong_arabian":"c3dc7910cf","jong_fire":"471c3ce445","jong_forest":"d68d85bbe0","jong_friesian":"9ea25985b3","jong_ice":"df874e8bb0","jong_palomino":"d1f369b88b","kern":"7b70794fb0","palomino":"5455986cb1","ruimte":"0e32ecbeb1","ruiter_man":"5fd5b0aca7","ruiter_vrouw":"f5088066d5","start":"8e8202bda0","trop":"9316a375e2","vachten":"090646ac17","vuur":"b527570b2e","wolk":"1deecef377","zand":"586b4ca352"};
const kortNaam=r=>r.url.split('/pak/')[1]||'';
/* haalt een open pagina de bestanden zelf op, met voortgang in beeld? */
async function pagina(){const L=await clients.matchAll({includeUncontrolled:true,type:'window'});return(await Promise.all(L.map(c=>new Promise(ok=>{const m=new MessageChannel;m.port1.onmessage=()=>ok(1);setTimeout(()=>ok(0),1500);try{c.postMessage('wie',[m.port2])}catch(e){ok(0)}})))).some(x=>x)}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  /* bewaarde pakketten die nog niet in de nieuwe uitvoering binnen zijn: dan is de pagina nog bezig, die roept straks opnieuw */
  const p=await caches.open('wv-pak'),L=(await p.keys()).map(kortNaam),mist=Object.keys(PK).filter(n=>L.some(x=>x.startsWith(n+'.bin?'))&&!L.includes(n+'.bin?v='+PK[n]));
  if(mist.length&&await pagina())throw Error('de pagina haalt nog op');
  const c=await caches.open('wv-'+V);await c.addAll(SCHIL.map(u=>new Request(u,{cache:'reload'})));
  /* hoort het startbestand bij deze versie? anders straks opnieuw proberen */const t=await(await c.match('index.html')).text();for(const n in PK)if(!t.includes(PK[n])){await caches.delete('wv-'+V);throw Error('nog niet compleet: '+n)}
  /* een oudere app zonder voortgang: niet stil wachten, de nieuwe app haalt de rest zichtbaar op */
  if(mist.length&&Object.keys(PK).filter(n=>L.some(x=>x.startsWith(n+'.bin?'))).length>=Object.keys(PK).length-2)await c.put('alles.json',new Response('1'))})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('wv-')&&k!='wv-pak'&&k!='wv-'+V)await caches.delete(k);
  const p=await caches.open('wv-pak');for(const r of await p.keys()){const[n,v]=kortNaam(r).split('.bin?v=');if(PK[n]!=v)await p.delete(r)}await clients.claim()})()));
self.addEventListener('message',e=>{if(e.data=='nu')self.skipWaiting()});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!='GET'||u.origin!=location.origin||u.pathname.includes('/pak/')||!u.href.startsWith(self.registration.scope))return;
  e.respondWith((async()=>{const c=await caches.open('wv-'+V);return await c.match(e.request,{ignoreSearch:true})||(e.request.mode=='navigate'&&await c.match('index.html'))||fetch(e.request)})())});
