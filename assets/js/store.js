/* ===================== MobTV · estado do usuário =====================
   Favoritos, "continuar assistindo" e sincronização entre aparelhos.
   Guarda carimbo de tempo (_ts) e um mapa de remoções (FAVRM) para o sync
   resolver em last-write-wins entre dispositivos. */
'use strict';
import { LS, toast, debounce } from './core.js';
import { render } from './main.js';

const FAV = 'mobtv-fav', CONT = 'mobtv-continue', FAVRM = 'mobtv-fav-rm';
const ACCT = 'mobtv-acct', SYNC = '/api/sync';

/* ---------- favoritos ---------- */
export function favs() { return LS.get(FAV, {}); }
function favRm() { return LS.get(FAVRM, {}); }
export function isFav(k) { return !!favs()[k]; }
// chave do título; se uma versão dele ([L], [HDR]…) já era favorita, usa a chave dela
export function keyOf(item, kind) {
  const pre = kind[0] + ':' + (item.slug || '') + ':', main = pre + (item.t || item.name || '');
  const old = (item.q || item.v || []).find(v => v.t && isFav(pre + v.t));
  return old && !isFav(main) ? pre + old.t : main;
}
export function toggleFav(item) {
  const m = favs(), rm = favRm(), t = Date.now();
  if (m[item.key]) { delete m[item.key]; rm[item.key] = t; toast('Removido dos favoritos'); }
  else { m[item.key] = { ...item, _ts: t }; delete rm[item.key]; toast('Adicionado aos favoritos'); }
  LS.set(FAV, m); LS.set(FAVRM, rm); syncSoon(); return !!m[item.key];
}

/* ---------- continuar assistindo ---------- */
export function conts() { return LS.get(CONT, []); }
export function pushCont(item, pos, dur) {
  if (item.type === 'live') return;              // ao vivo não entra em "continuar" (dur = ∞)
  if (!dur || dur < 60 || pos < 10) return;
  let list = conts().filter(x => x.key !== item.key);
  if (pos / dur < 0.95) list.unshift({ ...item, pos, dur, ts: Date.now() });
  LS.set(CONT, list.slice(0, 20)); syncSoon();
}
export function contPos(key) { const c = conts().find(x => x.key === key); return c ? c.pos : 0; }

/* ---------- limpeza (área de configurações) ---------- */
export function clearConts() { LS.set(CONT, []); syncSoon(); }
export function clearFavs() {
  const m = favs(), rm = favRm(), t = Date.now();
  for (const k in m) rm[k] = t;                  // marca as remoções p/ o sync propagar o esvaziamento
  LS.set(FAV, {}); LS.set(FAVRM, rm); syncSoon();
}

/* ---------- sync (conta por código, sem senha) ----------
   Tudo passa por /api/sync: o cliente manda favs/favRm/cont, o servidor faz o
   merge e devolve o resultado — que substitui o estado local. */
let _syncOff = false;                            // desliga se o backend não responder
export function syncOff() { return _syncOff; }
function acct() { return LS.get(ACCT, null); }
export function syncCode() { const a = acct(); return a && a.code ? a.code : null; }
export function setAcctCode(code) { LS.set(ACCT, code ? { code } : null); }
export function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  // sem I/O/0/1 para não confundir
  let s = 'MOB'; for (const b of crypto.getRandomValues(new Uint8Array(9))) s += A[b % A.length];
  return s;                                      // 12 chars, casa com /^[A-Z0-9]{6,32}$/
}
export const fmtCode = c => c ? c.replace(/(.{4})/g, '$1 ').trim() : '';  // exibe em grupos de 4

function applyBlob(b) {
  if (!b || typeof b !== 'object') return;
  LS.set(FAV, b.favs || {});
  LS.set(FAVRM, b.favRm || {});
  if (Array.isArray(b.cont)) LS.set(CONT, b.cont);
  if ((location.hash || '#/') === '#/favorites') render();
}
export async function syncNow(opts) {
  const code = syncCode(); if (!code || _syncOff) return false;
  const loud = opts && opts.loud;
  try {
    const r = await fetch(SYNC, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, favs: favs(), favRm: favRm(), cont: conts() }),
    });
    if (r.status === 503) { _syncOff = true; if (loud) toast('Sincronização indisponível agora'); return false; }
    if (!r.ok) throw new Error(r.status);
    applyBlob(await r.json());
    if (loud) toast('Sincronizado');
    return true;
  } catch { if (loud) toast('Falha ao sincronizar'); return false; }
}
export const syncSoon = debounce(() => syncNow(), 1500);
