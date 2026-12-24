// Sync da "Minha Lista" e do "Continuar assistindo" entre dispositivos.
// Conta = um código aleatório (sem senha). Tudo passa por aqui: o cliente nunca
// vê o token nem o storage. Guarda um blob JSON por código no Vercel Blob
// (store privado "mobtv-sync"), com merge last-write-wins feito no servidor.
//
//   GET  /api/sync?code=XXXX                     -> blob salvo (merge pronto)
//   POST /api/sync {code, favs, favRm, cont}     -> faz merge e devolve
//
// Sem BLOB_READ_WRITE_TOKEN configurado, responde 503 e o cliente degrada sem
// quebrar (favoritos continuam funcionando localmente).

// require tolerante: em produção o pacote está instalado; local (sem node_modules)
// cai no 503 gracioso em vez de derrubar o carregamento do módulo.
let get, put;
try { ({ get, put } = require('@vercel/blob')); } catch { /* local sem o pacote */ }

const HAS_STORE = !!process.env.BLOB_READ_WRITE_TOKEN && !!put;
const TTL_DAYS = 365;               // 1 ano sem uso -> expira sozinho
const MAX_BODY = 512 * 1024;        // teto do corpo do POST
const MAX_FAVS = 1000;              // tetos de sanidade
const MAX_CONT = 40;
const CODE_RE = /^[A-Z0-9]{6,32}$/;

const keyFor = code => `sync/${code}.json`;
const now = () => Date.now();

/* ---------- storage (Vercel Blob, store privado) ---------- */
// lê o blob do código; null se não existe
async function kvGet(key) {
  try {
    const r = await get(key, { access: 'private' });
    if (!r || r.statusCode !== 200) return null;
    return await new Response(r.stream).text();
  } catch (e) {
    if (e && (e.name === 'BlobNotFoundError' || e.status === 404)) return null;
    throw e;
  }
}
// grava o blob do código (sobrescreve, caminho determinístico, expira em 1 ano)
async function kvSet(key, val) {
  await put(key, val, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    ttlDays: TTL_DAYS,
  });
}

/* ---------- modelo + merge ---------- */
function empty() { return { v: 1, favs: {}, favRm: {}, cont: [], updated: 0 }; }

// normaliza um blob vindo do cliente/banco para a forma canônica (defensivo)
function clean(x) {
  const o = empty();
  if (!x || typeof x !== 'object') return o;
  if (x.favs && typeof x.favs === 'object') {
    for (const k of Object.keys(x.favs).slice(0, MAX_FAVS)) {
      const it = x.favs[k];
      if (it && typeof it === 'object') o.favs[k] = { ...it, _ts: +it._ts || 0 };
    }
  }
  if (x.favRm && typeof x.favRm === 'object') {
    for (const k of Object.keys(x.favRm).slice(0, MAX_FAVS)) {
      const ts = +x.favRm[k] || 0;
      if (ts) o.favRm[k] = ts;
    }
  }
  if (Array.isArray(x.cont)) {
    o.cont = x.cont
      .filter(it => it && typeof it === 'object' && it.key)
      .map(it => ({ ...it, ts: +it.ts || 0 }))
      .slice(0, MAX_CONT);
  }
  return o;
}

// merge last-write-wins: favorito existe sse o add mais recente vence o remove
function merge(a, b) {
  a = clean(a); b = clean(b);
  const out = empty();

  const rm = {};
  for (const m of [a.favRm, b.favRm]) for (const k in m) rm[k] = Math.max(rm[k] || 0, m[k]);

  const adds = {};
  for (const m of [a.favs, b.favs]) for (const k in m) {
    if (!adds[k] || (m[k]._ts || 0) >= (adds[k]._ts || 0)) adds[k] = m[k];
  }

  for (const k in adds) {
    const at = adds[k]._ts || 0, rt = rm[k] || 0;
    if (at > rt) out.favs[k] = adds[k];
  }
  for (const k in rm) {
    const at = adds[k] ? (adds[k]._ts || 0) : 0;
    if (rm[k] >= at) out.favRm[k] = rm[k];
  }

  const cm = {};
  for (const it of a.cont.concat(b.cont)) {
    const cur = cm[it.key];
    if (!cur || it.ts >= cur.ts) cm[it.key] = it;
  }
  out.cont = Object.values(cm).sort((x, y) => y.ts - x.ts).slice(0, MAX_CONT);

  out.updated = now();
  return out;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '', over = false;
    req.on('data', c => {
      if (over) return;
      data += c;
      if (data.length > MAX_BODY) { over = true; reject(new Error('body too large')); }
    });
    req.on('end', () => { if (!over) resolve(data); });
    req.on('error', reject);
  });
}

module.exports = async (req, res) => {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');

  if (!HAS_STORE) {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: 'sync_unavailable' }));
    return;
  }

  try {
    const host = req.headers.host;
    const url = new URL(req.url, `https://${host}`);
    const method = (req.method || 'GET').toUpperCase();
    let code = (url.searchParams.get('code') || '').toUpperCase().trim();

    if (method === 'GET') {
      if (!CODE_RE.test(code)) { res.statusCode = 400; res.end(JSON.stringify({ error: 'bad_code' })); return; }
      const raw = await kvGet(keyFor(code));
      res.end(JSON.stringify(raw ? clean(JSON.parse(raw)) : empty()));
      return;
    }

    if (method === 'POST') {
      const body = await readBody(req);
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch { res.statusCode = 400; res.end(JSON.stringify({ error: 'bad_json' })); return; }
      code = String(payload.code || code).toUpperCase().trim();
      if (!CODE_RE.test(code)) { res.statusCode = 400; res.end(JSON.stringify({ error: 'bad_code' })); return; }

      const raw = await kvGet(keyFor(code));
      const stored = raw ? JSON.parse(raw) : empty();
      const merged = merge(stored, payload);
      await kvSet(keyFor(code), JSON.stringify(merged));
      res.end(JSON.stringify(merged));
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'method' }));
  } catch (e) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'server' }));
  }
};
