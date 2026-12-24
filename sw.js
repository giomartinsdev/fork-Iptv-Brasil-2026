/* MobTV · service worker — habilita "instalar na tela inicial" (PWA).
   Estratégia NETWORK-FIRST: online sempre busca a versão fresca (nunca serve
   JS/CSS velho), e só cai no cache quando está offline. Mídia e CDNs (outra
   origem) passam direto, sem interferência. */
'use strict';
const CACHE = 'mobtv-shell-v3';
const SHELL = ['/', '/assets/logo-256.webp', '/assets/styles.css', '/assets/js/main.js'];

self.addEventListener('install', (e) => {
  // best-effort: se algum recurso falhar, não aborta a instalação
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;   // CDNs/mídia: sem interferência

  e.respondWith(
    fetch(req)
      .then((res) => {
        // guarda uma cópia fresca para servir offline depois
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/') : undefined))
      )
  );
});
