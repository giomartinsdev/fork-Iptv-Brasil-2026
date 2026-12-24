"""Junta as versões do mesmo título (dublado, legendado, 4K/HDR…) num card só.

A lista traz cada versão como um título à parte, quase sempre em outra categoria
("Drama", "Legendados", "4K UHD"). Aqui cada categoria fica com 1 card por título, e o
card leva todas as versões: filmes em 'q' [{n,u,t}], séries em 'v' [{n,t,eps}].
A 1ª versão é a da própria categoria e é a que já está em 'u'/'eps' do card.

Nome igual não basta (há filmes diferentes com o mesmo nome): também tem que ser o mesmo
filme no TMDB ('_id') ou, se um deles não foi identificado, ter a mesma capa na lista ('_p').
"""
import re

from tmdb_match import norm

_KIND = {
    'l': 'leg', 'leg': 'leg', 'legendado': 'leg', 'dub': 'dub', 'dublado': 'dub',
    'mex': 'Espanhol (MX)', 'espanhol': 'Espanhol', 'esp': 'Espanhol', 'pt': 'Português (PT)', 'pt-pt': 'Português (PT)',
    '4k': '4K', 'hdr': 'HDR', 'hybrid': 'Hybrid', 'dv': 'Dolby Vision',
    'lançamento': 'Lançamento', 'lancamento': 'Lançamento', 'corte do diretor': 'Corte do diretor',
    'versão estendida': 'Versão estendida', 'preto e branco': 'Preto e branco', 'lib': 'Libras',
    'opção 02': 'Opção 2', 'opcao 2': 'Opção 2', 'vhs special edition': 'VHS',
}
_AUDIO = ('leg', 'dub', 'Espanhol (MX)', 'Espanhol', 'Português (PT)')
_ORDER = ['4K', 'FHD', 'HD', 'HDR', 'Hybrid', 'Dolby Vision']
# a lista tem colchete trocado ("[HDR[", "{Hybrid]"); entre parênteses, só o idioma é etiqueta
_TAG = re.compile(r'[\[{]\s*(' + '|'.join(map(re.escape, sorted(_KIND, key=len, reverse=True))) + r')\s*[\]}\[]'
                  r'|\(\s*(dublado|legendado)\s*\)|[\s\-]+(dublado|legendado)\s*$', re.I)


def split_tags(title):
    """'Filme [L] [HDR]' -> ('Filme', {'leg', 'HDR'})"""
    tags = {_KIND[next(filter(None, m)).lower()] for m in _TAG.findall(title)}
    base = re.sub(r'\s{2,}', ' ', _TAG.sub(' ', title)).strip(' -–')
    return (base, tags) if base else (title, set())


def _clusters(entries):
    """Separa homônimos: por id do TMDB e, sem id, pela capa da lista."""
    out = []
    for e in sorted(entries, key=lambda e: e['id'] is None):          # os identificados primeiro
        for c in out:
            if (e['id'] in c['ids']) if e['id'] is not None else (e['p'] and e['p'] in c['ps']):
                break
        else:
            c = {'ids': set(), 'ps': set(), 'es': []}
            out.append(c)
        c['es'].append(e)
        c['ps'].add(e['p'])
        if e['id'] is not None:
            c['ids'].add(e['id'])
    return [sorted(c['es'], key=lambda e: e['n']) for c in out]


def _label(tags, quality, base):
    audio = next((a for a in _AUDIO if a in tags), None)
    q = [x for x in _ORDER if x in tags or x == quality]
    rest = sorted(t for t in tags if t not in _AUDIO and t not in _ORDER)
    name = {'leg': 'Legendado', 'dub': 'Dublado'}.get(audio, audio) or base
    parts = ([name] if name else []) + ([' '.join(q)] if q else []) + rest
    return ' · '.join(parts) or 'Padrão'


def merge(cats, kind):
    """cats: {slug: [item]}. Devolve ({slug: [card]}, [(título, slug)] p/ a busca, 1 por título)."""
    groups, n = {}, 0
    for cs, items in cats.items():
        for it in items:
            base, tags = split_tags(it['t'])
            groups.setdefault(norm(base) or it['t'], []).append(
                {'n': n, 'cs': cs, 'it': it, 'tags': tags, 'id': it.pop('_id', None), 'p': it.pop('_p', '')})
            n += 1
    cards, search = {cs: [] for cs in cats}, []
    for group in groups.values():
        for es in _clusters(group):
            tagged = set().union(*(e['tags'] for e in es))
            # sem etiqueta ao lado de uma [L]: é a dublada (menos nos nacionais, que já são em português)
            base = '' if 'leg' not in tagged else 'Original' if any(e['cs'] == 'nacionais' for e in es) \
                else '' if any('dub' in e['tags'] for e in es) and any(not e['tags'] for e in es) else 'Dublado'
            vs = []
            for e in es:
                it, uhd = e['it'], '4K' if e['cs'].startswith('4k') else ''
                own = [(v['n'], v['u']) for v in it.get('q', [])] or [('', it.get('u'))]
                for q, media in own:
                    vs.append({'e': e, 'n': _label(e['tags'], uhd or q.replace('SD', ''), base), 't': it['t'],
                               'm': media if kind == 'movie' else it['eps'], 'leg': 'leg' in e['tags']})
            made = []
            for cs in dict.fromkeys(e['cs'] for e in es):
                # dublada antes da legendada; nas séries, a que tem mais episódios na frente
                order = lambda v: (v['leg'], -len(v['m']) if kind == 'serie' else 0)
                mine = sorted((v for v in vs if v['e']['cs'] == cs), key=order)
                rest = sorted((v for v in vs if v['e']['cs'] != cs), key=order)
                names, media, picked = {}, [], []
                for v in mine + rest:
                    if v['m'] in media or (v in rest and v['n'] in names):
                        continue                                     # mesma versão, só repetida em outra categoria
                    media.append(v['m'])
                    names[v['n']] = names.get(v['n'], 0) + 1
                    picked.append((v['n'] + (f" {names[v['n']]}" if names[v['n']] > 1 else ''), v))
                if set(names) == {'Padrão'}:
                    picked = [(f'Opção {i}', v) for i, (_, v) in enumerate(picked, 1)]
                first = picked[0][1]
                card = {k: x for k, x in first['e']['it'].items() if k != 'q'}
                for k in 'lbor':                                      # versão sem capa/sinopse usa a da irmã
                    if not card.get(k):
                        x = next((e['it'][k] for e in es if e['it'].get(k)), None)
                        if x:
                            card[k] = x
                if len(picked) > 1:
                    field, key = ('u', 'q') if kind == 'movie' else ('eps', 'v')
                    card[key] = []
                    for i, (name, v) in enumerate(picked):
                        x = {'n': name}
                        if v['t'] != card['t']:
                            x['t'] = v['t']
                        if kind == 'movie' or i:                      # os episódios da 1ª já estão no card
                            x[field] = v['m']
                        card[key].append(x)
                if kind == 'movie':
                    card['u'] = first['m']
                pos = min(v['e']['n'] for v in mine)
                cards[cs].append((pos, card))
                made.append((first['leg'], cs.startswith('4k'), pos, card['t'], cs))
            search.append(min(made)[2:])
    return ({cs: [c for _, c in sorted(v, key=lambda x: x[0])] for cs, v in cards.items()},
            [(t, cs) for _, t, cs in sorted(search)])
