// Service worker: guarda la app para que funcione sin internet,
// las partes del mapa que ya se vieron y las tarjetas de territorio abiertas.
// Cambia VERSION cada vez que publiques cambios en la app.

const VERSION = 'v28';
const SHELL_CACHE = `shell-${VERSION}`;
const TILE_CACHE = 'tiles-v1';
const MAX_TILES = 3000;
// Mismo nombre que TARJETAS_CACHE en js/territorios-data.js. Súbelo si cambian las imágenes de terr/.
const TARJETAS_CACHE = 'tarjetas-v1';
const SHARE_INBOX = 'share-inbox';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/data.js',
  './js/gps.js',
  './js/visitas.js',
  './js/casas.js',
  './js/db.js',
  './js/map.js',
  './js/perimetros.js',
  './js/perimetros-data.js',
  './js/territorios.js',
  './js/territorios-data.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './vendor/qrcode/qrcode.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => (k.startsWith('shell-') && k !== SHELL_CACHE)
        || (k.startsWith('tarjetas-') && k !== TARJETAS_CACHE))
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Android: archivo compartido desde WhatsApp (u otra app) hacia la app instalada.
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  if (url.hostname === 'tile.openstreetmap.org') {
    event.respondWith(tile(req));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (url.pathname.includes('/terr/')) {
    event.respondWith(tarjeta(req));
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html', { cacheName: SHELL_CACHE }).then((r) => r || fetch(req)),
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true, cacheName: SHELL_CACHE }).then((r) => r || fetch(req)),
  );
});

// Guarda los archivos recibidos para que la app los importe al abrirse.
async function receiveShare(req) {
  const back = new URL('./?compartido=1', self.registration.scope).href;
  try {
    const form = await req.formData();
    const files = form.getAll('file').filter((f) => typeof f !== 'string');
    const inbox = await caches.open(SHARE_INBOX);
    for (const key of await inbox.keys()) await inbox.delete(key);
    let i = 0;
    for (const file of files) {
      await inbox.put(new URL(`./__compartido/${i++}`, self.registration.scope).href, new Response(file, {
        headers: { 'Content-Type': 'text/plain', 'X-Filename': encodeURIComponent(file.name || 'archivo.txt') },
      }));
    }
  } catch (e) {
    // Si algo falla, la app se abre igual y avisa que no recibió archivos.
  }
  return Response.redirect(back, 303);
}

// Tarjetas de territorio: se guardan la primera vez que se abren.
async function tarjeta(req) {
  const cache = await caches.open(TARJETAS_CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch {
    return new Response('', { status: 504, statusText: 'Sin conexión' });
  }
}

let tilePuts = 0;

async function tile(req) {
  const cache = await caches.open(TILE_CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok && res.type !== 'opaque') {
      await cache.put(req, res.clone());
      if (++tilePuts % 100 === 0) trimTiles(cache);
    }
    return res;
  } catch {
    return new Response('', { status: 504, statusText: 'Sin conexión' });
  }
}

async function trimTiles(cache) {
  const keys = await cache.keys();
  const extra = keys.length - MAX_TILES;
  for (let i = 0; i < extra; i++) await cache.delete(keys[i]);
}
