"""Run: python3 -m unittest discover -s packages/bits-registers/tests"""
import json
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import build  # noqa: E402


class Specs(unittest.TestCase):
    def says(self, kind, spec, *parts):
        found = build.check_spec(kind, spec)
        for part in parts:
            self.assertTrue(any(part in p for p in found), f'{part!r} not in {found}')

    def test_example_is_clean(self):
        html = (pathlib.Path(__file__).resolve().parent.parent / 'example.html').read_text(encoding='utf-8')
        self.assertEqual(build.check_html('example.html', html), [])

    def test_number(self):
        self.assertEqual(build.number('-0x10'), -16)
        self.assertEqual(build.number('0b1_01'), 5)
        self.assertEqual(build.number('010'), 10)
        self.assertIsNone(build.number(2 ** 60))
        self.assertIsNone(build.number(1.5))

    def test_bits(self):
        self.says('br-bits', {'width': 65}, 'width must be')
        self.says('br-bits', {'value': 256}, 'does not fit in 8 bits')
        self.says('br-bits', {'fields': [{'name': 'a', 'from': 0, 'to': 3}, {'name': 'b', 'from': 3, 'to': 4}]},
                  'overlaps field a at bit 3')
        self.says('br-bits', {'fields': [{'name': 'a', 'from': 0, 'to': 1, 'enum': {'4': 'x'}}]}, 'enum value')
        self.says('br-bits', {'colour': 1}, 'unknown key "colour"')

    def test_float_arith_bytes(self):
        self.says('br-float', {'format': 'binary8'}, 'must be one of')
        self.says('br-float', {'value': 'ten'}, 'must be a decimal')
        self.says('br-arith', {'op': 'mul', 'a': 999}, 'unknown operation', 'does not fit')
        self.says('br-bytes', {'data': 'xy'}, '"data" must be bytes')
        self.says('br-bytes', {'data': '00 11', 'highlights': [{'from': 1, 'to': 2, 'label': 'x'}], 'order': 'middle'},
                  'inside the 2 bytes', '"order"')

    def test_registers(self):
        spec = {'registers': [{'name': 'a', 'width': 8, 'views': [{'name': 'a', 'bits': 4}, {'name': 'h', 'from': 4, 'to': 8}]}],
                'code': 'x\ny', 'steps': [{'line': 3, 'set': {'b': 1, 'a': 300}, 'flags': {'Z': 1}}]}
        self.says('br-regs', spec, 'used twice', 'view \'h\'', 'is not a line', "unknown register 'b'",
                  'does not fit in 8 bits', "unknown flag 'Z'")

    def test_html(self):
        bad = '<div class="widget br-bits"><script type="application/json">{</script></div>'
        self.assertIn('not valid JSON', build.check_html('p.html', bad)[0])
        self.assertIn('no <script', build.check_html('p.html', '<div class="br-regs"><div></div></div>')[0])
        good = '<div class="br-bits"><div class="lbl">x</div><script type="application/json">%s</script></div>'
        self.assertEqual(build.check_html('p.html', good % json.dumps({'width': 4})), [])


if __name__ == '__main__':
    unittest.main()
