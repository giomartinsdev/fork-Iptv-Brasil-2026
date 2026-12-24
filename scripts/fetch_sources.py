#!/usr/bin/env python3
"""Baixa as fontes abertas/FAST/agregadoras aprovadas e gera
MobTV-Agregado.m3u8.gz — consumido pelo build.py junto das listas locais.

Só agrega LINKS externos (canais ao vivo + rádios): o vídeo fica no servidor da
fonte/CDN, nada passa pelo nosso hosting. Resiliente: fonte que falhar é pulada.
Dedup por URL entre todas as fontes.

Uso: python3 -I scripts/fetch_sources.py [repo_dir]
"""
import sys, os, gzip, re, urllib.request

repo = sys.argv[1] if len(sys.argv) > 1 else '.'
OUT = os.path.join(repo, 'MobTV-Agregado.m3u8.gz')

# (url, group_override|None). group_override força o group-title (p/ YouTube/rádios
# que vêm sem categoria útil); None mantém o group-title original da fonte.
SOURCES = [
    ("https://iptv-org.github.io/iptv/countries/br.m3u", None),
    ("https://iptv-org.github.io/iptv/languages/por.m3u", None),
    ("https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8", None),
    ("https://raw.githubusercontent.com/dhasap/dhanytv/main/dhanytv.m3u", None),
    ("https://raw.githubusercontent.com/walacesssantos-TCX/iptv-brasil/main/canais.m3u", None),
    ("https://raw.githubusercontent.com/rmf191084-byte/lista-iptv-brasil-gratuita/main/lista.m3u", None),
    ("https://raw.githubusercontent.com/benmoose39/YouTube_to_m3u/main/youtube.m3u", "YouTube Ao Vivo"),
    ("https://raw.githubusercontent.com/rmf191084-byte/lista-iptv-brasil-gratuita/main/radios_brasil.m3u", "Rádios Brasil"),
]

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read().decode('utf-8', 'replace')


def parse(text):
    """Yield (linha #EXTINF, url) de um texto m3u."""
    cur = None
    for line in text.splitlines():
        line = line.rstrip()
        if line.startswith('#EXTINF'):
            cur = line
        elif line and not line.startswith('#') and cur:
            yield cur, line.strip()
            cur = None


def set_group(extinf, group):
    if 'group-title="' in extinf:
        return re.sub(r'group-title="[^"]*"', f'group-title="{group}"', extinf)
    # injeta o group-title logo após a duração (#EXTINF:-1 ...)
    m = re.match(r'(#EXTINF:-?\d+)(.*)', extinf)
    if m:
        return f'{m.group(1)} group-title="{group}"{m.group(2)}'
    return extinf


def main():
    seen = set()
    out = ['#EXTM3U']
    total = 0
    for url, grp in SOURCES:
        try:
            txt = fetch(url)
            c = 0
            for extinf, u in parse(txt):
                if not u.lower().startswith(('http://', 'https://')):
                    continue
                if u in seen:
                    continue
                seen.add(u)
                if grp:
                    extinf = set_group(extinf, grp)
                out.append(extinf)
                out.append(u)
                c += 1
            total += c
            print(f"ok   {c:6d}  {url}", flush=True)
        except Exception as e:
            print(f"SKIP       {url}  ({e})", flush=True)

    data = '\n'.join(out) + '\n'
    with gzip.open(OUT, 'wt', encoding='utf-8') as f:
        f.write(data)
    print(f"\nAgregado: {total} canais únicos -> {OUT} ({os.path.getsize(OUT)/1e6:.2f} MB gz)")
    if total == 0:
        sys.exit("ERRO: nenhuma fonte respondeu — não sobrescrevo com lista vazia útil")


if __name__ == '__main__':
    main()
