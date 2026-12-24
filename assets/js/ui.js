/* ===================== MobTV · peças de UI reutilizáveis ===================== */
'use strict';
import { el, escapeHtml, cleanTitle, imgSrc } from './core.js';
import { I } from './icons.js';

/* imagem com fallback gracioso (placeholder com o título) */
export function poster(src, title, cls) {
  const wrap = el('div', 'poster');
  if (src) {
    const img = el('img'); img.loading = 'lazy'; img.decoding = 'async'; img.alt = title || '';
    img.src = imgSrc(src);
    // prepend: o nome entra por baixo do selo e do ♥ (por cima, ele cobria os dois e roubava o toque)
    img.onerror = () => { img.remove(); wrap.prepend(el('div', 'ph', escapeHtml(cleanTitle(title)))); };
    wrap.appendChild(img);
  } else {
    wrap.appendChild(el('div', 'ph', escapeHtml(cleanTitle(title))));
  }
  return wrap;
}

/* skeletons de carregamento */
export function skRail() {
  const w = el('div', 'rail-wrap'); const r = el('div', 'rail');
  for (let i = 0; i < 7; i++) { const s = el('div', 'sk-card'); s.innerHTML = `<div class="poster sk"></div><div class="sk sk-line" style="width:80%"></div>`; r.appendChild(s); }
  w.appendChild(r); return w;
}
export function skGrid(n, chan) {
  const g = el('div', 'grid' + (chan ? ' chan' : '') + ' sk-grid');
  for (let i = 0; i < (n || 18); i++) { const s = el('div', 'sk-card'); s.innerHTML = `<div class="poster sk"></div><div class="sk sk-line" style="width:75%"></div>`; g.appendChild(s); }
  return g;
}

export function prettyLabel(l) {
  return String(l).replace(/[⭐✨⚽|=:]/g, ' ').replace(/\s{2,}/g, ' ').trim()
    .toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

export function errorBox(msg) { return emptyBox('Ops', msg); }
export function emptyBox(t, s) {
  const e = el('div', 'empty');
  e.innerHTML = `${I.tv}<h3 style="font-family:Sora,sans-serif;margin:0 0 6px">${escapeHtml(t)}</h3><p>${escapeHtml(s || '')}</p>`;
  return e;
}
export function footer() {
  const f = el('footer', 'foot');
  f.innerHTML = `<div><b>MobTV</b> · seu cinema e TV ao vivo</div><div>© ${new Date().getFullYear()} MobTV</div>`;
  return f;
}
