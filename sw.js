const CACHE='tt-beauty-v42',FILES=['./','index.html','booking-date.js?v=1','booking-date.css?v=1','premium-motion.css?v=1','auth-portal-3d.css?v=1','admin-noir.css?v=1','admin-noir.js?v=2','assets/fonts/cormorant-noir.woff','styles.css?v=22','language.css?v=19','glass.css?v=21','logo-refresh.css?v=1','i18n.js?v=21','account.js?v=24','pdf-export.js?v=20','admin-mfa.js?v=1','admin-mfa.css?v=1','app.js?v=27','admin-push.js?v=1','install.js?v=19','password-recovery.js?v=24','admin-login.css?v=2','client-login.css?v=1','admin-delete.js?v=22','wow-suite.css?v=2','wow-suite.js?v=4','tt-beauty-logo.webp?v=4','manifest.webmanifest?v=4','icon.svg','icon-180.png?v=4','icon-192.png?v=4','icon-512.png?v=4'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(Promise.all([caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))),self.clients.claim()])));
const PUBLIC_ASSETS=new Set(FILES.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
  if(e.request.mode==='navigate'){
    e.respondWith(fetch(e.request).catch(()=>caches.match(new URL('index.html',self.registration.scope).href)));
    return;
  }
  // Only immutable, explicitly listed public assets are cached; never API/technical files.
  if(!PUBLIC_ASSETS.has(e.request.url))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(e.request,copy)))}return r}).catch(()=>caches.match(e.request)));
});

self.addEventListener('push',event=>{
  let type;
  try { type=event.data?.json()?.type; } catch {}
  if(type!=='telegram-review'&&type!=='review-test') return;
  event.waitUntil(self.registration.showNotification('TT Beauty Lounge',{
    body:type==='review-test'?'Notificare de test. Atinge pentru a deschide recenziile.':'Ai o recenzie nouă din Telegram, în așteptare.',
    icon:'./icon-192.png?v=4',tag:type==='review-test'?'tt-review-test':'tt-new-reviews',data:{view:'reviews'}
  }));
});
self.addEventListener('notificationclick',event=>{
  if(event.notification.data?.view!=='reviews')return;
  event.notification.close();
  const url=new URL('./#reviews',self.registration.scope).href;
  event.waitUntil((async()=>{
    const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const client=pages.find(page=>page.url===url)||pages.find(page=>page.url===self.registration.scope);
    if(client){
      try {
        const target=client.url===url?client:await client.navigate(url);
        if(target){target.postMessage({type:'TT_OPEN_REVIEWS'});return await target.focus();}
      }catch{}
    }
    return self.clients.openWindow(url);
  })());
});

