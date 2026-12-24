/* ===================== MobTV · modais (ficha de filme/série) ===================== */
'use strict';
import { el, escapeHtml, cleanTitle, yearOf, imgSrc } from './core.js';
import { I } from './icons.js';
import { isFav, toggleFav } from './store.js';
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

export function openMovie(item) {
  const title = item.t || item.name;
  const key = 'm:' + (item.slug || '') + ':' + title;
  const m = modalShell();
  const artUrl = item.b || item.l;
  const art = artUrl ? `<img src="${imgSrc(artUrl)}" alt="" onerror="this.style.visibility='hidden'">` : '';
  const y = yearOf(title);
  const synopsis = item.o ? escapeHtml(item.o)
    : 'Reprodução online em alta qualidade. Se um link estiver fora do ar, tente outra qualidade ou outro título — o catálogo vem das suas listas.';
  const quals = (item.q && item.q.length > 1) ? item.q : null;
  let chosenUrl = item.u;
  const topQ = quals ? quals[0].n : 'HD';
  const qualRow = quals ? `<div class="qual-row">${quals.map((v, i) =>
    `<button class="qual-pill${i === 0 ? ' on' : ''}" data-u="${encodeURIComponent(v.u)}">${escapeHtml(v.n)}</button>`).join('')}</div>` : '';
  m.body.innerHTML = `
    <div class="sheet-hero">${art}<button class="sheet-x">${I.x}</button></div>
    <div class="sheet-body">
      <h2>${escapeHtml(cleanTitle(title))}</h2>
      <div class="sheet-meta">
        ${item.r ? `<span class="chip star">★ ${item.r}</span>` : ''}
        ${y ? `<span class="chip">${y}</span>` : ''}<span class="chip">Filme</span><span class="chip">${escapeHtml(topQ)}</span>
      </div>
      ${qualRow}
      <div class="sheet-actions">
        <button class="btn btn-primary" id="m-play">${I.play} Assistir</button>
        <button class="btn btn-ghost" id="m-fav">${I.heart} ${isFav(key) ? 'Na minha lista' : 'Minha lista'}</button>
      </div>
      <p style="color:var(--muted);line-height:1.6;max-width:620px">${synopsis}</p>
    </div>`;
  m.body.querySelector('.sheet-x').onclick = m.close;
  if (quals) {
    m.body.querySelectorAll('.qual-pill').forEach(btn => {
      btn.onclick = () => {
        m.body.querySelectorAll('.qual-pill').forEach(b => b.classList.remove('on'));
        btn.classList.add('on');
        chosenUrl = decodeURIComponent(btn.dataset.u);
      };
    });
  }
  m.body.querySelector('#m-play').onclick = () => { m.close(); playNow({ title, sub: 'Filme', url: chosenUrl, type: 'movie', key, poster: item.l, alts: quals ? quals.map(v => v.u) : [item.u] }); };
  const fb = m.body.querySelector('#m-fav');
  fb.onclick = () => { const on = toggleFav({ ...item, kind: 'movie', key, t: title }); fb.innerHTML = `${I.heart} ${on ? 'Na minha lista' : 'Minha lista'}`; };
}

export function openSerie(serie) {
  const title = serie.t;
  const key = 's:' + (serie.slug || '') + ':' + title;
  const m = modalShell();
  const artUrl = serie.b || serie.l;
  const art = artUrl ? `<img src="${imgSrc(artUrl)}" alt="" onerror="this.style.visibility='hidden'">` : '';
  // group eps by season
  const seasons = {};
  (serie.eps || []).forEach(e => { (seasons[e.s] = seasons[e.s] || []).push(e); });
  const snums = Object.keys(seasons).map(Number).sort((a, b) => a - b);
  const synopsis = serie.o ? `<p style="color:var(--muted);line-height:1.6;max-width:620px;margin:0 0 4px">${escapeHtml(serie.o)}</p>` : '';
  m.body.innerHTML = `
    <div class="sheet-hero">${art}<button class="sheet-x">${I.x}</button></div>
    <div class="sheet-body">
      <h2>${escapeHtml(cleanTitle(title))}</h2>
      <div class="sheet-meta">${serie.r ? `<span class="chip star">★ ${serie.r}</span>` : ''}<span class="chip">Série</span><span class="chip">${snums.length} temporada(s)</span><span class="chip">${(serie.eps || []).length} ep.</span></div>
      <div class="sheet-actions">
        <button class="btn btn-primary" id="s-play">${I.play} Assistir T${snums[0]}:E${seasons[snums[0]][0].e}</button>
        <button class="btn btn-ghost" id="s-fav">${I.heart} ${isFav(key) ? 'Na minha lista' : 'Minha lista'}</button>
      </div>
      ${synopsis}
      <div class="seasons"></div>
      <div class="eps"></div>
    </div>`;
  m.body.querySelector('.sheet-x').onclick = m.close;
  const seasBar = m.body.querySelector('.seasons'); const epsBox = m.body.querySelector('.eps');
  function renderSeason(s) {
    seasBar.querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === s));
    epsBox.innerHTML = '';
    seasons[s].sort((a, b) => a.e - b.e).forEach(e => {
      const row = el('div', 'ep', `<div class="n">${e.e}</div><div><div style="font-weight:600">Episódio ${e.e}</div><div style="color:var(--muted2);font-size:12px">Temporada ${s}</div></div><div class="pl">${I.play}</div>`);
      row.onclick = () => { m.close(); playNow({ title: `${cleanTitle(title)} · T${s}E${e.e}`, sub: 'Série', url: e.u, type: 'serie', key: key + ':' + s + 'x' + e.e, poster: serie.l }); };
      epsBox.appendChild(row);
    });
  }
  snums.forEach(s => { const b = el('button', '', 'T' + s); b.dataset.s = s; b.onclick = () => renderSeason(s); seasBar.appendChild(b); });
  renderSeason(snums[0]);
  m.body.querySelector('#s-play').onclick = () => { m.close(); const e = seasons[snums[0]][0]; playNow({ title: `${cleanTitle(title)} · T${snums[0]}E${e.e}`, sub: 'Série', url: e.u, type: 'serie', key: key + ':' + snums[0] + 'x' + e.e, poster: serie.l }); };
  const fb = m.body.querySelector('#s-fav');
  fb.onclick = () => { const on = toggleFav({ ...serie, kind: 'serie', key, t: title }); fb.innerHTML = `${I.heart} ${on ? 'Na minha lista' : 'Minha lista'}`; };
}
