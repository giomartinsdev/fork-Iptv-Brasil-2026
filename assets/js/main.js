/* ===================== MobTV · entry + router =====================
   Monta o shell (nav), roteia por hash e dá o boot.
   Este é o módulo de entrada (<script type="module" src="assets/js/main.js">). */
'use strict';
import { $, el, PLACE, getJSON } from './core.js';
import { I } from './icons.js';
import { viewHome, viewBrowse, viewCat, viewFavorites } from './pages.js';
import { syncCode, syncNow } from './store.js';
import { openSearch } from './search.js';

/* ---------- nav ---------- */
function updateNavScroll() { const n = document.querySelector('.nav'); if (n) n.classList.toggle('scrolled', window.scrollY > 10); }

function buildNav() {
  const nav = el('nav', 'nav');
  nav.innerHTML = `
    <a class="brand" href="#/" aria-label="MobTV início">
      <img src="${PLACE}" alt="" style="width:30px;height:30px;border-radius:8px" onerror="this.style.display='none'">
      <span><b>Mob</b>TV</span>
    </a>
    <div class="nav-links">
      <a href="#/" data-r="#/">Início</a>
      <a href="#/live" data-r="#/live">Ao Vivo</a>
      <a href="#/movies" data-r="#/movies">Filmes</a>
      <a href="#/series" data-r="#/series">Séries</a>
      <a href="#/favorites" data-r="#/favorites">Minha Lista</a>
    </div>
    <div class="nav-spacer"></div>
    <button class="nav-btn" id="btn-search" aria-label="Buscar">${I.search}</button>`;
  const h = location.hash || '#/';
  nav.querySelectorAll('.nav-links a').forEach(a => {
    if (a.dataset.r === (h.startsWith('#/cat') ? '' : h)) a.classList.add('active');
  });
  nav.querySelector('#btn-search').onclick = openSearch;
  nav.classList.toggle('scrolled', window.scrollY > 10);
  return nav;
}

/* ---------- render (router) ---------- */
export async function render() {
  const app = $('#app');
  // stop any running hero timer
  app.querySelectorAll('.hero').forEach(h => h._stop?.());
  app.innerHTML = ''; window.scrollTo(0, 0);
  app.appendChild(buildNav());
  const h = location.hash || '#/';
  const mcat = h.match(/^#\/cat\/(movies|series|live)\/(.+)$/);
  if (mcat) return viewCat(app, mcat[1], decodeURIComponent(mcat[2]));
  if (h === '#/live') return viewBrowse(app, 'live');
  if (h === '#/movies') return viewBrowse(app, 'movies');
  if (h === '#/series') return viewBrowse(app, 'series');
  if (h === '#/favorites') return viewFavorites(app);
  return viewHome(app);
}

window.addEventListener('hashchange', render);
window.addEventListener('scroll', updateNavScroll, { passive: true });

/* ---------- boot ---------- */
async function boot() {
  try { await getJSON('home.json'); } catch {}   // aquece o cache cedo
  $('#app').hidden = false;
  await render();
  // esconde o splash
  const sp = $('#splash');
  if (sp) setTimeout(() => { sp.classList.add('hide'); setTimeout(() => sp.remove(), 650); }, 900);
  // puxa a lista mais recente ao abrir e ao voltar para a aba
  if (syncCode()) syncNow();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && syncCode()) syncNow(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
