// Lexis App — service worker (iPhone web uygulaması).
// Yalnız uygulama kabuğunu (HTML/JS/CSS/simgeler) önbelleğe alır; ünite içeriği burada değil,
// lisanslı indirmeden sonra IndexedDB'de durur. Yeni sürüm arka planda iner, kullanıcı
// "Güncelleme Var"a dokununca devreye girer.
/* global __BUILD__, __FILES__ */
const BUILD = "0eb832f1c0c7";
const FILES = ["./","app.js","assets/logo.png","bridge.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","index.html","manifest.webmanifest","mobile.css","pwa.css","study.js","styles.css","transfer.js"];
const CACHE = 'lexis-shell-' + BUILD;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('lexis-shell-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, GitHub: ağdan
  if (/\/(version\.json|test-content\.json)$/.test(url.pathname)) return; // her zaman ağdan
  if (/\/dene(\/|$)/.test(url.pathname)) return; // ücretsiz deneme sayfası uygulamadan bağımsız
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      return (await cache.match('index.html')) || fetch(req);
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
