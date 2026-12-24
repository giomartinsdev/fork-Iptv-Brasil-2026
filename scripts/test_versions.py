"""Testes da junção de versões. Rodar: python3 scripts/test_versions.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from versions import merge, split_tags


def f(t, u, i=None, p='', **k):
    return {'t': t, 'l': k.pop('l', 'capa'), 'u': u, '_id': i, '_p': p, **k}


def names(card):
    return [(v['n'], v['u']) for v in card.get('q', [])]


class Versions(unittest.TestCase):
    def test_etiquetas(self):
        self.assertEqual(split_tags('A Caminho do Verão [HDR['), ('A Caminho do Verão', {'HDR'}))
        self.assertEqual(split_tags('Mistério em Paris {Hybrid]'), ('Mistério em Paris', {'Hybrid'}))
        self.assertEqual(split_tags('Alex ( legendado )'), ('Alex', {'leg'}))
        self.assertEqual(split_tags('Ad Astra Legendado'), ('Ad Astra', {'leg'}))
        for t in ('(Des)controle', '[REC]', 'It [Parte 2]', 'O Dublado Errado', 'Hellboy (2004)'):
            self.assertEqual(split_tags(t), (t, set()))

    def test_junta_entre_categorias(self):
        c, s = merge({'legendados': [f('Foo [L]', 'l', 1)], 'drama': [f('Foo', 'd', 1)], '4k-uhd': [f('Foo [HDR]', 'h', 1)]}, 'movie')
        self.assertEqual(names(c['drama'][0]), [('Dublado', 'd'), ('Dublado · 4K HDR', 'h'), ('Legendado', 'l')])
        self.assertEqual(c['legendados'][0]['u'], 'l')               # em "Legendados", a legendada vem primeiro
        self.assertEqual(c['4k-uhd'][0]['u'], 'h')
        self.assertEqual(s, [('Foo', 'drama')])                      # 1 resultado na busca

    def test_mesma_categoria_vira_um_card(self):
        c, _ = merge({'drama': [f('Foo [L]', 'l', 1), f('Bar', 'b', 2), f('Foo', 'd', 1)]}, 'movie')
        self.assertEqual([x['t'] for x in c['drama']], ['Foo', 'Bar'])

    def test_homonimos_ficam_separados(self):
        c, s = merge({'drama': [f('A Fuga', 'a', 1)], 'legendados': [f('A Fuga [L]', 'b', 2)]}, 'movie')
        self.assertNotIn('q', c['drama'][0])
        self.assertEqual(len(s), 2)
        c, _ = merge({'drama': [f('A Onda', 'a', 1, 'x')], 'legendados': [f('A Onda [L]', 'b', None, 'y')]}, 'movie')
        self.assertNotIn('q', c['drama'][0])

    def test_sem_id_vale_a_capa_da_lista(self):
        c, _ = merge({'drama': [f('Foo', 'a', None, 'x', l='')], 'legendados': [f('Foo [L]', 'b', 1, 'x', o='sinopse')]}, 'movie')
        self.assertEqual(names(c['drama'][0]), [('Dublado', 'a'), ('Legendado', 'b')])
        self.assertEqual((c['drama'][0]['l'], c['drama'][0]['o']), ('capa', 'sinopse'))

    def test_nomes_das_versoes(self):
        c, _ = merge({'nacionais': [f('Foo', 'a', 1), f('Foo [L]', 'b', 1)]}, 'movie')
        self.assertEqual(names(c['nacionais'][0]), [('Original', 'a'), ('Legendado', 'b')])
        c, _ = merge({'acao': [f('Foo', 'a', 1), f('Foo [Lançamento]', 'b', 1)]}, 'movie')
        self.assertEqual(names(c['acao'][0]), [('Padrão', 'a'), ('Lançamento', 'b')])
        c, _ = merge({'acao': [f('Foo', 'a', 1, q=[{'n': 'SD', 'u': 'a'}, {'n': 'SD', 'u': 'b'}])]}, 'movie')
        self.assertEqual(names(c['acao'][0]), [('Opção 1', 'a'), ('Opção 2', 'b')])

    def test_series(self):
        s = lambda t, u: {'t': t, 'l': '', 'eps': [{'s': 1, 'e': 1, 'u': u}], '_id': 7, '_p': ''}
        c, _ = merge({'max': [s('Foo', 'd'), s('Foo [L]', 'l')]}, 'serie')
        self.assertEqual(len(c['max']), 1)
        self.assertEqual(c['max'][0]['v'], [{'n': 'Dublado'}, {'n': 'Legendado', 't': 'Foo [L]', 'eps': [{'s': 1, 'e': 1, 'u': 'l'}]}])


if __name__ == '__main__':
    unittest.main()
