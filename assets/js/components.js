/* ===================== MobTV · componentes (card, trilho, hero) ===================== */
'use strict';
import { el, enc, escapeHtml, cleanTitle, yearOf, imgSrc, getJSON, debounce } from './core.js';
import { I } from './icons.js';
import { poster } from './ui.js';
import { fillEpgNow } from './epg.js';
import { isFav, toggleFav, conts } from './store.js';
import { playNow } from './player.js';
import { openMovie, openSerie } from './modals.js';

export const kindOf = t => t === 'movies' ? 'movie' : t === 'series' ? 'serie' : 'channel';

export async function loadCat(type, slug) {
  const items = await getJSON(type + '/' + slug + '.json');
  if (type === 'series') items.forEach(s => s.slug = slug);
  if (type === 'movies') items.forEach(m => m.slug = slug);
  return items;
}

/* ---------- Card ---------- */
export function card(item, kind) {
  // kind: 'movie' | 'serie' | 'channel'
  const c = el('div', 'card' + (kind === 'channel' ? ' chan' : ''));
  const title = item.t || item.name || '';
  const key = (kind[0]) + ':' + (item.slug || '') + ':' + title;
  const p = poster(item.l, title);
  if (kind === 'channel') p.insertAdjacentHTML('beforeend', `<span class="live-tag"><i></i>AO VIVO</span>`);
  else {
    const y = yearOf(title);
    if (y) p.insertAdjacentHTML('beforeend', `<span class="badge-tl">${y}</span>`);
    if (item.r) p.insertAdjacentHTML('beforeend', `<span class="rating-pill">★ ${item.r}</span>`);
  }
  p.insertAdjacentHTML('beforeend', `<div class="ov"></div><div class="play">${I.play}</div>`);
  const fav = el('button', 'fav-dot' + (isFav(key) ? ' on' : ''), I.heart);
  fav.onclick = e => { e.stopPropagation(); const on = toggleFav({ ...item, kind, key, t: title }); fav.classList.toggle('on', on); };
  p.appendChild(fav);
  c.appendChild(p);
  if (kind !== 'channel') {
    c.appendChild(el('div', 'card-t', escapeHtml(cleanTitle(title))));
  } else {
    c.appendChild(el('div', 'card-t', escapeHtml(title)));
    const ne = el('div', 'card-epg'); c.appendChild(ne); fillEpgNow(ne, title);
  }
  c.onclick = () => {
    if (kind === 'channel') playNow({ title, sub: item.group || 'Ao vivo', url: item.u, type: 'live', key, poster: item.l });
    else if (kind === 'movie') openMovie(item);
    else openSerie(item);
  };
  return c;
}

/* ---------- Card "continuar assistindo" (com barra de progresso) ---------- */
export function contCard(it) {
  const kind = it.type === 'live' ? 'channel' : it.type === 'serie' ? 'serie' : 'movie';
  const c = card({ t: it.title, l: it.poster, u: it.url, slug: it.slug }, kind === 'channel' ? 'channel' : 'movie');
  const pct = it.dur ? Math.max(4, Math.min(100, (it.pos / it.dur) * 100)) : 0;
  const bar = el('div', 'cont-prog'); bar.innerHTML = `<i style="width:${pct.toFixed(1)}%"></i>`;
  c.querySelector('.poster').appendChild(bar);
  c.onclick = () => playNow({ ...it, key: it.key });   // retoma de onde parou (contPos)
  return c;
}

/* ---------- Rail (trilho horizontal) ---------- */
function railOf(cards) {
  const wrap = el('div', 'rail-wrap');
  const r = el('div', 'rail');
  cards.forEach(c => r.appendChild(c));
  const la = el('button', 'rail-arrow l', `<span>${I.chevL}</span>`);
  const ra = el('button', 'rail-arrow r', `<span>${I.chevR}</span>`);
  const upd = () => {
    la.toggleAttribute('disabled', r.scrollLeft < 8);
    ra.toggleAttribute('disabled', r.scrollLeft + r.clientWidth > r.scrollWidth - 8);
  };
  la.onclick = () => r.scrollBy({ left: -r.clientWidth * .8, behavior: 'smooth' });
  ra.onclick = () => r.scrollBy({ left: r.clientWidth * .8, behavior: 'smooth' });
  r.addEventListener('scroll', debounce(upd, 80), { passive: true });
  wrap.append(la, r, ra); setTimeout(upd, 60);
  return wrap;
}
export function rail(items, kind) { return railOf(items.map(it => card(it, kind))); }

/* Trilha "Continuar assistindo" — reaproveitada na Home e na Minha Lista.
   Retorna o .row pronto, ou null quando não há nada para retomar. */
export function continueRow() {
  const list = conts();
  if (!list.length) return null;
  const row = el('div', 'row');
  row.innerHTML = `<div class="row-head"><h2>Continuar assistindo</h2></div>`;
  row.appendChild(railOf(list.map(contCard)));
  return row;
}
export function rowBlock(label, items, kind, moreHash) {
  const row = el('div', 'row');
  const head = el('div', 'row-head');
  head.innerHTML = `<h2>${escapeHtml(label)}</h2>`;
  if (moreHash) {
    const a = el('a', 'more', `Ver tudo ${I.chevR}`); a.href = moreHash; head.appendChild(a);
  }
  row.appendChild(head); row.appendChild(rail(items, kind));
  return row;
}

/* ---------- Hero (carrossel de destaque) ---------- */
export function hero(items) {
  const h = el('section', 'hero');
  let idx = 0;
  const bg = el('div', 'hero-art');
  const bgWrap = el('div', 'hero-bg'); bgWrap.appendChild(bg);
  const c = el('div', 'hero-c');
  const dots = el('div', 'hero-dots');
  h.append(bgWrap, c, dots);
  function show(i, dir) {
    idx = (i + items.length) % items.length;
    const it = items[idx];
    const bgUrl = it.b || it.l;
    const img = bgUrl ? `<img src="${imgSrc(bgUrl)}" alt="" onerror="this.style.visibility='hidden'">` : '';
    bg.innerHTML = img;
    const y = yearOf(it.t);
    const synopsis = it.o ? escapeHtml(it.o)
      : 'Assista agora em alta qualidade, direto no seu navegador. Milhares de filmes, séries e canais ao vivo no MobTV.';
    c.innerHTML = `
      <div class="hero-badge"><i></i> Em destaque no MobTV</div>
      <h1>${escapeHtml(cleanTitle(it.t))}</h1>
      <div class="hero-meta">
        ${it.r ? `<span class="chip star">★ ${it.r}</span>` : `<span class="chip star">★ Destaque</span>`}
        ${y ? `<span class="chip">${y}</span>` : ''}
        <span class="chip">Filme</span><span class="chip">HD</span>
      </div>
      <p>${synopsis}</p>
      <div class="hero-actions">
        <button class="btn btn-primary" id="h-play">${I.play} Assistir</button>
        <button class="btn btn-ghost" id="h-info">${I.info} Detalhes</button>
      </div>`;
    // fix: a chave casa com a do card do filme ('m:'+slug+':'+título), pra favorito/continuar baterem
    c.querySelector('#h-play').onclick = () => playNow({ title: it.t, sub: 'Filme', url: it.u, type: 'movie', key: 'm:' + (it.slug || '') + ':' + it.t, poster: it.l });
    c.querySelector('#h-info').onclick = () => openMovie(it);
    dots.querySelectorAll('button').forEach((b, bi) => b.classList.toggle('on', bi === idx));
    // animação: desliza pro lado (dir>0 próximo, dir<0 anterior)
    if (dir) {
      c.style.transition = 'none'; c.style.transform = '';
      c.style.animation = 'none'; bg.style.animation = 'none';
      void c.offsetWidth;                                    // reflow p/ reiniciar a animação
      c.style.animation = `heroIn${dir > 0 ? 'R' : 'L'} .45s cubic-bezier(.22,.61,.36,1)`;
      bg.style.animation = 'heroFade .6s ease';
    }
  }
  // bolinhas: navegação manual
  items.forEach((_, i) => { const b = el('button'); b.setAttribute('aria-label', 'Slide ' + (i + 1)); b.onclick = () => go(i); dots.appendChild(b); });

  // autoplay (corrigido: reprograma a cada avanço) + navegação
  let timer;
  const rearm = () => { clearTimeout(timer); timer = setTimeout(() => go(idx + 1, 1), 7000); };
  function go(i, dir) { show(i, dir != null ? dir : (i === idx ? 0 : 1)); rearm(); }

  // arrastar / deslizar — mouse e toque via Pointer Events
  let sx = 0, sy = 0, dragging = false;
  h.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a')) return;               // não arrasta a partir de botões/dots
    dragging = true; sx = e.clientX; sy = e.clientY; clearTimeout(timer);
  });
  h.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    c.style.transition = 'none'; c.style.transform = `translateX(${(e.clientX - sx) * 0.3}px)`;
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    const dx = (e.clientX ?? sx) - sx, dy = (e.clientY ?? sy) - sy;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { c.style.transition = 'none'; c.style.transform = ''; go(idx + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); }
    else { c.style.transition = 'transform .25s ease'; c.style.transform = ''; rearm(); }
  };
  h.addEventListener('pointerup', endDrag);
  h.addEventListener('pointercancel', endDrag);
  h.addEventListener('pointerleave', endDrag);

  show(0); rearm();
  h._stop = () => clearTimeout(timer);
  return h;
}
