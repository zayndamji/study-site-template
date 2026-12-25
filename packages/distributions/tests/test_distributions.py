"""python3 -m unittest discover packages/distributions/tests"""
import importlib.util
import json
import pathlib
import unittest

HERE = pathlib.Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('distributions_build', HERE / 'build.py')
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)
DEFAULTS = {k: v['default'] for k, v in json.loads((HERE / 'package.json').read_text(encoding='utf-8'))['options'].items()}


def page(spec):
    text = spec if isinstance(spec, str) else json.dumps(spec)
    return f'<div class="widget dist-explorer"><div class="lbl">x</div><script type="application/json">{text}</script></div>'


def problems(spec):
    return build.check(None, DEFAULTS, {'unit-01.html': page(spec)})


class CheckTests(unittest.TestCase):
    def test_example_is_clean(self):
        html = (HERE / 'example.html').read_text(encoding='utf-8')
        self.assertEqual(build.check(None, DEFAULTS, {'unit-01.html': html}), [])

    def test_bad_specs(self):
        good = {'name': 'poisson', 'params': {'lambda': 3}}
        cases = [
            '{not json',
            {'dist': {'name': 'poison'}},
            {'dist': {'name': 'poisson', 'params': {'lambda': -1}}},
            {'dist': {'name': 'binomial', 'params': {'n': 1.5}}},
            {'dist': {'name': 'exponential', 'params': {'rate': 1, 'scale': 1}}},
            {'dist': good, 'colour': 'red'},
            {'dist': good, 'query': {'type': 'atmost'}},
            {'dist': good, 'query': {'type': 'quantile', 'p': 2}},
            {'dist': good, 'compare': {'match': 'gamma'}},
            {'dist': good, 'presets': [{'label': 'a', 'params': {'lambda': 0}}]},
            {'dist': good, 'data': {'values': []}},
            {'dist': good, 'x': [3, 1]},
            {'dist': {'name': 'table', 'params': {'values': [1], 'probs': [0.5]}}},
        ]
        for spec in cases:
            with self.subTest(spec=spec):
                self.assertTrue(problems(spec))

    def test_missing_script(self):
        out = build.check(None, DEFAULTS, {'a.html': '<div class="widget dist-explorer"></div>'})
        self.assertEqual(len(out), 1)


if __name__ == '__main__':
    unittest.main()
