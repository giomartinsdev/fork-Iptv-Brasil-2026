// MobTV — media proxy (Cloudflare Worker)
// Porta fiel do antigo api/proxy.js do Vercel: resolve http->https (mixed
// content), adiciona CORS e reescreve playlists HLS (.m3u8) para que cada
// segmento/variante/chave seja buscado de volta por este Worker.
//
// Diferença chave: no Vercel o vídeo passava pela função serverless e contava
// como banda metrada. No Cloudflare Workers a banda de saída não é metrada no
// free tier, então o custo de banda de vídeo some. A lógica é a mesma.

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

// SSRF guard: bloqueia loopback / privados / link-local (metadados de cloud).
function isBlockedTarget(u) {
  let host;
  try { host = new URL(u).hostname.toLowerCase(); } catch { return true; }
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1); // IPv6 sem colchetes
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return true;
  if (host.includes(':')) { // IPv6 loopback / link-local / unique-local
    return host === '::1' || host.startsWith('fe80') || host.startsWith('fc') || host.startsWith('fd');
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = +m[1], b = +m[2];
    if (a === 0 || a === 127 || a === 10) return true;
    if (a === 169 && b === 254) return true;            // link-local + 169.254.169.254 metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;  // CGNAT
  }
  return false;
}

function abs(base, ref) {
  try { return new URL(ref, base).href; } catch { return ref; }
}
// URL absoluta de volta para este Worker (a playlist é servida pela origem do
// Worker, então segmentos relativos precisam apontar para cá explicitamente).
function prox(origin, u) { return origin + '/?url=' + encodeURIComponent(u); }

function rewriteM3U8(text, baseUrl, origin) {
  const out = [];
  for (let line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t === '') { out.push(line); continue; }
    if (t.startsWith('#')) {
      // reescreve URI="..." dentro de tags (EXT-X-KEY, EXT-X-MEDIA, EXT-X-MAP...)
      line = line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${prox(origin, abs(baseUrl, u))}"`);
      out.push(line);
    } else {
      out.push(prox(origin, abs(baseUrl, t)));
    }
  }
  return out.join('\n');
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
    'Access-Control-Allow-Headers': 'Range,Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length,Content-Range,Accept-Ranges',
  };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = url.origin;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const target = url.searchParams.get('url');
    const raw = url.searchParams.get('raw') === '1';
    if (!target || !/^https?:\/\//i.test(target)) {
      return new Response('bad url', { status: 400, headers: corsHeaders() });
    }
    if (isBlockedTarget(target)) {
      return new Response('blocked host', { status: 403, headers: corsHeaders() });
    }

    const headers = { 'User-Agent': UA, 'Accept': '*/*' };
    const range = request.headers.get('range');
    if (range) headers['Range'] = range;
    try { headers['Referer'] = new URL(target).origin + '/'; } catch {}

    let up;
    try {
      up = await fetch(target, { headers, redirect: 'follow' });
    } catch (e) {
      return new Response('proxy error', { status: 502, headers: corsHeaders() });
    }

    const ct = (up.headers.get('content-type') || '').toLowerCase();
    const isM3U8 = !raw && (/\.m3u8(\?|$)/i.test(target) || ct.includes('mpegurl') || ct.includes('vnd.apple'));

    if (isM3U8) {
      const text = await up.text();
      const body = rewriteM3U8(text, up.url || target, origin);
      return new Response(body, {
        status: 200,
        headers: { ...corsHeaders(), 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' },
      });
    }

    // passthrough (segmentos, mp4, imagens…) — stream nativo do Worker, com Range
    const h = new Headers(corsHeaders());
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
      const v = up.headers.get(k);
      if (v) h.set(k, v);
    }
    if (!up.headers.get('accept-ranges')) h.set('Accept-Ranges', 'bytes');

    return new Response(up.body, { status: up.status, headers: h });
  },
};

// Exporta as funções puras para teste local (ignorado pelo runtime do Worker).
export { isBlockedTarget, abs, prox, rewriteM3U8 };
