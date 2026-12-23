importScripts("stuur.js");
const VERSIE="jarvis-"+"23120004";
const BESTANDEN=["./","index.html","stuur.js","prive.js","vendor/three.min.js","manifest.webmanifest","icons/icon-192.png","icons/icon-512.png","icons/icon-180.png"];
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(VERSIE).then(c=>c.addAll(BESTANDEN)))});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==VERSIE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
// eerst het net (zodat een nieuwe versie meteen komt), zonder net de bewaarde versie
self.addEventListener("fetch",e=>{if(e.request.method!=="GET"||new URL(e.request.url).origin!==location.origin)return;e.respondWith(fetch(e.request).then(r=>{if(r.ok){const k=r.clone();caches.open(VERSIE).then(c=>c.put(e.request,k))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match("index.html"))))});
// video's versturen gaat hier verder als de app op de achtergrond staat of dicht is
self.addEventListener("sync",e=>{if(e.tag==="jarvis-stuur")e.waitUntil(Stuur.verwerk(true))});
