"""Casa títulos da lista com o TMDB, só aceitando quando há certeza de que é o mesmo título.

Antes o build usava o 1º resultado da busca às cegas: "Adam" virava "Adão Negro",
"Medo" virava "Ilha do Medo" (capa, sinopse e nota do filme errado). Regras de agora:

  1. o nome tem que bater (título em português, original ou alternativo do TMDB);
  2. vários filmes com o mesmo nome: vale o ano da lista e, sem ano, a capa da lista
     (ela pertence a qual deles?); sem isso, só um que seja muito mais conhecido;
  3. mesmo nome com outra grafia ou subtítulo só é aceito se a capa da lista for daquele filme;
  4. sem certeza -> {'x': 1}: o build não usa capa/sinopse do TMDB.

Falha de rede NÃO vira "não encontrado": fica fora do cache e é tentada na próxima vez.
"""
import datetime
import difflib
import json
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

IMG = 'https://image.tmdb.org/t/p/'
MAX_DETAILS = 6            # quantos candidatos abrimos p/ comparar capas e nomes alternativos


class InvalidKey(Exception):
    pass


# ---------- texto ----------
_FOLD = str.maketrans({'ı': 'i', 'ø': 'o', 'Ø': 'o', 'ł': 'l', 'ß': 'ss', 'æ': 'ae', '&': ' e '})
_ROMAN = {'ii': '2', 'iii': '3', 'iv': '4', 'vi': '6', 'vii': '7', 'viii': '8', 'ix': '9'}
_WORD = {'volume': 'vol', 'pt': 'parte', 'part': 'parte'}


def tokens(s):
    s = unicodedata.normalize('NFKD', (s or '').translate(_FOLD))
    s = ''.join(c for c in s if not unicodedata.combining(c)).casefold()
    out = re.findall(r'[^\W_]+', s)
    return [_WORD.get(w, _ROMAN.get(w, w)) for w in out]


def norm(s):
    return ''.join(tokens(s))


def stem(url):
    """Identidade da capa: nome do arquivo, sem tamanho nem extensão."""
    return (url or '').rsplit('/', 1)[-1].split('.', 1)[0]


_TAGS = re.compile(r'(?:[\s\-]+(?:dublado|legendado|dub|leg|4k|uhd|fhd|hd|sd|hdr|hybrid))+\s*$', re.I)


def _year_ok(y):
    return 1900 <= int(y) <= datetime.date.today().year + 1


def attempts(name):
    """Buscas a tentar, da mais fiel à mais frouxa: [(texto, ano, é_pedaço)]."""
    s = re.sub(r'\[[^\]]*\]', ' ', name).replace('_', ' ')
    s = re.sub(r'(?<=[^\W\d])\.\d+\s*$', '', s.strip())          # "Filme.11" (cópias numeradas)
    year, extra = '', ''
    m = re.search(r'\s\(([^)]*)\)\s*(?:\(\d+\))?\s*$', s)        # só parênteses no fim: "(Des)controle" é título
    if m:
        inner = m.group(1).strip()
        s = s[:m.start()]
        if re.fullmatch(r'\d{4}', inner) and _year_ok(inner):
            year = inner
        elif len(inner) > 3 and not inner.isdigit():
            extra = inner
    s = re.sub(r'\s{2,}', ' ', _TAGS.sub('', s)).strip(' -–:·')
    # "Alice (Subservience)": o parêntese diz qual Alice é; sozinhos, os dois nomes são só pista
    out = [(extra, year, True)] if extra else []
    out.append((s, year, bool(extra)))
    base = re.sub(r'^\d{1,3}\s*[-–]\s+', '', s)                  # "5 - Harry Potter…"
    if base != s:
        out.append((base, year, bool(extra)))
    m = re.search(r'^(.*\S)\s*[-–\s]\s*((?:19|20)\d{2})$', base)  # "Conan - 1997"
    if m and _year_ok(m.group(2)):
        out.append((m.group(1).strip(' -–'), m.group(2), False))
    parts = [p.strip() for p in re.split(r'\s+[-–]\s*|\s*[-–]\s+', base) if p.strip()]
    if len(parts) > 1:                                           # "Coração Selvagem - Corazón Salvaje"
        out += [(p, year, True) for p in reversed(parts) if len(norm(p)) > 3 and not p.isdigit()]
    seen, uniq = set(), []
    for a in out:
        if a[0] and a[:2] not in seen:
            seen.add(a[:2])
            uniq.append(a)
    return uniq


def similar(name, tmdb):
    """Mesmo título com grafia ou subtítulo diferente. Só vale SE a capa da lista confirmar.

    Um pedaço qualquer do nome não serve: a capa da lista também foi escolhida por busca
    frouxa, e "A Outra" vinha com a de "Uma Batalha Após a Outra".
    """
    ta, tb = tokens(name), tokens(tmdb)
    if not ta or not tb or {w for w in ta if w.isdigit()} != {w for w in tb if w.isdigit()}:
        return False
    if ta[:len(tb)] == tb:                                       # lista: "Cop Land Zona Exclusiva"
        return True
    if norm(re.split(r':|\s[-–]\s', tmdb)[0]) == norm(name):     # TMDB: "Ad Astra: Rumo às Estrelas"
        return True
    return difflib.SequenceMatcher(None, ''.join(ta), ''.join(tb)).ratio() >= .85


# ---------- decisão ----------
def _names(c):
    return {norm(c.get(k)) for k in ('title', 'name', 'original_title', 'original_name')} - {''}


def _year(c):
    return (c.get('release_date') or c.get('first_air_date') or '')[:4]


def pack(c):
    p, b = c.get('poster_path'), c.get('backdrop_path')
    return {
        'id': c['id'],
        'n': c.get('title') or c.get('name') or '',             # p/ conferir depois o que casou
        'l': IMG + 'w500' + p if p else None,
        'b': IMG + 'w1280' + b if b else None,
        'o': (c.get('overview') or '').strip(),
        'r': round(c.get('vote_average') or 0, 1),
        'y': _year(c),
    }


def match(api, kind, name, list_poster=''):
    """api(path, params) -> dict. Devolve o registro do TMDB ou {'x': 1} se não houver certeza."""
    want = stem(list_poster) if 'tmdb.org' in (list_poster or '') else ''
    details = {}

    def detail(c):
        if c['id'] not in details:
            details[c['id']] = api(f"/{kind}/{c['id']}", {'append_to_response': 'images,alternative_titles'}) or {}
        return details[c['id']]

    def owns(c):
        """A capa da lista é deste título?"""
        if not want:
            return False
        if stem(c.get('poster_path')) == want:
            return True
        return any(stem(p.get('file_path')) == want for p in (detail(c).get('images') or {}).get('posters', []))

    def alt_names(c):
        a = detail(c).get('alternative_titles') or {}
        return {norm(x.get('title')) for x in a.get('titles') or a.get('results') or []} - {''}

    for text, year, piece in attempts(name):
        q = norm(text)
        params = {'query': text, 'language': 'pt-BR', 'include_adult': 'false'}
        found = (api(f'/search/{kind}', params) or {}).get('results') or []
        if year and not any(_year(c)[:4] == year for c in found):
            params['year' if kind == 'movie' else 'first_air_date_year'] = year
            found += (api(f'/search/{kind}', params) or {}).get('results') or []
        if year:      # com ano na lista, outro ano é outro filme (±1: estreia lá fora x no Brasil)
            found = [c for c in found if _year(c) and abs(int(_year(c)) - int(year)) <= 1]
            found.sort(key=lambda c: _year(c) != year)
        if not found or not q:
            continue

        exact = [c for c in found if q in _names(c)]
        if not exact:
            exact = [c for c in found[:3] if q in alt_names(c)]
        if exact:
            if len(exact) == 1 and (not piece or len(tokens(text)) > 1 or owns(exact[0])):
                return pack(exact[0])
            ranked = sorted(exact, key=lambda c: -(c.get('vote_count') or 0))
            for c in sorted(ranked[:MAX_DETAILS], key=lambda c: stem(c.get('poster_path')) != want):
                if owns(c):
                    return pack(c)
            if not piece:
                if year:
                    same = [c for c in exact if _year(c) == year]
                    if len(same) == 1:
                        return pack(same[0])
                first = ranked[0].get('vote_count') or 0
                second = (ranked[1].get('vote_count') or 0) if len(ranked) > 1 else 0
                if len(ranked) > 1 and first >= 100 and first >= 10 * second:
                    return pack(ranked[0])
        if want:
            near = [c for c in found if c not in exact and any(similar(text, c.get(k) or '') for k in ('title', 'name', 'original_title', 'original_name'))]
            for c in near[:MAX_DETAILS]:
                if owns(c):
                    return pack(c)
    return {'x': 1}


# ---------- rede ----------
class Client:
    """Cliente mínimo do TMDB: aceita a chave v3 (API Key) ou o token v4 (começa com 'eyJ')."""

    def __init__(self, key, rps=35):
        self.key, self.gap = key.strip(), 1 / rps
        self.lock, self.next = threading.Lock(), 0.0

    def __call__(self, path, params):
        params, headers = dict(params), {'Accept': 'application/json'}
        if self.key.startswith('eyJ'):
            headers['Authorization'] = 'Bearer ' + self.key
        else:
            params['api_key'] = self.key
        req = urllib.request.Request('https://api.themoviedb.org/3' + path + '?' + urllib.parse.urlencode(params), headers=headers)
        for i in range(5):
            with self.lock:
                now = time.monotonic()
                at = self.next = max(now, self.next + self.gap)
            time.sleep(at - now)
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    return json.load(r)
            except urllib.error.HTTPError as e:
                if e.code == 401:
                    raise InvalidKey('o TMDB recusou a chave (401)') from None
                if e.code == 404:
                    return {}
                wait = int(e.headers.get('Retry-After') or 0) if e.code == 429 else 0
                time.sleep(min(30, max(wait, 1 + i)))
            except (OSError, ValueError):
                time.sleep(1 + i)
        raise ConnectionError('TMDB indisponível')     # sem a URL: ela carrega a chave


# ---------- lote ----------
def cache_key(kind, name, poster):
    return f'{kind}|{name}|{stem(poster)}'


def load(path):
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    return {}


def save(path, cache):
    """Uma entrada por linha, em ordem: o diff do git mostra só o que mudou."""
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write('{\n' + ',\n'.join(
            json.dumps(k, ensure_ascii=False) + ':' + json.dumps(cache[k], ensure_ascii=False, separators=(',', ':'))
            for k in sorted(cache)) + '\n}\n')
    os.replace(tmp, path)


def run(tasks, cache, api, budget_s, workers=20):
    """tasks: [(kind, nome, capa_da_lista)]. Completa o cache até acabar o tempo."""
    from concurrent.futures import ThreadPoolExecutor
    todo = [t for t in dict.fromkeys(tasks) if cache_key(*t) not in cache]
    end, stats, fatal = time.monotonic() + budget_s, {'novos': 0, 'falhas': 0, 'adiados': 0}, []

    def work(t):
        if fatal or time.monotonic() > end:
            return t, None, 'adiados'
        try:
            return t, match(api, *t), 'novos'
        except InvalidKey as e:
            fatal.append(e)
            return t, None, 'falhas'
        except ConnectionError:
            return t, None, 'falhas'

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for n, (t, r, st) in enumerate(ex.map(work, todo), 1):
            stats[st] += 1
            if r is not None:
                cache[cache_key(*t)] = r
            if n % 2000 == 0:
                print(f'  … {n}/{len(todo)} {stats}', flush=True)
    if fatal:
        raise fatal[0]
    return stats
