// Service worker: la app abre sin conexión y se actualiza sola cuando hay internet.
// Sube el número de versión cuando cambies archivos.
const V = 'cuentas-casa-v3';
const FONTS = 'cuentas-casa-fonts';
const SHELL = ['./', './index.html', './app.js', './sync.js', './supabase-config.js', './vendor/supabase.js',
  './manifest.webmanifest', './icons/cc-192.png', './icons/cc-512.png', './icons/cc-apple-180.png', './icons/cc-logo.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // Solo borra cachés de esta app (Menú de Casa RV vive en el mismo dominio y tiene las suyas)
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('cuentas-casa-') && k !== V && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Con internet: primero la red (siempre la versión más nueva); sin internet: la copia guardada.
async function networkFirst(req) {
  const c = await caches.open(V);
  try {
    let fresh;
    try { fresh = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(req, { cache: 'no-cache' }); }
    catch (e) { fresh = req; }
    const res = await Promise.race([fetch(fresh), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]);
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch (e) {
    return (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? c.match('./index.html') : Response.error());
  }
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    e.respondWith(networkFirst(r));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(r);
      if (hit) return hit;
      const res = await fetch(r);
      c.put(r, res.clone());
      return res;
    }));
  }
  // Supabase va directo a la red: la app guarda su propia copia y cola de cambios.
});
