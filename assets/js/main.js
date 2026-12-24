/* ===================== MobTV · entry + router =====================
   Monta o shell (nav), roteia por hash e dá o boot.
   Este é o módulo de entrada (<script type="module" src="assets/js/main.js">). */
'use strict';
import { $, el, PLACE, getJSON } from './core.js';
import { I } from './icons.js';
import { viewHome, viewBrowse, viewCat, viewFavorites, viewSettings } from './pages.js';
import { syncCode, syncNow } from './store.js';
import { openSearch } from './search.js';
import { initInstall } from './pwa.js';

initInstall();                                   // captura o beforeinstallprompt cedo (antes do navegador disparar)

/* ---------- nav ---------- */
function updateNavScroll() { const n = document.querySelector('.nav'); if (n) n.classList.toggle('scrolled', window.scrollY > 10); }

// seção ativa a partir do hash (inclui as páginas de categoria #/cat/<tipo>/…)
function navKey(h) {
  if (h.startsWith('#/live') || h.startsWith('#/cat/live')) return '#/live';
  if (h.startsWith('#/movies') || h.startsWith('#/cat/movies')) return '#/movies';
  if (h.startsWith('#/series') || h.startsWith('#/cat/series')) return '#/series';
  if (h.startsWith('#/favorites')) return '#/favorites';
  if (h.startsWith('#/settings')) return '#/settings';
  return '#/';
}

function buildNav() {
  const nav = el('nav', 'nav');
  nav.innerHTML = `
    <a class="brand" href="#/" aria-label="MobTV início">
      <img src="${PLACE}" alt="" style="width:30px;height:30px;border-radius:8px" onerror="this.onerror=null;this.src='assets/logo-256.png'">
      <span><b>Mob</b>TV</span>
    </a>
    <div class="nav-links">
      <a href="#/" data-r="#/">Início</a>
      <a href="#/live" data-r="#/live">Ao Vivo</a>
      <a href="#/movies" data-r="#/movies">Filmes</a>
      <a href="#/series" data-r="#/series">Séries</a>
      <a href="#/favorites" data-r="#/favorites">Minha Lista</a>
      <a href="#/settings" data-r="#/settings">Config</a>
    </div>
    <div class="nav-spacer"></div>
    <button class="nav-btn" id="btn-search" aria-label="Buscar">${I.search}</button>`;
  const k = navKey(location.hash || '#/');
  nav.querySelectorAll('.nav-links a').forEach(a => {
    if (a.dataset.r === k) { a.classList.add('active'); a.setAttribute('aria-current', 'page'); }
  });
  nav.querySelector('#btn-search').onclick = openSearch;
  nav.classList.toggle('scrolled', window.scrollY > 10);
  return nav;
}

/* ---------- bottom tab bar (mobile) ---------- */
function buildTabbar() {
  const items = [
    ['#/', 'Início', I.home],
    ['#/live', 'Ao Vivo', I.tv],
    ['#/movies', 'Filmes', I.film],
    ['#/series', 'Séries', I.series],
    ['#/settings', 'Config', I.cog],
  ];
  const k = navKey(location.hash || '#/');
  const bar = el('nav', 'tabbar');
  bar.setAttribute('aria-label', 'Navegação');
  bar.innerHTML = items.map(([href, label, ic]) =>
    `<a href="${href}" class="${k === href ? 'on' : ''}"${k === href ? ' aria-current="page"' : ''} aria-label="${label}">${ic}<span>${label}</span></a>`).join('');
  return bar;
}

/* ---------- render (router) ---------- */
export async function render() {
  const app = $('#app');
  // stop any running hero timer
  app.querySelectorAll('.hero').forEach(h => h._stop?.());
  app.innerHTML = ''; window.scrollTo(0, 0);
  app.appendChild(buildNav());
  app.appendChild(buildTabbar());
  // cada tela monta no próprio container: se o usuário trocar de tela antes de os dados
  // chegarem, a tela antiga termina num container já descartado e não cai sobre a nova
  const view = el('div'); app.appendChild(view);
  const h = location.hash || '#/';
  const mcat = h.match(/^#\/cat\/(movies|series|live)\/(.+)$/);
  if (mcat) return viewCat(view, mcat[1], decodeURIComponent(mcat[2]));
  if (h === '#/live') return viewBrowse(view, 'live');
  if (h === '#/movies') return viewBrowse(view, 'movies');
  if (h === '#/series') return viewBrowse(view, 'series');
  if (h === '#/favorites') return viewFavorites(view);
  if (h === '#/settings') return viewSettings(view);
  return viewHome(view);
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
