/* ===================== MobTV · núcleo =====================
   Constantes, helpers de DOM/dados e o proxy de mídia.
   Sem dependências de outros módulos (é a base de tudo). */
'use strict';

export const DATA = 'data/';

/* Proxy de mídia: Cloudflare Worker (a banda de vídeo fica FORA do Vercel).
   Toda mídia HLS e todo http:// é roteado por aqui — o Worker resolve
   http→https (mixed content), adiciona CORS e reescreve as playlists .m3u8.
   Para trocar o Worker, basta mudar PROXY_ORIGIN. */
export const APP_VERSION = '1.0.0';
export const PROXY_ORIGIN = 'https://mobtv-proxy.mobtvapp.workers.dev';
export const PROXY = PROXY_ORIGIN.replace(/\/+$/, '') + '/?url=';
export const PLACE = 'assets/logo-256.webp';      // logo da marca (5KB webp; fallback png no onerror)

/* ---------- helpers de DOM ---------- */
export const $  = (s, r = document) => r.querySelector(s);
export const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; };
export const enc = encodeURIComponent;
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const yearOf = s => { const m = String(s).match(/\b(19|20)\d{2}\b/); return m ? m[0] : ''; };
// nome p/ exibir: tira o ano e as etiquetas de versão ([L], [HDR]…), mas mantém parênteses e
// colchetes que são do título: "(Des)controle", "[REC]", "It [Parte 2]"
const TITLE_TAG = /[[{]\s*(?:l|leg|legendado|dub|dublado|mex|espanhol|esp|pt|pt-pt|usa|col|ven|lib|4k|hdr|hybrid|dv|lan[çc]amento|corte do diretor|vers[ãa]o estendida|preto e branco|op[çc][ãa]o 0?2|vhs special edition)\s*[\]}[]|\(\s*(?:dublado|legendado)\s*\)/gi;
export const cleanTitle = s => String(s).replace(TITLE_TAG, ' ').replace(/\(\s*(?:19|20)\d{2}\s*\)|\b(?:19|20)\d{2}\b/g,
    (y, at) => (at === 0 || +y > new Date().getFullYear() + 1) ? y : ' ')   // "1964 O Brasil…" e "Blade Runner 2049" são título
  .replace(/\s{2,}/g, ' ').replace(/^[\s\-–]+|[\s\-–]+$/g, '') || String(s);

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- dados (fetch com cache de promessa) ---------- */
const cache = new Map();
export async function getJSON(path) {
  if (cache.has(path)) return cache.get(path);
  const p = fetch(DATA + path).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .catch(e => { cache.delete(path); throw e; });
  cache.set(path, p);
  return p;
}
/* refaz o fetch ignorando qualquer cache (novidades sempre atuais) e atualiza o cache de sessão */
export async function refetchJSON(path) {
  const url = DATA + path + (path.includes('?') ? '&' : '?') + '_=' + Date.now();
  const data = await fetch(url, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  cache.set(path, Promise.resolve(data));   // getJSON seguinte já serve o conteúdo novo
  return data;
}

/* ---------- proxy de mídia / imagens ---------- */
export function proxify(url, forceHls) {
  if (!url) return url;
  const isHls = forceHls || /\.m3u8(\?|$)/i.test(url);
  if (isHls) return PROXY + enc(url);                 // HLS sempre via proxy (CORS + rewrite + http→https)
  if (/^http:\/\//i.test(url)) return PROXY + enc(url); // mixed content → proxy
  return url;                                          // https direto
}
/* imagens http (ex.: logos de canais) quebram numa página https; roteia pelo proxy.
   imagens https (ex.: pôsteres TMDB) vão direto. */
export function imgSrc(src) { return /^http:\/\//i.test(src) ? PROXY + enc(src) : src; }

/* ---------- toast ---------- */
export function toast(msg) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ---------- localStorage seguro ---------- */
export const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
