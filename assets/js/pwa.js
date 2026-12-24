/* ===================== MobTV · instalação / PWA =====================
   Captura o evento beforeinstallprompt (precisa ser cedo, por isso initInstall()
   roda no topo do main.js) e expõe estado/ações para a área de configurações. */
'use strict';

let _deferred = null, _installed = false;

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); _deferred = e; });
  window.addEventListener('appinstalled', () => { _deferred = null; _installed = true; });
}

export function isInstalled() {
  return _installed
    || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)
    || navigator.standalone === true;            // iOS Safari
}

export function canInstall() { return !!_deferred; }

/* detecta a plataforma p/ o tutorial de instalação mostrar os passos certos */
export function platform() {
  const ua = navigator.userAgent || '';
  // iPadOS recente se identifica como Mac: distingue pelo touch
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export async function promptInstall() {
  if (!_deferred) return false;
  _deferred.prompt();
  let outcome = 'dismissed';
  try { ({ outcome } = await _deferred.userChoice); } catch {}
  if (outcome === 'accepted') _installed = true;
  _deferred = null;                              // o evento só pode ser usado uma vez
  return outcome === 'accepted';
}

/* limpa os caches do service worker (shell offline) — usado no "Atualizar" */
export async function clearCaches() {
  if (!('caches' in window)) return;
  try { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); } catch {}
}
