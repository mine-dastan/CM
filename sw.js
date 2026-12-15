// Offline support for the honeymoon site.
// The page itself: network first (so updates show up), saved copy when offline.
// Photos, map tiles and fonts: saved the first time they load, then served from the phone.
const CORE = "jp-core-v1", RT = "jp-runtime-v1";
const CORE_FILES = ["./", "./index.html", "./manifest.json", "./apple-touch-icon.png", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CORE)
    .then(c => Promise.all(CORE_FILES.map(u => c.add(u).catch(() => {}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CORE && k !== RT).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const withTimeout = (p, ms) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error("timeout")), ms);
  p.then(r => { clearTimeout(t); res(r); }, err => { clearTimeout(t); rej(err); });
});

async function trim() {
  const c = await caches.open(RT), ks = await c.keys();
  for (let i = 0; i < ks.length - 900; i++) await c.delete(ks[i]);
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // weather and Wikipedia lookups are cached by the page itself
  if (url.hostname === "api.open-meteo.com" || url.hostname === "en.wikipedia.org") return;

  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(CORE);
      const nav = req.mode === "navigate";
      try {
        const r = await withTimeout(fetch(req), nav ? 6000 : 10000);
        if (r.ok) c.put(nav ? "./index.html" : req, r.clone());
        return r;
      } catch (err) {
        return (await c.match(req, { ignoreSearch: true }))
          || (nav ? await c.match("./index.html") : undefined)
          || Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(RT);
    const hit = await c.match(req.url);
    if (hit) return hit;
    let r;
    try { r = await fetch(req.url, { mode: "cors", credentials: "omit" }); }
    catch (err) { try { r = await fetch(req); } catch (e2) { return Response.error(); } }
    if (r && (r.ok || r.type === "opaque")) {
      c.put(req.url, r.clone()).then(() => { if (Math.random() < 0.05) trim(); }).catch(() => {});
    }
    return r;
  })());
});
