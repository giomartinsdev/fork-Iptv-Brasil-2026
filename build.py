#!/usr/bin/env python3
"""MobTV catalog builder: parse m3u8 playlists -> compact JSON (lazy per-category).
Usage: python3 -I build.py <repo_dir> <out_dir>
"""
import sys, os, re, json, unicodedata, hashlib

repo, out = sys.argv[1], sys.argv[2]

# Optional deadlist (JSON {"dead":[url,...]}): URLs to drop from the catalog.
# Usa MOBTV_DEADLIST, ou deadlist.json na raiz do repo (gerado pelo health-check).
DEAD = set()
_dl = os.environ.get('MOBTV_DEADLIST') or os.path.join(repo, 'deadlist.json')
if _dl and os.path.exists(_dl):
    try:
        DEAD = set(json.load(open(_dl)).get('dead', []))
        print(f"deadlist: {len(DEAD)} URLs a remover", flush=True)
    except Exception as e:
        print(f"deadlist ignorada: {e}", flush=True)

# TV-logo fallback map (nome normalizado -> logo https, do iptv-org). Build-time only.
TVLOGOS = {}
_tl = os.path.join(repo, 'tv-logos.json')
if os.path.exists(_tl):
    try:
        TVLOGOS = json.load(open(_tl))
        print(f"tv-logos: {len(TVLOGOS)} nomes carregados", flush=True)
    except Exception as e:
        print(f"tv-logos ignorado: {e}", flush=True)

_QUAL = re.compile(r'\b(fhd|uhd|hd|sd|4k|h265|hevc|480p|720p|1080p|2160p)\b', re.I)
def norm_ch(s):
    s = (s or '').lower()
    s = _QUAL.sub('', s)
    s = re.sub(r'\([^)]*\)', '', s)
    s = re.sub(r'\[[^\]]*\]', '', s)
    return re.sub(r'[^a-z0-9]', '', s)

def best_logo(name, current):
    """Preenche/substitui logo: usa o atual se for https; senão tenta o TVLOGOS; senão mantém."""
    if current and current.startswith('https://'):
        return current
    hit = TVLOGOS.get(norm_ch(name))
    if hit:
        return hit
    return current  # pode ser '' ou http (http será roteado pelo proxy no cliente)

ATTR = re.compile(r'(\S+?)="(.*?)"')
EP = re.compile(r'\s*[\[(]?\bS(\d{1,2})\s*[ExX]\s*(\d{1,3})[\])]?\b', re.I)  # S01E02 / S01 E02
EP2 = re.compile(r'\s*[\[(]?\bT(\d{1,2})\s*[:._ -]*\s*E(?:P)?\s*(\d{1,3})[\])]?\b', re.I)  # T01:E02

def slug(s, n=48):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    s = re.sub(r'[^a-zA-Z0-9]+', '-', s).strip('-').lower()
    return (s or 'x')[:n]

def _open_playlist(path):
    """Abre .m3u8 ou, se só existir, o .m3u8.gz (listas comprimidas no repo)."""
    import gzip
    if not os.path.exists(path) and os.path.exists(path + '.gz'):
        return gzip.open(path + '.gz', 'rt', encoding='utf-8', errors='replace')
    return open(path, 'r', encoding='utf-8', errors='replace')

def parse_m3u(path):
    """Yield dicts {name, logo, group, url}."""
    cur = None
    with _open_playlist(path) as f:
        for line in f:
            line = line.rstrip('\n')
            if line.startswith('#EXTINF'):
                attrs = dict(ATTR.findall(line))
                name = line.split(',', 1)[-1].strip() if ',' in line else attrs.get('tvg-name', '')
                cur = {
                    'name': name or attrs.get('tvg-name', ''),
                    'logo': attrs.get('tvg-logo', ''),
                    'group': attrs.get('group-title', ''),
                    'id': attrs.get('tvg-id', ''),
                }
            elif line and not line.startswith('#') and cur is not None:
                cur['url'] = line.strip()
                yield cur
                cur = None
            elif line.startswith('#') and not line.startswith('#EXTINF'):
                continue  # EXTVLCOPT etc.

def strip_ep(name):
    m = EP.search(name) or EP2.search(name)
    if m:
        base = name[:m.start()].strip(' -:._')
        return base, int(m.group(1)), int(m.group(2))
    return None

# ---------- TMDB (com TMDB_KEY busca títulos novos; sem ela usa só os caches versionados) ----------
def q_clean(name):
    s = re.sub(r'\b(19|20)\d{2}\b', '', name)
    s = re.sub(r'\[[^\]]*\]|\([^)]*\)', '', s)
    s = re.sub(r'\b(dublado|legendado|nacional|4k|uhd|fhd|hd|sd)\b', '', s, flags=re.I)
    return re.sub(r'\s{2,}', ' ', s).strip(' -:·')

def tmdb_legacy(tasks, cache_path):
    """Cache antigo (1º resultado da busca, sem conferir o título). Só p/ o que a busca nova ainda não viu."""
    cache = json.load(open(cache_path)) if tasks and os.path.exists(cache_path) else {}
    for it, kind in tasks:
        r = cache.get(f"{kind}|{q_clean(it['t'])}|{yearOf(it['t'])}") or {}
        for k in 'lbor':
            if r.get(k): it[k] = r[k]

def tmdb_enrich(movies, series, key):
    """Capa, fundo, sinopse e nota do TMDB. As regras do casamento estão em scripts/tmdb_match.py."""
    sys.path.insert(0, os.path.join(repo, 'scripts'))
    import tmdb_match as T
    path = os.path.join(repo, 'tmdb_match.json')
    cache = T.load(path)
    items = [(it, 'movie') for d in movies.values() for it in d['items']] \
          + [(t, 'tv') for d in series.values() for t in d['titles'].values()]
    if key:
        budget = 60 * float(os.environ.get('TMDB_MINUTES') or 12)
        try:
            stats = T.run([(k, it['t'], it['l']) for it, k in items], cache, T.Client(key), budget)
            print(f"TMDB: {stats}", flush=True)
        except T.InvalidKey as e:
            print(f"::error::{e}. Confira o secret TMDB_KEY.", flush=True)
            if os.environ.get('TMDB_REQUIRED'): sys.exit(1)
        T.save(path, cache)

    # A lista também erra: a mesma capa em títulos diferentes não prova nada p/ nenhum deles.
    used = {}
    for it, k in items:
        used.setdefault(T.stem(it['l']), set()).add(T.norm(q_clean(it['t'])))
    pending, sure, unsure = [], [], []
    for it, k in items:
        it['_p'] = T.stem(it['l'])          # a capa da lista ajuda a juntar versões (scripts/versions.py)
        r = cache.get(T.cache_key(k, it['t'], it['l']))
        (pending if r is None else unsure if r.get('x') else sure).append((it, k, r))
    # capa que já é, com certeza, de outro título não serve p/ um título sem certeza
    taken = {T.stem(it['l']) for it, k, r in sure if T.stem(it['l']) == T.stem(r.get('l'))}
    for it, k, r in sure:
        it['_id'] = r.get('id')
        if r.get('l'): it['l'] = r['l']
        for f in 'bor':
            if r.get(f): it[f] = r[f]
    blank = 0
    for it, k, r in unsure:
        s = T.stem(it['l'])
        if len(used[s]) > 1 or s in taken:
            it['l'] = ''          # o card mostra o nome do título
            blank += 1
    tmdb_legacy([(it, k) for it, k, r in pending], os.path.join(repo, 'tmdb_cache.json'))
    print(f"capas: {len(sure)} conferidas | {len(unsure) - blank} da lista | {blank} só com o nome | {len(pending)} ainda não conferidas", flush=True)

def yearOf(s):
    m = re.search(r'\b(19|20)\d{2}\b', s or '')
    return m.group(0) if m else ''

# ---------- VOD (Filmes-Series.m3u8) ----------
movies = {}   # cat_slug -> {label, items:[{t,l,u}]}
series = {}   # cat_slug -> {label, titles: {base: {t,l,eps:[{s,e,u}]}}}
vod_path = os.path.join(repo, 'Filmes-Series.m3u8')
MOVIE_CAP = 800
for it in parse_m3u(vod_path):
    g = it['group']
    if not it.get('url') or it['url'] in DEAD:
        continue
    up = g.upper()
    if up.startswith('FILMES'):
        label = g.split('|', 1)[-1].strip() if '|' in g else g
        cs = slug(label)
        d = movies.setdefault(cs, {'label': label, 'items': []})
        d['items'].append({'t': it['name'], 'l': it['logo'], 'u': it['url']})
    elif up.startswith('SÉRIES') or up.startswith('SERIES'):
        label = g.split('|', 1)[-1].strip() if '|' in g else g
        cs = slug(label)
        d = series.setdefault(cs, {'label': label, 'titles': {}})
        parsed = strip_ep(it['name'])
        if parsed:
            base, s, e = parsed
        else:
            base, s, e = it['name'], 1, len(d['titles'])
        t = d['titles'].get(base)
        if t is None:
            t = d['titles'][base] = {'t': base, 'l': it['logo'], 'eps': []}
        if not t['l'] and it['logo']:
            t['l'] = it['logo']
        t['eps'].append({'s': s, 'e': e, 'u': it['url']})

# ---------- Dedup de qualidade dos filmes (SD/HD/FHD/4K -> 1 card + variantes) ----------
_QRANK = {'4K': 4, 'FHD': 3, 'HD': 2, 'SD': 1, '': 0}
def detect_quality(name):
    n = name.upper()
    if re.search(r'\b(4K|2160P|UHD)\b', n): return '4K'
    if re.search(r'\b(FHD|1080P)\b', n): return 'FHD'
    if re.search(r'\b(HD|720P)\b', n): return 'HD'
    if re.search(r'\b(SD|480P)\b', n): return 'SD'
    return ''
def clean_title(name):
    n = re.sub(r'\s*[\[(]?\b(4K|2160P|UHD|FHD|1080P|HD|720P|SD|480P|H265|HEVC|H\.265)\b[\])]?', '', name, flags=re.I)
    n = re.sub(r'\s{2,}', ' ', n).strip(' -–|')
    return n or name

for cs, d in movies.items():
    groups = {}
    for it in d['items']:
        q = detect_quality(it['t'])
        base = clean_title(it['t'])
        key = slug(base + '|' + (yearOf(it['t']) or ''))
        grp = groups.get(key)
        if grp is None:
            grp = groups[key] = {'t': base, 'l': it['l'], 'variants': []}
        if not grp['l'] and it['l']:
            grp['l'] = it['l']
        grp['variants'].append((q, it['u']))
    items = []
    for grp in groups.values():
        vs = sorted(grp['variants'], key=lambda v: _QRANK.get(v[0], 0), reverse=True)
        # dedup urls iguais mantendo ordem/qualidade
        seen = set(); uniq = []
        for q, u in vs:
            if u in seen: continue
            seen.add(u); uniq.append((q, u))
        item = {'t': grp['t'], 'l': grp['l'], 'u': uniq[0][1]}
        if len(uniq) > 1:
            item['q'] = [{'n': (q or 'SD'), 'u': u} for q, u in uniq]
        items.append(item)
    d['items'] = items[:MOVIE_CAP]

# ---------- LIVE (channel playlists) ----------
# País via tvg-id (ex.: "GloboRJ.br@SD" -> br, "AELatinAmerica.us@Brazil" -> us).
COUNTRY_NAMES = {
    'br': 'Brasil', 'pt': 'Portugal', 'us': 'Estados Unidos', 'uk': 'Reino Unido',
    'gb': 'Reino Unido', 'es': 'Espanha', 'ar': 'Argentina', 'mx': 'México',
    'cl': 'Chile', 'co': 'Colômbia', 'pe': 'Peru', 'uy': 'Uruguai', 'py': 'Paraguai',
    've': 'Venezuela', 'bo': 'Bolívia', 'ec': 'Equador', 'fr': 'França', 'it': 'Itália',
    'de': 'Alemanha', 'ca': 'Canadá', 'ao': 'Angola', 'mz': 'Moçambique', 'cv': 'Cabo Verde',
    'jp': 'Japão', 'kr': 'Coreia do Sul', 'cn': 'China', 'in': 'Índia', 'ru': 'Rússia',
    'tr': 'Turquia', 'nl': 'Países Baixos', 'be': 'Bélgica', 'ch': 'Suíça', 'at': 'Áustria',
    'se': 'Suécia', 'no': 'Noruega', 'dk': 'Dinamarca', 'fi': 'Finlândia', 'pl': 'Polônia',
    'ro': 'Romênia', 'gr': 'Grécia', 'il': 'Israel', 'sa': 'Arábia Saudita', 'ae': 'Emirados Árabes',
    'eg': 'Egito', 'za': 'África do Sul', 'au': 'Austrália', 'nz': 'Nova Zelândia', 'ie': 'Irlanda',
    'do': 'Rep. Dominicana', 'id': 'Indonésia', 'pk': 'Paquistão', 'ph': 'Filipinas',
    'th': 'Tailândia', 'vn': 'Vietnã', 'my': 'Malásia', 'sg': 'Singapura', 'tw': 'Taiwan',
    'hk': 'Hong Kong', 'ua': 'Ucrânia', 'cz': 'Chéquia', 'hu': 'Hungria', 'bg': 'Bulgária',
    'rs': 'Sérvia', 'hr': 'Croácia', 'sk': 'Eslováquia', 'si': 'Eslovênia', 'lt': 'Lituânia',
    'lv': 'Letônia', 'ee': 'Estônia', 'cr': 'Costa Rica', 'pa': 'Panamá', 'gt': 'Guatemala',
    'hn': 'Honduras', 'sv': 'El Salvador', 'ni': 'Nicarágua', 'pr': 'Porto Rico', 'qa': 'Catar',
    'kw': 'Kuwait', 'ma': 'Marrocos', 'dz': 'Argélia', 'ng': 'Nigéria', 'ke': 'Quênia',
}
_CC = re.compile(r'\.([A-Za-z]{2})(?:@|$)')
def country_of(tvg_id):
    m = _CC.search(tvg_id or '')
    return m.group(1).lower() if m else None

live = {}        # cat_slug -> {label, items:[{t,l,u}]}
countries = {}   # cc -> {label, items, seen}
LIVE_CAP = 500
COUNTRY_CAP = 1500
live_files = ['Canais.m3u8', 'CanaisIPTV.m3u8', 'CanaisBR01.m3u8',
              'CanaisBR02.m3u8', 'CanaisBR03.m3u8', 'CanaisBR04.m3u8',
              'MobTV-Extra.m3u8',       # canais abertos/legais agregados do iptv-org
              'MobTV-Agregado.m3u8']    # fontes externas agregadas (scripts/fetch_sources.py)
# Only keep "channel-like" groups (skip the massive VOD-in-channels groups: SÉRIES/FILMES)
for fn in live_files:
    p = os.path.join(repo, fn)
    if not os.path.exists(p) and not os.path.exists(p + '.gz'):
        continue
    for it in parse_m3u(p):
        if not it.get('url') or it['url'] in DEAD:
            continue
        g = it['group'] or 'Diversos'
        gu = g.upper()
        if 'SÉRIE' in gu or 'SERIE' in gu or 'FILME' in gu or 'SERIADO' in gu or 'NOVELA' in gu:
            continue  # these are VOD dumped into channel lists; skip for Live
        logo = best_logo(it['name'], it['logo'])
        cs = slug(g)
        d = live.setdefault(cs, {'label': g, 'items': []})
        if len(d['items']) < LIVE_CAP:
            d['items'].append({'t': it['name'], 'l': logo, 'u': it['url']})
        # bucket por país (independente da categoria; dedup por URL)
        cc = country_of(it.get('id'))
        if cc:
            b = countries.setdefault(cc, {'label': COUNTRY_NAMES.get(cc, cc.upper()), 'items': [], 'seen': set()})
            if it['url'] not in b['seen'] and len(b['items']) < COUNTRY_CAP:
                b['seen'].add(it['url'])
                b['items'].append({'t': it['name'], 'l': logo, 'u': it['url']})

# ---------- Optional TMDB enrichment ----------
tmdb_enrich(movies, series, os.environ.get('TMDB_KEY'))

# ---------- Versões (dublado, legendado, 4K/HDR…) num card só ----------
from versions import merge as merge_versions      # scripts/ já está no sys.path (tmdb_enrich)
for d in series.values():
    for t in d['titles'].values():
        t['eps'].sort(key=lambda x: (x['s'], x['e']))
cards, search_movies = merge_versions({cs: d['items'] for cs, d in movies.items()}, 'movie')
for cs, d in movies.items():
    d['items'] = cards[cs]
cards, search_series = merge_versions({cs: list(d['titles'].values()) for cs, d in series.items()}, 'serie')
for cs, d in series.items():
    d['titles'] = cards[cs]

# ---------- Write output ----------
os.makedirs(out, exist_ok=True)
for sub in ('movies', 'series', 'live'):
    os.makedirs(os.path.join(out, sub), exist_ok=True)

def write(path, obj):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))

catalog = {'movies': [], 'series': [], 'live': []}
prev_movies, prev_series, prev_live = {}, {}, {}

for cs, d in movies.items():
    if not d['items']:
        continue
    write(os.path.join(out, 'movies', cs + '.json'), d['items'])
    catalog['movies'].append({'slug': cs, 'label': d['label'], 'count': len(d['items'])})
    prev_movies[cs] = d['items'][:20]

for cs, d in series.items():
    titles = d['titles']
    if not titles:
        continue
    titles.sort(key=lambda x: x['t'].lower())
    write(os.path.join(out, 'series', cs + '.json'), titles)
    catalog['series'].append({'slug': cs, 'label': d['label'], 'count': len(titles)})
    prev_series[cs] = [{'t': t['t'], 'l': t['l'], 'slug': cs} for t in titles[:20]]

for cs, d in live.items():
    if not d['items']:
        continue
    write(os.path.join(out, 'live', cs + '.json'), d['items'])
    catalog['live'].append({'slug': cs, 'label': d['label'], 'count': len(d['items'])})
    prev_live[cs] = d['items'][:20]

# ---------- Países: canais agrupados por país (via tvg-id), reaproveita live/<slug> ----------
MIN_COUNTRY = 8   # ignora países com pouquíssimos canais
catalog['countries'] = []
for cc, b in countries.items():
    if len(b['items']) < MIN_COUNTRY:
        continue
    cslug = '_country_' + cc
    write(os.path.join(out, 'live', cslug + '.json'), b['items'])
    catalog['countries'].append({'code': cc, 'slug': cslug, 'label': b['label'], 'count': len(b['items'])})
catalog['countries'].sort(key=lambda x: -x['count'])
# Brasil primeiro (público principal), se existir
catalog['countries'].sort(key=lambda x: x['code'] != 'br')

catalog['movies'].sort(key=lambda x: -x['count'])
catalog['series'].sort(key=lambda x: -x['count'])
catalog['live'].sort(key=lambda x: -x['count'])
write(os.path.join(out, 'catalog.json'), catalog)

# ---------- home.json: curated rails + hero ----------
def pick(cats, previews, keywords, fallback_n=6):
    chosen, used = [], set()
    for kw in keywords:
        for c in cats:
            if c['slug'] in used:
                continue
            if kw in c['label'].lower():
                chosen.append(c); used.add(c['slug']); break
    for c in cats:  # fill with biggest remaining
        if len(chosen) >= fallback_n:
            break
        if c['slug'] not in used:
            chosen.append(c); used.add(c['slug'])
    rails = []
    for c in chosen:
        pv = previews.get(c['slug'], [])
        if pv:
            rails.append({'slug': c['slug'], 'label': c['label'], 'count': c['count'], 'items': pv})
    return rails

home = {'hero': [], 'rails_live': [], 'rails_movies': [], 'rails_series': []}
home['rails_live'] = pick(catalog['live'], prev_live,
                          ['globo', 'sportv', 'premiere', 'telecine', 'hbo', 'esporte'], 8)
home['rails_movies'] = pick(catalog['movies'], prev_movies,
                            ['lan', 'ação', 'acao', 'terror', 'coméd', 'comed', 'animação', 'animacao', '4k'], 8)
home['rails_series'] = pick(catalog['series'], prev_series,
                            ['netflix', 'dorama', 'novela', 'crunchy', 'disney', 'max', 'prime', 'turca'], 8)

# hero: take movies from a "lançamentos"-like category (portrait posters)
hero_cat = next((c for c in catalog['movies'] if 'lan' in c['label'].lower()), None) \
           or (catalog['movies'][0] if catalog['movies'] else None)
if hero_cat:
    for m in [m for m in movies[hero_cat['slug']]['items'] if m['l'] or m.get('b')][:10]:
        home['hero'].append({'t': m['t'], 'l': m['l'], 'u': m['u'],
                             'b': m.get('b'), 'o': m.get('o'), 'r': m.get('r'), 'q': m.get('q'),
                             'slug': hero_cat['slug'], 'type': 'movie'})
write(os.path.join(out, 'home.json'), home)

# ---------- search.json: lightweight global title index ----------
# entry = [title, type('m'|'s'|'l'), slug]
search = [[t, 'm', cs] for t, cs in search_movies] + [[t, 's', cs] for t, cs in search_series]
for cs, d in live.items():
    for it in d['items']:
        search.append([it['t'], 'l', cs])
write(os.path.join(out, 'search.json'), search)
print("search entries:", len(search), "| search.json (MB): %.2f" % (os.path.getsize(os.path.join(out, 'search.json')) / 1e6))

# summary
def dsize(p):
    tot = 0
    for root, _, files in os.walk(p):
        for fn in files:
            tot += os.path.getsize(os.path.join(root, fn))
    return tot

print("movies cats:", len(catalog['movies']), "| series cats:", len(catalog['series']), "| live cats:", len(catalog['live']))
print("total movies items:", sum(c['count'] for c in catalog['movies']))
print("total series titles:", sum(c['count'] for c in catalog['series']))
print("total live channels:", sum(c['count'] for c in catalog['live']))
print("out size (MB): %.2f" % (dsize(out) / 1e6))
print("catalog.json (KB): %.1f" % (os.path.getsize(os.path.join(out, 'catalog.json')) / 1e3))
print("home.json (KB): %.1f" % (os.path.getsize(os.path.join(out, 'home.json')) / 1e3))
