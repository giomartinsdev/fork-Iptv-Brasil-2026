/* ===================== MobTV · lazy-mount ===================== */
'use strict';
// roda cb quando o elemento se aproxima da viewport (fallback: imediato)
export function whenVisible(elm, cb) {
  if (!('IntersectionObserver' in window)) { cb(); return; }
  const o = new IntersectionObserver(ents => {
    ents.forEach(en => { if (en.isIntersecting) { o.unobserve(en.target); cb(); } });
  }, { rootMargin: '500px' });
  o.observe(elm);
}
