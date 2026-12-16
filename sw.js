const CACHE="body-rebuild-v6";
const FILES=["./","./index.html","./ex.json","./three.min.js","./measure.js","./body3d.js","./painpdf.js","./body.json","./body.bin","./skin-light.jpg","./skin-medium.jpg","./skin-dark.jpg","./manifest.json","./icon-192.png","./icon-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));self.clients.claim()});
self.addEventListener("fetch",e=>{if(e.request.method!=="GET")return;
  const u=new URL(e.request.url);
  if(u.origin===location.origin){ // app files: network first so updates arrive, cache when offline
    e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match("./index.html"))));
  }});
