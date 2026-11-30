const CACHE = 'ultimate-tv-shell-v2.0-editorial-audit-001-release';
const SCOPE = new URL(self.registration.scope);
const SHELL = [
  './', './index.html', './style.css?v=2.0', './app-v1.8.js?v=2.0',
  './data.js', './research-export.js', './broadcast-engine.js', './programme-catalogue.js',
  './broadcast-ui.js', './schedule-audit.js', './station-ident.js', './ident-manifest.json', './approved-network.js', './programme-register.json', './network-catalogue.json', './master-programming.json', './manifest.webmanifest',
  './icon-192.png', './icon-512.png'
].map(path => new URL(path, SCOPE).href);
const urls = new Set(SHELL);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('ultimate-tv-shell-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin) return;
  const appNavigation = request.mode === 'navigate' &&
    (url.pathname === SCOPE.pathname || url.pathname === new URL('index.html', SCOPE).pathname);
  const soundtrack = /^audio\/(101|102|103|201|301|401|501)-(sting|loop|full)\.mp3$/.test(url.pathname.slice(SCOPE.pathname.length)) &&
    url.pathname.startsWith(SCOPE.pathname) && !request.headers.has('range');
  if (!appNavigation && !soundtrack && !urls.has(url.href)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(appNavigation ? SHELL[1] : request);
    if (url.href === new URL('network-catalogue.json', SCOPE).href) {
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) {
          await cache.put(request, response.clone());
          return response;
        }
      } catch {}
    }
    if (cached) return cached;
    const response = await fetch(request);
    if (soundtrack && response.ok) await cache.put(request, response.clone()).catch(() => {});
    return response;
  }));
});
