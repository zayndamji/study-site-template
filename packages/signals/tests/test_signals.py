import importlib.util
import json
import pathlib
import re
import unittest

PKG = pathlib.Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('signals_build', PKG / 'build.py')
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)


class Expressions(unittest.TestCase):
    def test_accepts(self):
        for src in ('1+2*3', '-2^2', '2**-1', 'sin(2*pi*f*t)', 'max(1, mod(t, 4))', '1.5e-3', '.5', ' (1) '):
            build.check_expr(src, ('f', 't'))

    def test_rejects(self):
        for src in ('', '1 +', 'x', 'foo(1)', 'sin(1, 2)', '2 t', '1;2', 'constructor', 'a.b', '(' * 100, '1' * 500, '١'):
            with self.assertRaises(ValueError, msg=src):
                build.check_expr(src, ('t',))


class Specs(unittest.TestCase):
    def test_examples_are_clean(self):
        html = (PKG / 'example.html').read_text(encoding='utf-8')
        self.assertEqual(build.check_html('example.html', html), [])

    def one(self, spec, fragment):
        out = build.check_spec(spec)
        self.assertTrue(any(fragment in p for p in out), f'{fragment!r} not in {out}')

    def test_problems(self):
        self.one({'kind': 'nope'}, '"kind"')
        self.one({'kind': 'wave', 'signal': {'fn': 'sin('}}, 'unexpected end')
        self.one({'kind': 'wave', 'signal': {'type': 'sine', 'freq': 'f0'}}, 'unknown name "f0"')
        self.one({'kind': 'wave', 'signal': {'type': 'sine'}, 'colour': 1}, 'unknown key')
        self.one({'kind': 'wave', 'signal': {'type': 'wobble'}}, 'unknown signal type')
        self.one({'kind': 'spectrum', 'signal': {'type': 'square'}, 'fs': 10, 'sampling': True}, '"sampling"')
        self.one({'kind': 'spectrum', 'signal': {}}, 'needs "fs"')
        self.one({'kind': 'response', 'num': [1], 'den': [0, 0]}, 'all zeros')
        self.one({'kind': 'response', 'poles': [[-1, 2]]}, 'conjugate')
        self.one({'kind': 'response', 'domain': 'z', 'b': [1]}, 'needs "fs"')
        self.one({'kind': 'timing', 'lanes': [{'name': 'a', 'bits': '012'}]}, 'bits')
        self.one({'kind': 'timing', 'lanes': [{'name': 'a', 'clock': True}, {'name': 'a', 'clock': True}]}, 'two lanes')
        self.one({'kind': 'timing', 'lanes': [{'name': 'a', 'clock': True}],
                  'arrows': [{'from': ['a', 1], 'to': ['b', 2]}]}, 'no lane')
        self.one({'kind': 'convolve', 'x': [1], 'h': {'values': []}}, 'h must be')
        self.one({'kind': 'convolve', 'mode': 'continuous', 'x': {}, 'h': {}}, 'needs "t"')
        self.one({'kind': 'wave', 'signal': {}, 'params': [{'name': 't', 'value': 1, 'min': 0, 'max': 2}]}, '"name"')

    def test_markup(self):
        self.assertIn('not valid JSON', build.check_html('a.html', '<div class="widget sig"><script type="application/json">{</script></div>')[0])
        self.assertIn('without', build.check_html('a.html', '<div class="widget sig"><div class="lbl">x</div></div>')[0])
        self.assertEqual(build.check_html('a.html', '<div class="widget signal-box"></div>'), [])


class Package(unittest.TestCase):
    def test_every_option_used(self):
        meta = json.loads((PKG / 'package.json').read_text(encoding='utf-8'))
        code = ''.join((PKG / f).read_text(encoding='utf-8') for f in meta['js'] + ['build.py'])
        unused = [k for k in meta['options'] if not re.search(r"(O\.|t\('|'|get\(')" + k + r'\b|\b' + k + r"':", code)]
        self.assertEqual(unused, [])


class FunctionKind(unittest.TestCase):
    def problems(self, **spec):
        base = {'kind': 'function', 'x': {'var': 'R', 'range': [1, 10]}, 'fn': '2 * R'}
        base.update(spec)
        return build.check_spec({k: v for k, v in base.items() if v is not None})

    def test_good(self):
        self.assertEqual(self.problems(), [])
        self.assertEqual(self.problems(fn=None, curves=[{'fn': 'R^2', 'label': 'a'}], marks=[{'at': 3}], y={'unit': 'W'}), [])

    def test_bad(self):
        self.assertTrue(self.problems(x=None))
        self.assertTrue(self.problems(x={'var': 'R'}))
        self.assertTrue(self.problems(x={'var': 'R', 'range': [0, 1], 'log': True}))
        self.assertTrue(self.problems(fn='R + q'))
        self.assertTrue(self.problems(curves=[{'fn': 'R'}]))  # both fn and curves
        self.assertTrue(self.problems(params=[{'name': 'R', 'value': 1, 'min': 0, 'max': 2}]))
        self.assertTrue(self.problems(marks=[{'label': 'x'}]))


if __name__ == '__main__':
    unittest.main()
