"""Testes da busca de capas, com os erros reais do catálogo. Rodar: python3 scripts/test_tmdb_match.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tmdb_match as T

P = 'https://image.tmdb.org/t/p/w500/'


def film(i, title, year, votes=50, poster=None, original=None, posters=(), alt=()):
    return {'id': i, 'title': title, 'original_title': original or title, 'release_date': f'{year}-01-01',
            'vote_count': votes, 'poster_path': f'/{poster or "p%d" % i}.jpg', '_posters': posters, '_alt': alt}


class Fake:
    """TMDB de mentira: a busca devolve, na ordem dada, quem tem alguma palavra em comum."""
    def __init__(self, *films):
        self.films = films

    def __call__(self, path, params):
        if path.startswith('/search/'):
            q = set(T.tokens(params['query']))
            hit = [f for f in self.films if q & set(T.tokens(f['title']) + T.tokens(f['original_title']) + T.tokens(' '.join(f['_alt'])))]
            y = params.get('year')
            return {'results': [f for f in hit if not y or f['release_date'].startswith(y)]}
        f = next(f for f in self.films if str(f['id']) == path.rsplit('/', 1)[-1])
        return {'images': {'posters': [{'file_path': f'/{p}.jpg'} for p in f['_posters']]},
                'alternative_titles': {'titles': [{'title': a} for a in f['_alt']]}}


def pick(name, poster, *films):
    return T.match(Fake(*films), 'movie', name, P + poster + '.jpg' if poster else '').get('id')


class Match(unittest.TestCase):
    def test_nome_parecido_nao_vale(self):
        self.assertIsNone(pick('Medo', 'x', film(1, 'Ilha do Medo', 2010, 20000)))
        self.assertIsNone(pick('A Aposta [L]', 'x', film(1, 'A Grande Aposta', 2015, 9000)))
        self.assertIsNone(pick('Apenas uma Noite', 'x', film(1, 'Apenas Mais uma Noite', 2020)))
        self.assertIsNone(pick('Beleza', '', film(1, 'Beleza Americana', 1999, 12000)))

    def test_prefere_o_nome_exato_ao_primeiro_resultado(self):
        self.assertEqual(pick('Adam', '', film(1, 'Adão Negro', 2022, 9000, original='Black Adam'), film(2, 'Adam', 2009)), 2)
        self.assertEqual(pick('A Fera', 'b', film(1, 'A Bela e a Fera', 1991, 9000), film(2, 'A Fera', 2022, poster='b')), 2)
        self.assertEqual(pick('Esqueceram de Mim', 'x', film(1, 'Esqueceram de Mim 3', 1997), film(2, 'Esqueceram de Mim', 1990)), 2)

    def test_ignora_capa_errada_da_lista(self):
        self.assertEqual(pick('K.O.', 'kpop', film(1, 'K.O.', 2025)), 1)
        self.assertEqual(pick('5 - Harry Potter E A Ordem Da Fenix', '60min',
                              film(4, 'Harry Potter e o Cálice de Fogo', 2005), film(5, 'Harry Potter e a Ordem da Fênix', 2007)), 5)

    def test_homonimos(self):
        a, b = film(1, 'A Sogra', 2005, 3000), film(2, 'A Sogra', 1954, 5, posters=('velha',))
        self.assertEqual(pick('A Sogra', 'velha', a, b), 2)            # a capa da lista decide
        self.assertEqual(pick('A Sogra', 'outra', a, b), 1)            # só um é muito conhecido
        c, d = film(3, 'Obsessão', 2026, 90), film(4, 'Obsessão', 2013, 80)
        self.assertIsNone(pick('Obsessão', 'outra', c, d))             # sem certeza
        self.assertEqual(pick('Obsessão (2013)', '', c, d), 4)         # o ano decide

    def test_ano(self):
        self.assertIsNone(pick('O Predador (1987)', '', film(1, 'O Predador', 2018, 5000)))
        self.assertEqual(pick('Conan - 1997', '', film(1, 'Conan', 2011), film(2, 'Conan', 1997)), 2)
        self.assertEqual(pick('Mulher-Maravilha 1984', '', film(1, 'Mulher-Maravilha 1984', 2020)), 1)
        self.assertEqual(pick('Blade Runner 2049', '', film(1, 'Blade Runner 2049', 2017)), 1)

    def test_formatos_da_lista(self):
        self.assertEqual(pick('(Des)controle [Lançamento]', '', film(1, 'Controle Absoluto', 2008), film(2, '(Des)controle', 2025)), 2)
        self.assertEqual(pick('Fascinacao Mortal A Vinganca.11', '', film(1, 'Fascinação Mortal: A Vingança', 2024)), 1)
        alices = film(1, 'Alice', 2010, 90), film(2, 'Alice: Subserviência', 2024, original='Subservience', posters=('sub',))
        self.assertEqual(pick('Alice (Subservience)', 'sub', *alices), 2)
        self.assertIsNone(pick('Alice (Subservience)', '', *alices))
        self.assertEqual(pick('Coração Selvagem - Corazón salvaje', '', film(1, 'Outro Coração', 2000), film(2, 'Coração Bravio', 2009, original='Corazón salvaje')), 2)
        self.assertEqual(pick('Guardiões da Galáxia Vol. 3', '', film(2, 'Guardiões da Galáxia', 2014), film(3, 'Guardiões da Galáxia: Volume 3', 2023)), 3)

    def test_parecido_com_capa_confirmada(self):
        self.assertEqual(pick('Ad Astra', 'ad', film(1, 'Ad Astra: Rumo às Estrelas', 2019, posters=('ad',))), 1)
        self.assertEqual(pick('Cop Land Zona Exclusiva', 'c', film(1, 'Cop Land', 1997, poster='c')), 1)
        self.assertEqual(pick('Barbie a Sereia das Perola', 'b', film(1, 'Barbie: A Sereia das Pérolas', 2014, poster='b')), 1)
        # a capa da lista também erra: pedaço do nome não basta
        for name, other in (('A Outra', 'Uma Batalha Após a Outra'), ('A Onda', 'A Nova Onda do Imperador'),
                            ('O Conde', 'O Conde de Monte Cristo'), ('A Invasão', 'Invasão a Londres'),
                            ('Cinzas', 'Avatar: Fogo e Cinzas'), ('A Fera', 'A Bela e a Fera')):
            self.assertIsNone(pick(name, 'z', film(1, other, 2020, 9000, poster='z')), name)
        self.assertIsNone(pick('Rocky 2', 'r', film(1, 'Rocky 3', 1982, poster='r')))

    def test_nome_alternativo(self):
        self.assertEqual(pick('Wonderland', '', film(1, 'País das Maravilhas', 2003, alt=('Wonderland',))), 1)

    def test_falha_de_rede_nao_vira_cache(self):
        def off(*_): raise ConnectionError
        cache = {}
        self.assertEqual(T.run([('movie', 'Adam', '')], cache, off, 60)['falhas'], 1)
        self.assertEqual(cache, {})

    def test_chave_invalida_interrompe(self):
        def bad(*_): raise T.InvalidKey
        with self.assertRaises(T.InvalidKey):
            T.run([('movie', 'Adam', '')], {}, bad, 60)


if __name__ == '__main__':
    unittest.main()
