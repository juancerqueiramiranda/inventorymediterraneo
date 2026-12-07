// Guarda os arquivos do próprio site para abrir rápido e funcionar como aplicativo.
// Os dados do inventário NÃO ficam guardados aqui: vêm sempre do Firebase.
const CACHE = 'inventario-v47';
const SHELL = [
  './',
  './index.html',
  './css/app.css',
  './js/app.js',
  './js/theme.js',
  './js/ui.js',
  './js/config.js',
  './js/firebase.js',
  './js/dev.js',
  './manifest.webmanifest',
  './assets/logo.svg',
  './assets/logo-login.svg',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Rede primeiro (pega sempre a versão nova); usa o cache só se estiver sem internet.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
  );
});
