import importlib.util
import itertools
import json
import pathlib
import random
import unittest

PKG = pathlib.Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('notation_build', PKG / 'build.py')
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)
OPTS = {k: v['default'] for k, v in json.loads((PKG / 'package.json').read_text(encoding='utf-8'))['options'].items()}


def cover(values):
    return [build.cube_cells(c) for c in build.minimal_cover(list(values))]


class Logic(unittest.TestCase):
    def test_gray(self):
        self.assertEqual(build.gray(2), [0, 1, 3, 2])

    def test_known_covers(self):
        # majority of three: AB + AC + BC
        self.assertEqual(cover('00010111'), [[3, 7], [5, 7], [6, 7]])
        # the four corners of a 4-variable map are one group (B'D')
        four = ['1' if m in (0, 2, 8, 10) else '0' for m in range(16)]
        self.assertEqual(cover(four), [[0, 2, 8, 10]])
        self.assertEqual(build.literals((0, 0b1010), 'ABCD'), [('B', True), ('D', True)])
        # exclusive or has no groups larger than one cell
        self.assertEqual(cover('0110'), [[1], [2]])
        # don't cares enlarge a group but need no cover of their own
        self.assertEqual(cover('01XX'), [[1, 3]])
        self.assertEqual(cover('000X'), [])
        self.assertEqual(cover('1111'), [[0, 1, 2, 3]])

    def test_every_cover_is_the_function(self):
        rng = random.Random(1)
        for _ in range(300):
            values = [rng.choice('01X') for _ in range(16)]
            covered = {m for cells in cover(values) for m in cells}
            self.assertTrue({m for m in range(16) if values[m] == '1'} <= covered)
            self.assertFalse({m for m in range(16) if values[m] == '0'} & covered)

    def test_groups_are_rectangles(self):
        self.assertEqual(build.as_cube([0, 2, 8, 10]), (0, 10))
        self.assertIsNone(build.as_cube([0, 3]))
        self.assertIsNone(build.as_cube([0, 1, 2]))

    def test_wrapping(self):
        self.assertEqual(build.runs({0, 3}, 4), [(0, 0, True, False), (3, 3, False, True)])
        self.assertEqual(build.runs({1, 2}, 4), [(1, 2, False, False)])
        self.assertEqual(build.runs({0, 1, 2, 3}, 4), [(0, 3, False, False)])


class Specs(unittest.TestCase):
    def test_render(self):
        out = build.render_kmap({'variables': ['A', 'B', 'C', 'D'], 'minterms': [0, 2, 8, 10]}, OPTS)
        self.assertIn('wrapping round the edge', out)
        self.assertIn('class="kmap-not">B</span>', out)
        self.assertEqual(out.count('kmap-cell'), 16)
        partial = build.render_kmap({'variables': ['A', 'B'], 'minterms': [1, 2], 'groups': [{'cells': [1], 'label': '<m1>'}]}, OPTS)
        self.assertNotIn('kmap-sum', partial)
        self.assertIn('&lt;m1&gt;', partial)

    def test_errors(self):
        base = {'variables': ['A', 'B']}
        for spec in ({'variables': ['A']}, base, dict(base, minterms=[4]), dict(base, values='011'),
                     dict(base, minterms=[1], dontCares=[1]), dict(base, minterms=[1], groups=[{'cells': [0]}]),
                     dict(base, minterms=[1, 2], groups=[{'cells': [1, 2]}]), dict(base, minterms=[1], extra=1)):
            with self.assertRaises(ValueError, msg=spec):
                build.render_kmap(spec, OPTS)

    def test_finalize(self):
        warnings = []
        ctx = type('C', (), {'warn': lambda self, m: warnings.append(m)})()
        outputs = {'a.html': '<div class="kmap"><script type="application/json">{"variables":["A","B"],"minterms":[1]}</script></div>',
                   'b.html': '<div class="kmap"><script type="application/json">{oops}</script></div>'}
        build.finalize(ctx, OPTS, outputs)
        self.assertIn('kmap-svg', outputs['a.html'])
        self.assertIn('kmap-error', outputs['b.html'])
        self.assertEqual(len(warnings), 1)


if __name__ == '__main__':
    unittest.main()
