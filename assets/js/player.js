/* ===================== MobTV · player =====================
   Reprodução HLS (hls.js), MPEG-TS cru (mpegts.js) e arquivos nativos, com
   troca automática de fontes ao falhar e reconexão suave do ao vivo.
   hls.js/mpegts.js (window.Hls / window.mpegts) são carregadas sob demanda
   por loadLib(), só no play — não vêm mais de <script> no index.html. */
'use strict';
import { $, escapeHtml, LS, proxify, toast } from './core.js';
import { I } from './icons.js';
import { loadEpg, epgNow, epgHHMM } from './epg.js';
import { pushCont, contPos } from './store.js';

let curHls = null, curMpegts = null;
export function killEngines() {
  if (curHls) { try { curHls.destroy(); } catch {} curHls = null; }
  if (curMpegts) { try { curMpegts.destroy(); } catch {} curMpegts = null; }
}

/* hls.js e mpegts.js são UMD (window.Hls / window.mpegts). Em vez de carregar os
   ~600KB em TODA página via <script>, buscamos a engine sob demanda, só quando o
   usuário dá play — e apenas a que o link exige (arquivo nativo não precisa de nenhuma). */
const LIB_SRC = {
  hls:    'https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.17/hls.min.js',
  mpegts: 'https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.min.js',
};
const LIB_GLOBAL = { hls: 'Hls', mpegts: 'mpegts' };
const _libP = {};
function loadLib(kind) {
  if (window[LIB_GLOBAL[kind]]) return Promise.resolve();   // já carregada
  if (_libP[kind]) return _libP[kind];                      // já carregando
  _libP[kind] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = LIB_SRC[kind]; s.async = true;
    s.onload = res;
    s.onerror = () => { _libP[kind] = null; rej(new Error('lib ' + kind)); };
    document.head.appendChild(s);
  });
  return _libP[kind];
}

export function playNow(info) {
  const layer = $('#player'); layer.hidden = false; document.body.classList.add('no-scroll');
  layer.innerHTML = `
    <video playsinline controls></video>
    <div class="pl-top">
      <button class="pl-back" aria-label="Voltar">${I.chevL}</button>
      <div class="pl-title"><h3>${escapeHtml(info.title || '')}</h3><div class="sub">${escapeHtml(info.sub || '')}</div></div>
      <div class="pl-ctrls">
        <button class="pl-ic" id="pl-pip" aria-label="Picture-in-picture" title="Picture-in-picture (mini player)">${I.pip}</button>
        <button class="pl-ic" id="pl-full" aria-label="Tela cheia" title="Tela cheia (F)">${I.full}</button>
      </div>
    </div>
    <div class="pl-err"><div><h3>Não foi possível reproduzir</h3><p>O link pode estar fora do ar ou exigir o proxy.<br>Tente outro título.</p><button class="btn btn-ghost" id="pl-retry" style="margin-top:14px">Tentar de novo</button></div></div>`;
  const v = layer.querySelector('video');
  const err = layer.querySelector('.pl-err');
  let liveReconnectT = null, liveKickT = null;   // reconexão/pré-buffer ao vivo (limpa no close)
  const close = () => {
    try { pushCont(info, v.currentTime, v.duration); } catch {}
    if (liveReconnectT) { clearTimeout(liveReconnectT); liveReconnectT = null; }
    if (liveKickT) { clearTimeout(liveKickT); liveKickT = null; }
    killEngines();
    v.pause(); v.removeAttribute('src'); v.load();
    layer.hidden = true; layer.innerHTML = ''; document.body.classList.remove('no-scroll');
    document.removeEventListener('keydown', keys);
    clearTimeout(idleT);                               // evita vazar listeners/timer no #player (persistente)
    layer.removeEventListener('pointermove', idle);
    layer.removeEventListener('pointerdown', idle);
  };
  layer.querySelector('.pl-back').onclick = close;
  const toggleFull = () => {
    if (document.fullscreenElement) { document.exitFullscreen?.(); return; }
    const req = layer.requestFullscreen || layer.webkitRequestFullscreen;
    if (req) { const p = req.call(layer); if (p && p.catch) p.catch(() => {}); }  // rejeição sem gesto não polui o console
    else v.webkitEnterFullscreen?.();                                             // iOS: fullscreen só no <video>
  };
  layer.querySelector('#pl-full').onclick = toggleFull;
  const pipBtn = layer.querySelector('#pl-pip');
  if (document.pictureInPictureEnabled) {
    pipBtn.onclick = async () => { try { document.pictureInPictureElement ? await document.exitPictureInPicture() : await v.requestPictureInPicture(); } catch {} };
  } else { pipBtn.style.display = 'none'; }
  const showErr = () => { err.classList.add('show'); };
  layer.querySelector('#pl-retry')?.addEventListener('click', () => { err.classList.remove('show'); start(); });

  // volume persistence
  v.volume = LS.get('mobtv-vol', 1);
  v.addEventListener('volumechange', () => LS.set('mobtv-vol', v.volume));
  v.addEventListener('loadedmetadata', () => { const p = contPos(info.key); if (p && p < v.duration - 15) v.currentTime = p; });
  // idle UI — some sozinha; volta com mouse (desktop) OU toque (mobile, sem mousemove)
  let idleT; const idle = () => { layer.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => layer.classList.add('idle'), 3200); };
  layer.addEventListener('pointermove', idle, { passive: true });
  layer.addEventListener('pointerdown', idle, { passive: true });
  idle();

  // guia no player (ao vivo): agora / a seguir + barra de progresso do programa
  if (info.type === 'live') {
    const sub = layer.querySelector('.pl-title .sub');
    loadEpg().then(() => {
      const n = epgNow(info.title); if (!n || !n.cur || !sub) return;
      const pct = Math.max(0, Math.min(100, ((Date.now() / 1000 - n.cur.s) / (n.cur.e - n.cur.s)) * 100));
      sub.innerHTML = `<span class="pl-epg"><b>${epgHHMM(n.cur.s)}</b> ${escapeHtml(n.cur.t)}`
        + `<span class="pl-epgbar"><i style="width:${pct.toFixed(0)}%"></i></span></span>`
        + (n.next ? `<span class="pl-epgnext">A seguir · ${epgHHMM(n.next.s)} ${escapeHtml(n.next.t)}</span>` : '');
    });
  }

  // lista de fontes (qualidades/alternativas) — ao falhar, tenta a próxima
  let srcList = (info.alts && info.alts.length) ? info.alts.slice() : [info.url];
  let srcIdx = Math.max(0, srcList.indexOf(info.url));
  let netRetries = 0, reconnects = 0, played = false, engine = 'native';
  v.addEventListener('playing', () => { played = true; reconnects = 0; });
  const fail = () => {
    if (srcIdx < srcList.length - 1) {
      srcIdx++; netRetries = 0; reconnects = 0;
      toast('Fonte indisponível — tentando outra…');
      start();
    } else { showErr(); }
  };
  async function start() {
    err.classList.remove('show');
    played = false;
    const url = srcList[srcIdx];
    const isM3u8 = /\.m3u8(\?|$)/i.test(url);
    const isFile = /\.(mp4|m4v|mov|webm|mkv)(\?|$)/i.test(url);
    // restreams de TV (31.43, governosptx, 64.31…) servem MPEG-TS cru, não HLS
    const isRawTs = /\.ts(\?|$)/i.test(url) || (info.type === 'live' && !isM3u8 && !isFile);
    // carrega a engine necessária sob demanda (arquivo nativo não precisa de lib)
    try { if (isM3u8) await loadLib('hls'); else if (isRawTs) await loadLib('mpegts'); } catch {}
    if (!v.isConnected) return;                  // player fechado durante o download da lib
    const src = proxify(url, isM3u8 || isRawTs); // live sempre via proxy (http→https + CORS)
    killEngines();
    if (isM3u8 && window.Hls && Hls.isSupported()) {
      engine = 'hls';
      curHls = new Hls({ maxBufferLength: 30, manifestLoadingTimeOut: 15000, fragLoadingTimeOut: 25000 });
      curHls.loadSource(src); curHls.attachMedia(v);
      curHls.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 2) { netRetries++; curHls.startLoad(); }
        else fail();
      });
    } else if (isRawTs && window.mpegts && mpegts.isSupported()) {
      engine = 'mpegts';
      curMpegts = mpegts.createPlayer(
        { type: 'mpegts', isLive: true, url: src },
        // NÃO perseguir o live edge (isso esvazia o buffer e trava toda hora);
        // buffer inicial maior + limpeza automática = reprodução fluida.
        // (sem enableWorker: dentro do Worker a URL relativa do proxy não resolve)
        { liveBufferLatencyChasing: false, lazyLoad: false,
          stashInitialSize: 1024 * 1024, autoCleanupSourceBuffer: true });
      curMpegts.attachMediaElement(v);
      // PRÉ-BUFFER: as fontes de IPTV entregam ~tempo real, sem folga — tocar na
      // hora trava a todo instante. Acumula uma folga antes de dar play, pra
      // absorver o jitter; se não encher em 6s, toca do mesmo jeito.
      const PREBUF = 4;
      const kick = () => {
        const ah = v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0;
        if (ah >= PREBUF) { v.removeEventListener('progress', kick); v.play().catch(() => {}); }
      };
      v.addEventListener('progress', kick);
      if (liveKickT) clearTimeout(liveKickT);
      liveKickT = setTimeout(() => { v.removeEventListener('progress', kick); v.play().catch(() => {}); }, 6000);
      // o proxy encerra o stream infinito (~60s) → LOADING_COMPLETE/ERROR:
      // se já tocou, reconecta ao vivo; se nunca tocou (fonte vazia/morta), tenta a próxima
      const onEnd = () => {
        // A fonte/proxy cortam o stream com frequência, mas o mpegts já tem ~20s
        // em buffer. Em vez de reconectar na hora (jogando o buffer fora e
        // engasgando toda hora), ESPERA o buffer quase esvaziar e só então recria:
        // o canal toca suave nesse meio tempo e a troca cai no vão natural.
        // Reconexão silenciosa (sem toast repetido). Erro só se nunca tocou.
        if (!(played && reconnects < 40)) { fail(); return; }
        if (liveReconnectT) return;           // já agendado
        reconnects++;
        const ahead = v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0;
        const wait = Math.min(28000, Math.max(300, (ahead - 2.5) * 1000));
        liveReconnectT = setTimeout(() => { liveReconnectT = null; start(); }, wait);
      };
      curMpegts.on(mpegts.Events.ERROR, onEnd);
      curMpegts.on(mpegts.Events.LOADING_COMPLETE, onEnd);
      curMpegts.load();
    } else {
      engine = 'native';
      v.src = src;
    }
    // mpegts ao vivo toca pelo pré-buffer (kick); os demais tocam já
    if (engine !== 'mpegts') v.play().catch(() => {});
  }
  v.addEventListener('error', () => { if (engine === 'native') fail(); });
  const keys = e => {
    if (e.key === 'Escape') close();
    else if (e.key === ' ') { e.preventDefault(); v.paused ? v.play() : v.pause(); }
    else if (e.key === 'ArrowRight') v.currentTime += 10;
    else if (e.key === 'ArrowLeft') v.currentTime -= 10;
    else if (e.key.toLowerCase() === 'f') toggleFull();
    else if (e.key.toLowerCase() === 'm') v.muted = !v.muted;
  };
  document.addEventListener('keydown', keys);
  start();
}
