// Teste local das funções puras do Worker (não precisa de rede/Cloudflare).
import { isBlockedTarget, abs, prox, rewriteM3U8 } from './worker.js';

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.error('  FAIL', name); } };

// --- SSRF guard ---
ok('bloqueia localhost', isBlockedTarget('http://localhost/x') === true);
ok('bloqueia 127.0.0.1', isBlockedTarget('http://127.0.0.1/x') === true);
ok('bloqueia 10.x privado', isBlockedTarget('http://10.0.0.5/x') === true);
ok('bloqueia 192.168.x', isBlockedTarget('http://192.168.0.1/x') === true);
ok('bloqueia metadata 169.254.169.254', isBlockedTarget('http://169.254.169.254/') === true);
ok('bloqueia ::1', isBlockedTarget('http://[::1]/') === true);
ok('libera host público', isBlockedTarget('https://exemplo.com/live.m3u8') === false);

// --- abs() ---
ok('abs resolve relativo', abs('https://h.com/a/b/x.m3u8', 'seg0.ts') === 'https://h.com/a/b/seg0.ts');
ok('abs mantém absoluto', abs('https://h.com/a/', 'https://cdn.com/s.ts') === 'https://cdn.com/s.ts');

// --- prox() ---
const ORIGIN = 'https://w.workers.dev';
ok('prox monta URL do worker',
  prox(ORIGIN, 'http://src/s.ts') === 'https://w.workers.dev/?url=' + encodeURIComponent('http://src/s.ts'));

// --- rewriteM3U8: segmentos e chaves apontam de volta pro worker ---
const base = 'https://src.com/live/index.m3u8';
const pl = [
  '#EXTM3U',
  '#EXT-X-KEY:METHOD=AES-128,URI="https://src.com/key.bin"',
  '#EXTINF:6,',
  'seg0.ts',
  '#EXTINF:6,',
  'http://src.com/seg1.ts',
].join('\n');
const rw = rewriteM3U8(pl, base, ORIGIN);
ok('reescreve segmento relativo',
  rw.includes('https://w.workers.dev/?url=' + encodeURIComponent('https://src.com/live/seg0.ts')));
ok('reescreve segmento http absoluto',
  rw.includes('https://w.workers.dev/?url=' + encodeURIComponent('http://src.com/seg1.ts')));
ok('reescreve URI da chave AES',
  rw.includes('URI="https://w.workers.dev/?url=' + encodeURIComponent('https://src.com/key.bin') + '"'));
ok('preserva tags #EXTINF', rw.includes('#EXTINF:6,'));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
