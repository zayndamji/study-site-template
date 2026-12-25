"""Spec checking of the circuits package: python3 -m unittest discover packages/circuits/tests"""
import importlib.util
import json
import pathlib
import re
import unittest

PKG = pathlib.Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('circuits_build', PKG / 'build.py')
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)


def divider(**extra):
    spec = {'simulate': 'dc', 'components': [
        {'type': 'voltage', 'id': 'V', 'from': [0, 0], 'to': [0, 2], 'value': 5},
        {'type': 'resistor', 'id': 'R', 'from': [0, 0], 'to': [2, 0], 'value': '1k'},
        {'type': 'resistor', 'id': 'S', 'from': [2, 0], 'to': [2, 2], 'value': '1k'},
        {'type': 'wire', 'from': [2, 2], 'to': [0, 2]},
        {'type': 'ground', 'at': [1, 2]}]}
    spec.update(extra)
    return spec


class CheckSpec(unittest.TestCase):
    def assertProblem(self, spec, pattern):
        problems = build.check_spec(spec)
        self.assertTrue(any(re.search(pattern, p) for p in problems), problems)

    def test_good_spec(self):
        self.assertEqual(build.check_spec(divider()), [])

    def test_example_specs_are_clean(self):
        html = (PKG / 'example.html').read_text(encoding='utf-8')
        specs = re.findall(r'<script type="application/json">(.*?)</script>', html, re.S)
        self.assertGreaterEqual(len(specs), 6)
        for text in specs:
            self.assertEqual(build.check_spec(json.loads(text)), [])

    def test_types_ids_keys(self):
        spec = divider()
        spec['components'][1]['type'] = 'resistr'
        self.assertProblem(spec, 'unknown type')
        spec = divider()
        spec['components'][2]['id'] = 'R'
        self.assertProblem(spec, 'duplicate id "R"')
        spec = divider()
        del spec['components'][2]['id']
        self.assertProblem(spec, 'needs an "id"')
        self.assertProblem(divider(colour='red'), 'unknown key "colour"')
        self.assertProblem(divider(simulate='transient'), 'simulate')

    def test_loose_end_and_ground(self):
        spec = divider()
        spec['components'][3]['to'] = [0, 3]
        self.assertProblem(spec, 'unconnected')
        spec = divider()
        spec['components'].pop()
        self.assertProblem(spec, 'needs a "ground"')

    def test_values_and_nonlinear(self):
        spec = divider()
        spec['components'][1]['value'] = 'big'
        self.assertProblem(spec, 'numeric "value"')
        spec = divider()
        spec['components'][1]['type'] = 'diode'
        del spec['components'][1]['value']
        self.assertProblem(spec, 'cannot be simulated')
        del spec['simulate']
        self.assertEqual(build.check_spec(spec), [])

    def test_references(self):
        self.assertProblem(divider(currents=[{'on': 'nope'}]), '"on" must be')
        spec = divider()
        spec['components'][0] = {'type': 'voltage', 'id': 'V', 'from': [0, 0], 'to': [0, 2], 'kind': 'dependent',
                                 'control': {'voltage': 'Z'}, 'gain': 2}
        self.assertProblem(spec, 'unknown two-terminal part')

    def test_logic_drivers(self):
        spec = {'simulate': 'logic', 'components': [
            {'type': 'input', 'id': 'a', 'at': [0, 0]},
            {'type': 'not', 'id': 'n', 'at': [2, 0]},
            {'type': 'output', 'id': 'y', 'at': [4, 0]}]}
        self.assertEqual(build.check_spec(spec), [])
        spec['components'].append({'type': 'input', 'id': 'b', 'at': [4, 0]})
        self.assertProblem(spec, 'wired together')
        spec['components'] = [{'type': 'output', 'id': 'y', 'at': [4, 0]}, {'type': 'port', 'id': 'p', 'at': [4, 0]}]
        self.assertProblem(spec, 'not driven')

    def test_html_extraction(self):
        class Ctx:
            pass
        out = {'a.html': '<div class="widget circ"><div class="lbl">x</div><script type="application/json">{oops</script></div>'
                         '<div class="circ"></div>'}
        problems = build.check(Ctx(), {'resistorStyle': 'box', 'gateStyle': 'distinctive'}, out)
        self.assertEqual(len(problems), 2)
        self.assertIn('not valid JSON', problems[0])
        self.assertIn('no <script', problems[1])


class FitAndPrecision(unittest.TestCase):
    def test_keys(self):
        parts = [{'type': 'resistor', 'id': 'R', 'from': [0, 0], 'to': [3, 0], 'value': '1k', 'precision': 4},
                 {'type': 'wire', 'from': [0, 0], 'to': [3, 0], 'via': [[0, 2], [3, 2]]}]
        self.assertEqual(build.check_spec({'components': parts, 'fit': 'width', 'precision': 5}), [])
        self.assertEqual(len(build.check_spec({'components': parts, 'fit': 'big', 'precision': 0})), 2)


if __name__ == '__main__':
    unittest.main()
