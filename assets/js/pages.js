/* ===================== MobTV · páginas (home, browse, categoria, favoritos) ===================== */
'use strict';
import { el, escapeHtml, getJSON, refetchJSON, yearOf, toast, APP_VERSION } from './core.js';
import { I } from './icons.js';
import { skRail, skGrid, prettyLabel, errorBox, emptyBox, footer } from './ui.js';
import { card, rail, rowBlock, hero, kindOf, loadCat, continueRow } from './components.js';
import { whenVisible } from './observe.js';
import { favs, conts, syncCode, newCode, fmtCode, syncNow, syncOff, setAcctCode, clearConts, clearFavs } from './store.js';
import { isInstalled, canInstall, promptInstall, clearCaches, platform } from './pwa.js';
import { modalShell } from './modals.js';
import { render } from './main.js';

// caches de catálogo/home (evitam re-await; o getJSON já tem cache de rede)
let CATALOG = null, HOME = null;

/* ---- atualização automática da home (hero/novidades + Lançamentos) ----
   O catálogo é reconstruído no servidor (health-check semanal) e o EPG a cada 6h.
   Aqui revalidamos o home.json em 2º plano e, se mudou, re-renderizamos a home. */
let HOME_STR = null, _homeReval = 0;
async function revalidateHome() {
  let fresh;
  try { fresh = await refetchJSON('home.json'); } catch { return; }
  const s = JSON.stringify(fresh);
  if (s === HOME_STR) return;                 // nada novo
  HOME = fresh; HOME_STR = s;
  // na home e perto do topo: aplica agora; se rolado, HOME já atualizou p/ a próxima visita
  if ((location.hash || '#/') === '#/' && window.scrollY < 140) render();
}
function kickHomeRevalidate(force) {
  const now = Date.now();
  if (now - _homeReval < (force ? 15000 : 90000)) return;
  _homeReval = now; revalidateHome();
}
function _homeAutoUpdate() { if (!document.hidden && (location.hash || '#/') === '#/') kickHomeRevalidate(true); }
document.addEventListener('visibilitychange', _homeAutoUpdate);  // ao voltar p/ a aba
window.addEventListener('focus', _homeAutoUpdate);
setInterval(_homeAutoUpdate, 5 * 60 * 1000);                     // e periodicamente, com a home aberta

export async function viewHome(app) {
  const wrap = el('div');
  const rows = el('div', 'rows');
  // placeholder while home loads
  const skHero = el('section', 'hero'); skHero.innerHTML = `<div class="hero-bg"><div class="hero-art sk" style="width:100%;height:100%"></div></div>`;
  wrap.append(skHero, rows); app.appendChild(wrap);
  for (let i = 0; i < 3; i++) rows.appendChild((() => { const row = el('div', 'row'); row.innerHTML = `<div class="row-head"><div class="sk sk-line" style="width:180px;height:18px"></div></div>`; row.appendChild(skRail()); return row; })());

  let H;
  try { H = HOME || (HOME = await getJSON('home.json')); }
  catch { rows.innerHTML = ''; rows.appendChild(errorBox('Não foi possível carregar o catálogo.')); return; }
  HOME_STR = JSON.stringify(H);   // baseline p/ detectar novidades na revalidação

  wrap.innerHTML = '';
  if (H.hero?.length) wrap.appendChild(hero(H.hero));
  const rs = el('div', 'rows'); wrap.appendChild(rs);

  // Continuar assistindo (primeira linha — retenção): só aparece se houver histórico
  const cont = continueRow(); if (cont) rs.appendChild(cont);
  // Ao vivo agora (primeiro trilho de canais)
  if (H.rails_live?.[0]) rs.appendChild(rowBlock('Ao vivo agora', H.rails_live[0].items, 'channel', '#/live'));
  // Filmes
  (H.rails_movies || []).forEach(r => rs.appendChild(rowBlock(prettyLabel(r.label), r.items, 'movie', '#/cat/movies/' + r.slug)));
  // Séries
  (H.rails_series || []).forEach(r => rs.appendChild(rowBlock('Séries · ' + prettyLabel(r.label), r.items, 'serie', '#/cat/series/' + r.slug)));
  // Mais canais
  (H.rails_live || []).slice(1).forEach(r => rs.appendChild(rowBlock(prettyLabel(r.label), r.items, 'channel', '#/cat/live/' + r.slug)));

  wrap.appendChild(footer());
  kickHomeRevalidate();   // confere novidades em 2º plano (sem travar a tela)
}

/* ----- browse (lista de categorias de um tipo) ----- */
export async function viewBrowse(app, type) {
  const titles = { live: 'Ao Vivo', movies: 'Filmes', series: 'Séries' };
  const page = el('div', 'page');
  page.innerHTML = `<h1 class="page-h">${titles[type]}</h1><p class="page-sub">Carregando categorias…</p>`;
  app.appendChild(page);
  try { CATALOG = CATALOG || await getJSON('catalog.json'); } catch { page.appendChild(errorBox('Falha ao carregar.')); return; }
  const cats = CATALOG[type] || [];
  page.querySelector('.page-sub').textContent = `${cats.length} categorias · ${cats.reduce((a, c) => a + c.count, 0).toLocaleString('pt-BR')} títulos`;
  // Seletor de países (só na aba Ao Vivo): cada país é uma categoria live _country_<cc>.
  if (type === 'live' && Array.isArray(CATALOG.countries) && CATALOG.countries.length) {
    const cbar = el('div', 'country-bar');
    cbar.innerHTML = '<span class="lbl">Escolha o país:</span>' +
      CATALOG.countries.map(c =>
        `<a href="#/cat/live/${c.slug}">${escapeHtml(c.label)} <span class="ct">${c.count}</span></a>`
      ).join('');
    page.appendChild(cbar);
  }
  for (const cat of cats) {
    const row = el('div', 'row');
    row.innerHTML = `<div class="row-head"><h2>${escapeHtml(prettyLabel(cat.label))}</h2><a class="more" href="#/cat/${type}/${cat.slug}">Ver tudo (${cat.count}) ${I.chevR}</a></div>`;
    const holder = el('div'); holder.appendChild(skRail()); row.appendChild(holder); page.appendChild(row);
    whenVisible(row, () => loadCat(type, cat.slug).then(items => {
      holder.innerHTML = '';
      holder.appendChild(rail(items.slice(0, 18), kindOf(type)));
    }).catch(() => holder.remove()));
  }
  app.appendChild(footer());
}

/* ----- grade de categoria (todos os itens, paginado) ----- */
export async function viewCat(app, type, slug) {
  CATALOG = CATALOG || await getJSON('catalog.json').catch(() => null);
  const meta = CATALOG?.[type]?.find(c => c.slug === slug) || CATALOG?.countries?.find(c => c.slug === slug);
  const page = el('div', 'page');
  page.innerHTML = `<h1 class="page-h">${escapeHtml(prettyLabel(meta?.label || slug))}</h1><p class="page-sub">Carregando…</p>`;
  const skeleton = skGrid(18, type === 'live');
  page.appendChild(skeleton);
  app.appendChild(page);
  let items;
  try { items = await loadCat(type, slug); } catch { skeleton.remove(); page.appendChild(errorBox('Categoria indisponível.')); return; }
  skeleton.remove();
  page.querySelector('.page-sub').textContent = `${items.length.toLocaleString('pt-BR')} títulos`;
  const kind = kindOf(type);

  let view = items.slice();
  const grid = el('div', 'grid' + (type === 'live' ? ' chan' : ''));
  const more = el('button', 'load-more', 'Carregar mais');
  let shown = 0; const STEP = 60;
  function paint() {
    view.slice(shown, shown + STEP).forEach(it => grid.appendChild(card(it, kind)));
    shown += STEP;
    more.style.display = shown >= view.length ? 'none' : 'block';
  }
  function repaint() { grid.innerHTML = ''; shown = 0; paint(); }

  // barra de filtros (ano/nota só fazem sentido pra filmes/séries)
  if (type !== 'live') {
    const years = [...new Set(items.map(it => yearOf(it.t)).filter(Boolean))].sort((a, b) => b - a);
    const bar = el('div', 'filterbar');
    bar.innerHTML = `
      <label>Ordenar
        <select id="f-sort">
          <option value="rel">Relevância</option>
          <option value="az">A–Z</option>
          <option value="year">Ano ↓</option>
          <option value="rating">Nota ↓</option>
        </select>
      </label>
      <label>Ano
        <select id="f-year"><option value="">Todos</option>${years.map(y => `<option>${y}</option>`).join('')}</select>
      </label>`;
    page.appendChild(bar);
    const apply = () => {
      const sort = bar.querySelector('#f-sort').value;
      const yr = bar.querySelector('#f-year').value;
      view = items.filter(it => !yr || yearOf(it.t) === yr);
      if (sort === 'az') view.sort((a, b) => (a.t || '').localeCompare(b.t || '', 'pt'));
      else if (sort === 'year') view.sort((a, b) => (yearOf(b.t) || '0').localeCompare(yearOf(a.t) || '0'));
      else if (sort === 'rating') view.sort((a, b) => (b.r || 0) - (a.r || 0));
      repaint();
    };
    bar.querySelector('#f-sort').onchange = apply;
    bar.querySelector('#f-year').onchange = apply;
  }
  page.appendChild(grid);
  page.appendChild(more); more.onclick = paint; paint();
  app.appendChild(footer());
}

/* ----- painel de sync (na Minha Lista) ----- */
export function syncPanel() {
  const box = el('div', 'sync-box');
  const code = syncCode();
  if (code) {
    box.innerHTML = `
      <div class="sync-main">
        <div class="sync-label">Sincronização ativa</div>
        <div class="sync-code" id="sy-code">${fmtCode(code)}</div>
        <div class="sync-hint">Digite este código em outro aparelho (nesta mesma tela) para ver a mesma lista.</div>
      </div>
      <div class="sync-btns">
        <button class="btn btn-ghost" id="sy-now">Sincronizar agora</button>
        <button class="btn btn-ghost" id="sy-copy">Copiar</button>
        <button class="btn btn-ghost" id="sy-out">Sair</button>
      </div>`;
    box.querySelector('#sy-now').onclick = () => syncNow({ loud: true });
    box.querySelector('#sy-copy').onclick = () => {
      (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject())
        .then(() => toast('Código copiado')).catch(() => toast(code));
    };
    box.querySelector('#sy-out').onclick = () => { setAcctCode(null); toast('Sincronização desativada'); render(); };
  } else {
    box.innerHTML = `
      <div class="sync-main">
        <div class="sync-label">Sincronizar entre aparelhos</div>
        <div class="sync-hint">Crie um código e use-o em outro aparelho para ter a mesma Minha Lista e Continuar assistindo — sem senha.</div>
        <form class="sync-join" id="sy-join">
          <input class="sync-input" id="sy-inp" placeholder="Já tem um código? cole aqui" autocomplete="off" autocapitalize="characters" spellcheck="false" />
          <button class="btn btn-ghost" type="submit">Entrar</button>
        </form>
      </div>
      <div class="sync-btns">
        <button class="btn btn-primary" id="sy-new">Criar código</button>
      </div>`;
    box.querySelector('#sy-new').onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      setAcctCode(newCode());
      const ok = await syncNow({ loud: true });
      if (!ok && syncOff()) setAcctCode(null);   // backend indisponível: não finge ter ativado
      render();
    };
    box.querySelector('#sy-join').onsubmit = async (e) => {
      e.preventDefault();
      const raw = box.querySelector('#sy-inp').value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      if (raw.length < 6) { toast('Código inválido'); return; }
      setAcctCode(raw);
      const ok = await syncNow({ loud: true });
      if (!ok && syncOff()) setAcctCode(null);
      render();
    };
  }
  return box;
}

/* ----- favoritos ----- */
export function viewFavorites(app) {
  const page = el('div', 'page');
  const list = Object.values(favs());
  page.innerHTML = `<h1 class="page-h">Minha Lista</h1><p class="page-sub">${list.length} favoritos</p>`;
  app.appendChild(page);
  // a sincronização entre aparelhos agora fica em Configurações (⚙️), para não duplicar
  const cont = continueRow(); if (cont) page.appendChild(cont);
  if (!list.length) {
    page.appendChild(emptyBox('Sua lista está vazia', 'Toque no ♥ nos títulos para salvá-los aqui.'));
  } else {
    const grid = el('div', 'grid');
    list.forEach(it => grid.appendChild(card(it, it.kind === 'channel' ? 'channel' : it.kind === 'serie' ? 'serie' : 'movie')));
    page.appendChild(grid);
  }
  app.appendChild(footer());
}

/* ----- configurações ----- */
const setH = t => el('h2', 'set-h', t);
function setRow(name, desc, right) {
  const row = el('div', 'set-row');
  const rt = el('div', 'set-rt');
  rt.innerHTML = `<div class="set-rn">${name}</div>` + (desc ? `<div class="set-rd">${escapeHtml(desc)}</div>` : '');
  row.appendChild(rt);
  if (right) row.appendChild(right);
  return row;
}
// botão "Limpar" com confirmação em 2 toques (sem janela nativa)
function clearBtn(onClear) {
  const btn = el('button', 'btn btn-ghost set-danger', 'Limpar');
  let armed = false, t = null;
  const reset = () => { armed = false; btn.textContent = 'Limpar'; btn.classList.remove('arm'); clearTimeout(t); };
  btn.onclick = () => {
    if (!armed) { armed = true; btn.textContent = 'Confirmar?'; btn.classList.add('arm'); t = setTimeout(reset, 3000); return; }
    reset(); onClear();
  };
  return btn;
}

// tutorial visual de instalação — passos certos por plataforma (iOS / Android / desktop)
function openInstallGuide() {
  const guides = {
    ios: { title: 'Instalar no iPhone / iPad', note: 'Funciona no Safari.', steps: [
      { ic: I.share, t: 'Toque no botão <b>Compartilhar</b> na barra do Safari.' },
      { ic: I.plus,  t: 'Role e escolha <b>“Adicionar à Tela de Início”</b>.' },
      { ic: I.check, t: 'Toque em <b>Adicionar</b> — pronto, vira um app.' },
    ] },
    android: { title: 'Instalar no Android', note: 'Funciona no Chrome.', steps: [
      { ic: I.dots,     t: 'Toque no menu <b>⋮</b> no canto superior direito.' },
      { ic: I.download, t: 'Escolha <b>“Instalar app”</b> (ou “Adicionar à tela inicial”).' },
      { ic: I.check,    t: 'Confirme em <b>Instalar</b>.' },
    ] },
    desktop: { title: 'Instalar no computador', note: 'Chrome, Edge ou Brave.', steps: [
      { ic: I.download, t: 'Clique no ícone de <b>instalar</b> na barra de endereço (à direita).' },
      { ic: I.dots,     t: 'Ou abra o menu <b>⋮</b> → <b>“Instalar MobTV”</b>.' },
      { ic: I.check,    t: 'Confirme em <b>Instalar</b>.' },
    ] },
  };
  const g = guides[platform()] || guides.desktop;
  const m = modalShell();
  m.body.classList.add('sheet-guide');
  m.body.innerHTML = `
    <div class="guide">
      <button class="guide-x" aria-label="Fechar">${I.x}</button>
      <div class="guide-head">
        <div class="guide-logo"><img src="assets/logo-256.webp" alt="" width="48" height="48"></div>
        <h2>${g.title}</h2>
        <p>Deixe o MobTV na tela inicial e abra como um app, em tela cheia.</p>
      </div>
      <ol class="guide-steps">
        ${g.steps.map((s, i) => `<li><span class="gs-ic">${s.ic}<span class="gs-n">${i + 1}</span></span><span class="gs-t">${s.t}</span></li>`).join('')}
      </ol>
      <div class="guide-note">${escapeHtml(g.note)}</div>
    </div>`;
  m.body.querySelector('.guide-x').onclick = m.close;
}

export function viewSettings(app) {
  const page = el('div', 'page settings');
  page.innerHTML = `<h1 class="page-h">Configurações</h1><p class="page-sub">Sincronização, seus dados e o aplicativo</p>`;
  app.appendChild(page);

  // 1) Sincronização (reaproveita o painel já funcional)
  page.appendChild(setH('Sincronização entre aparelhos'));
  page.appendChild(syncPanel());

  // 2) Seus dados (neste aparelho)
  page.appendChild(setH('Seus dados'));
  const data = el('div', 'set-card');
  const nCont = conts().length, nFav = Object.keys(favs()).length;
  const cb = clearBtn(() => { clearConts(); toast('Histórico limpo'); render(); }); if (!nCont) cb.disabled = true;
  const fb = clearBtn(() => { clearFavs(); toast('Lista esvaziada'); render(); }); if (!nFav) fb.disabled = true;
  data.appendChild(setRow(`Continuar assistindo <span class="set-count">${nCont}</span>`, 'Apaga o histórico de onde você parou.', cb));
  data.appendChild(setRow(`<a class="set-link" href="#/favorites">Minha Lista (favoritos)</a> <span class="set-count">${nFav}</span>`, 'Toque no nome para abrir a lista. “Limpar” remove todos os títulos salvos.', fb));
  page.appendChild(data);

  // 3) Aplicativo
  page.appendChild(setH('Aplicativo'));
  const appc = el('div', 'set-card');
  let instRight, instDesc;
  if (isInstalled()) {
    instRight = el('span', 'set-ok', `${I.check} Instalado`);
    instDesc = 'O MobTV já está instalado neste aparelho.';
  } else if (canInstall()) {
    instRight = el('button', 'btn btn-primary', `${I.download} Instalar`);
    instDesc = 'Um toque instala o app em tela cheia neste aparelho.';
    instRight.onclick = async (e) => {
      e.currentTarget.disabled = true;
      const ok = await promptInstall();
      if (ok) { toast('App instalado'); render(); }
      else { e.currentTarget.disabled = false; openInstallGuide(); }   // dispensou o prompt nativo → mostra o passo a passo
    };
  } else {
    instRight = el('button', 'btn btn-primary', `${I.download} Como instalar`);
    instDesc = 'Veja o passo a passo guiado para o seu aparelho.';
    instRight.onclick = openInstallGuide;
  }
  appc.appendChild(setRow('Instalar na tela inicial', instDesc, instRight));
  const cacheBtn = el('button', 'btn btn-ghost', `${I.refresh} Atualizar`);
  cacheBtn.onclick = async (e) => { e.currentTarget.disabled = true; await clearCaches(); toast('Buscando a versão mais nova…'); setTimeout(() => location.reload(), 350); };
  appc.appendChild(setRow('Cache e versão', 'Limpa o cache offline e recarrega a versão mais recente.', cacheBtn));
  page.appendChild(appc);

  // 4) Sobre
  page.appendChild(setH('Sobre'));
  const about = el('div', 'set-card');
  about.appendChild(setRow('Versão', '', el('span', 'set-val', APP_VERSION)));
  page.appendChild(about);

  app.appendChild(footer());
}
