/* ===================== MobTV · modais (ficha de filme/série) ===================== */
'use strict';
import { el, escapeHtml, cleanTitle, yearOf, imgSrc, getJSON, toast } from './core.js';
import { I } from './icons.js';
import { isFav, toggleFav, keyOf } from './store.js';
import { playNow } from './player.js';

export function modalShell() {
  const back = el('div', 'modal');
  const sheet = el('div', 'sheet'); back.appendChild(sheet);
  sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
  document.body.appendChild(back); document.body.classList.add('no-scroll');
  requestAnimationFrame(() => back.classList.add('open'));
  const close = () => { back.classList.remove('open'); document.body.classList.remove('no-scroll'); setTimeout(() => back.remove(), 300); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  back.onclick = e => { if (e.target === back) close(); };
  return { back, body: sheet, close };
}

/* versões do mesmo título: dublado, legendado, 4K… */
const versionRow = vers => vers ? `<div class="qual-row" role="group" aria-label="Versão">${vers.map((v, i) =>
  `<button class="qual-pill${i ? '' : ' on'}" aria-pressed="${!i}">${escapeHtml(v.n)}</button>`).join('')}</div>` : '';
function onVersion(root, pick) {
  const pills = [...root.querySelectorAll('.qual-pill')];
  pills.forEach((p, i) => p.onclick = () => {
    pills.forEach(x => { x.classList.toggle('on', x === p); x.setAttribute('aria-pressed', x === p); });
    pick(i);
  });
}

export function openMovie(item) {
  const title = item.t || item.name;
  const key = keyOf(item, 'movie');
  const m = modalShell();
  const artUrl = item.b || item.l;
  const art = artUrl ? `<img src="${imgSrc(artUrl)}" alt="" onerror="this.style.visibility='hidden'">` : '';
  const y = yearOf(title);
  const synopsis = item.o ? escapeHtml(item.o)
    : 'Reprodução online em alta qualidade. Se um link estiver fora do ar, tente outra versão ou outro título — o catálogo vem das suas listas.';
  const vers = (item.q && item.q.length > 1) ? item.q : null;
  let cur = vers ? vers[0] : item;
  m.body.innerHTML = `
    <div class="sheet-hero">${art}<button class="sheet-x">${I.x}</button></div>
    <div class="sheet-body">
      <h2>${escapeHtml(cleanTitle(title))}</h2>
      <div class="sheet-meta">
        ${item.r ? `<span class="chip star">★ ${item.r}</span>` : ''}
        ${y ? `<span class="chip">${y}</span>` : ''}<span class="chip">Filme</span>${vers ? '' : '<span class="chip">HD</span>'}
      </div>
      ${versionRow(vers)}
      <div class="sheet-actions">
        <button class="btn btn-primary" id="m-play">${I.play} Assistir</button>
        <button class="btn btn-ghost" id="m-fav">${I.heart} ${isFav(key) ? 'Na minha lista' : 'Minha lista'}</button>
      </div>
      <p style="color:var(--muted);line-height:1.6;max-width:620px">${synopsis}</p>
    </div>`;
  m.body.querySelector('.sheet-x').onclick = m.close;
  if (vers) onVersion(m.body, i => { cur = vers[i]; });
  m.body.querySelector('#m-play').onclick = () => {
    m.close();
    // se o link cair, tenta outra versão, mas nunca troca dublado por legendado sozinho
    const leg = v => /^Legendado/.test(v.n);
    const alts = vers ? [cur, ...vers.filter(v => v !== cur && leg(v) === leg(cur))].map(v => v.u) : [item.u];
    // cada versão guarda o próprio "continuar assistindo" (a duração pode mudar)
    playNow({ title: cleanTitle(title), sub: vers ? 'Filme · ' + cur.n : 'Filme', url: cur.u, type: 'movie', key: 'm:' + (item.slug || '') + ':' + (cur.t || title), poster: item.l, alts });
  };
  const fb = m.body.querySelector('#m-fav');
  fb.onclick = () => { const on = toggleFav({ ...item, kind: 'movie', key, t: title }); fb.innerHTML = `${I.heart} ${on ? 'Na minha lista' : 'Minha lista'}`; };
}

export async function openSerie(serie) {
  // os trilhos da home trazem só nome e capa: busca os episódios na categoria
  if (!serie.eps) {
    const { slug, t } = serie;
    const full = await getJSON('series/' + slug + '.json').then(l => l.find(x => x.t === t)).catch(() => null);
    if (!full) { toast('Não foi possível abrir este título.'); return; }
    serie = { ...full, slug };
  }
  const title = serie.t;
  const key = keyOf(serie, 'serie');
  const vers = (serie.v && serie.v.length > 1) ? serie.v : null;
  const m = modalShell();
  const artUrl = serie.b || serie.l;
  const art = artUrl ? `<img src="${imgSrc(artUrl)}" alt="" onerror="this.style.visibility='hidden'">` : '';
  const synopsis = serie.o ? `<p style="color:var(--muted);line-height:1.6;max-width:620px;margin:0 0 4px">${escapeHtml(serie.o)}</p>` : '';
  m.body.innerHTML = `
    <div class="sheet-hero">${art}<button class="sheet-x">${I.x}</button></div>
    <div class="sheet-body">
      <h2>${escapeHtml(cleanTitle(title))}</h2>
      <div class="sheet-meta">${serie.r ? `<span class="chip star">★ ${serie.r}</span>` : ''}<span class="chip">Série</span><span class="chip" id="s-ns"></span><span class="chip" id="s-ne"></span></div>
      ${versionRow(vers)}
      <div class="sheet-actions">
        <button class="btn btn-primary" id="s-play"></button>
        <button class="btn btn-ghost" id="s-fav">${I.heart} ${isFav(key) ? 'Na minha lista' : 'Minha lista'}</button>
      </div>
      ${synopsis}
      <div class="seasons"></div>
      <div class="eps"></div>
    </div>`;
  const $m = s => m.body.querySelector(s);
  $m('.sheet-x').onclick = m.close;
  const seasBar = $m('.seasons'), epsBox = $m('.eps');

  // i = versão escolhida; os episódios da 1ª são os do próprio card
  function showVersion(i) {
    const ver = vers ? vers[i] : {};
    const eps = ver.eps || serie.eps;
    const epKey = 's:' + (serie.slug || '') + ':' + (ver.t || title);
    const seasons = {};
    eps.forEach(e => { (seasons[e.s] = seasons[e.s] || []).push(e); });
    const snums = Object.keys(seasons).map(Number).sort((a, b) => a - b);
    const play = e => {
      m.close();
      playNow({ title: `${cleanTitle(title)} · T${e.s}E${e.e}`, sub: vers ? 'Série · ' + ver.n : 'Série', url: e.u, type: 'serie', key: `${epKey}:${e.s}x${e.e}`, poster: serie.l });
    };
    const renderSeason = s => {
      seasBar.querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === s));
      epsBox.innerHTML = '';
      seasons[s].sort((a, b) => a.e - b.e).forEach(e => {
        const row = el('div', 'ep', `<div class="n">${e.e}</div><div><div style="font-weight:600">Episódio ${e.e}</div><div style="color:var(--muted2);font-size:12px">Temporada ${s}</div></div><div class="pl">${I.play}</div>`);
        row.onclick = () => play(e);
        epsBox.appendChild(row);
      });
    };
    seasBar.innerHTML = '';
    snums.forEach(s => { const b = el('button', '', 'T' + s); b.dataset.s = s; b.onclick = () => renderSeason(s); seasBar.appendChild(b); });
    renderSeason(snums[0]);
    const first = seasons[snums[0]][0];
    $m('#s-ns').textContent = `${snums.length} temporada(s)`;
    $m('#s-ne').textContent = `${eps.length} ep.`;
    $m('#s-play').innerHTML = `${I.play} Assistir T${first.s}:E${first.e}`;
    $m('#s-play').onclick = () => play(first);
  }
  if (vers) onVersion(m.body, showVersion);
  showVersion(0);
  const fb = $m('#s-fav');
  fb.onclick = () => { const on = toggleFav({ ...serie, kind: 'serie', key, t: title }); fb.innerHTML = `${I.heart} ${on ? 'Na minha lista' : 'Minha lista'}`; };
}
