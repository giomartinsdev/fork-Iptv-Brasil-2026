/* ===================== MobTV · busca =====================
   1) tenta /api/search (não baixa o índice de ~2 MB no cliente);
   2) fallback: índice estático search.json (só baixa se a API falhar). */
'use strict';
import { el, escapeHtml, getJSON, debounce, toast } from './core.js';
import { I } from './icons.js';
import { card, loadCat } from './components.js';
import { openMovie, openSerie } from './modals.js';
import { playNow } from './player.js';

let searchBox = null, SEARCH_IDX = null;

export function openSearch() {
  if (!searchBox) buildSearch();
  searchBox.classList.add('open'); document.body.classList.add('no-scroll');
  setTimeout(() => searchBox.querySelector('input').focus(), 60);
}

function buildSearch() {
  searchBox = el('div', 'search');
  searchBox.setAttribute('role', 'dialog'); searchBox.setAttribute('aria-label', 'Buscar no catálogo');
  searchBox.innerHTML = `
    <div class="search-top">${I.search.replace('<svg', '<svg class="ic"')}
      <input type="search" placeholder="Buscar filmes, séries, canais…" autocomplete="off" spellcheck="false">
      <button class="search-close">${I.x}</button>
    </div>
    <div class="search-body"></div>`;
  document.body.appendChild(searchBox);
  const input = searchBox.querySelector('input');
  const body = searchBox.querySelector('.search-body');
  const hint = `<div class="search-empty">${I.search}<p>Busque em todo o catálogo do MobTV<span>filmes, séries e canais ao vivo</span></p></div>`;
  body.innerHTML = hint;
  const close = () => {
    searchBox.classList.remove('open'); document.body.classList.remove('no-scroll');
    input.value = ''; body.innerHTML = hint;
  };
  searchBox.querySelector('.search-close').onclick = close;
  searchBox.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const normStr = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function renderHits(hits, q) {
    if (!hits || !hits.length) {
      body.innerHTML = `<div class="search-empty">${I.search}<p>Nada encontrado para “${escapeHtml(q)}”<span>tente outro termo</span></p></div>`; return;
    }
    const grid = el('div', 'grid'); body.innerHTML = '';
    body.appendChild(el('div', 'search-count', `${hits.length} resultado${hits.length === 1 ? '' : 's'}`));
    body.appendChild(grid);
    hits.forEach(([t, type, slug]) => {
      const kind = type === 'm' ? 'movie' : type === 's' ? 'serie' : 'channel';
      const c = card({ t, l: '', slug }, kind);
      c.onclick = async () => {
        close();
        const tdir = type === 'm' ? 'movies' : type === 's' ? 'series' : 'live';
        try {
          const items = await loadCat(tdir, slug);
          const found = items.find(x => (x.t || x.name) === t) || items[0];
          if (kind === 'channel') playNow({ title: t, sub: 'Ao vivo', url: found.u, type: 'live', key: 'l:' + slug + ':' + t, poster: found.l });
          else if (kind === 'movie') openMovie(found);
          else openSerie(found);
        } catch { toast('Não foi possível abrir este título.'); }
      };
      grid.appendChild(c);
    });
  }
  const run = debounce(async q => {
    q = q.trim();
    if (q.length < 2) { body.innerHTML = hint; return; }
    body.innerHTML = `<div class="search-hint">Buscando…</div>`;
    // 1) busca no servidor
    try {
      const r = await fetch('/api/search?q=' + encodeURIComponent(q));
      if (r.ok) { renderHits(await r.json(), q); return; }
    } catch {}
    // 2) fallback: índice estático
    try { SEARCH_IDX = SEARCH_IDX || await getJSON('search.json'); }
    catch { body.innerHTML = `<div class="search-hint">Índice de busca indisponível.</div>`; return; }
    const qq = normStr(q);
    const hits = [];
    for (let i = 0; i < SEARCH_IDX.length && hits.length < 60; i++) {
      if (normStr(SEARCH_IDX[i][0]).includes(qq)) hits.push(SEARCH_IDX[i]);
    }
    renderHits(hits, q);
  }, 220);
  input.addEventListener('input', e => run(e.target.value));
}
