"""Tests of the answer-check build checks. Run: python3 -m unittest discover -s packages/answer-check/tests"""
import importlib.util
from pathlib import Path
import unittest

_spec = importlib.util.spec_from_file_location('ac_build', Path(__file__).resolve().parents[1] / 'build.py')
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)

OPTS = {'decimal': 'point', 'siPrefixes': False}


def run(body, wid='w', extra=None, opts=OPTS):
    html = f'<div class="widget ac" data-id="{wid}">{body}</div>'
    outputs = {'a.html': html}
    outputs.update(extra or {})
    return build.check(None, opts, outputs)


def numeric(attrs):
    return f'<div class="ac-q" data-type="numeric" {attrs}><p>q</p></div>'


class Numbers(unittest.TestCase):
    def test_spellings(self):
        for text, value in [('3/4', 0.75), ('1 1/2', 1.5), ('1.2e-3', 0.0012), ('1.2×10^-3', 0.0012),
                            ('1.2 x 10⁻³', 0.0012), ('−4', -4), ('1,234.5', 1234.5), ('.5', 0.5), ('10^3', 1000)]:
            got = build.parse_number(text)
            self.assertIsNotNone(got, text)
            self.assertAlmostEqual(got[0], value, places=12, msg=text)

    def test_rejected(self):
        for text in ['1,5', '1.2.3', 'abc', '', '1/0', '12 34']:
            self.assertIsNone(build.parse_number(text), text)


class Checks(unittest.TestCase):
    def assert_one(self, problems, needle):
        self.assertTrue(any(needle in p for p in problems), problems)

    def test_good(self):
        self.assertEqual(run(numeric('data-answer="4.7 kΩ" data-unit="Ω|ohm" data-si="true" data-rel-tol="1%"')), [])
        self.assertEqual(run(numeric('data-answer="$5" data-unit="$"')), [])
        self.assertEqual(run(numeric('data-answer="25%"')), [])

    def test_numeric_errors(self):
        self.assert_one(run(numeric('data-answer="ten"')), 'not a number')
        self.assert_one(run(numeric('data-answer="5 V" data-unit="A"')), 'not one of its units')
        self.assert_one(run(numeric('data-answer="5" data-tol="-1"')), 'data-tol')
        self.assert_one(run(numeric('data-answer="5" data-rel-tol="5"')), '100%')
        self.assert_one(run(numeric('data-answer="5" data-tolerance="1"')), 'not used')
        self.assert_one(run(numeric('data-answer="5" data-si="yes"')), '"true" or "false"')
        self.assert_one(run(numeric('')), 'no data-answer')

    def test_lists(self):
        opts = '<ul class="ac-opts"><li data-v="a">A</li><li data-v="b">B</li></ul>'
        self.assertEqual(run(f'<div class="ac-q" data-type="multi" data-answer="a">{opts}</div>'), [])
        self.assert_one(run(f'<div class="ac-q" data-type="multi" data-answer="c">{opts}</div>'), 'not among')
        items = '<ol class="ac-items"><li data-v="a">A<li data-v="b">B</ol>'
        self.assertEqual(run(f'<div class="ac-q" data-type="order" data-answer="b|a">{items}</div>'), [])
        self.assert_one(run(f'<div class="ac-q" data-type="order" data-answer="a|b">{items}</div>'), 'shuffled')
        self.assert_one(run(f'<div class="ac-q" data-type="order" data-answer="a">{items}</div>'), 'every item')
        match = ('<div class="ac-q" data-type="match"><ul class="ac-pairs"><li data-answer="z">A</li></ul>'
                 '<ul class="ac-choices"><li data-v="x">X</li><li data-v="y">Y</li></ul></div>')
        self.assert_one(run(match), 'not among the choices')

    def test_ids_and_types(self):
        q = numeric('data-answer="1"')
        self.assert_one(run(q, wid=''), 'without data-id')
        self.assert_one(run(q, extra={'b.html': '<div class="widget quiz" data-id="w"></div>'}), 'also a quiz')
        self.assert_one(run(q, extra={'b.html': f'<div class="widget ac" data-id="w">{q}</div>'}), 'also used')
        self.assert_one(run(numeric('data-answer="1" data-q="x"') * 2), 'used twice')
        self.assert_one(run('<div class="ac-q" data-type="essay"></div>'), 'unknown data-type')
        self.assert_one(run('<div class="ac-q" data-type="text"></div>'), 'accepted answer')
        self.assert_one(run(q, opts={'decimal': 'dot'}), 'option decimal')


if __name__ == '__main__':
    unittest.main()


class RadixAndRepeats(unittest.TestCase):
    def problems(self, question):
        class Ctx:
            pass
        html = f'<div class="widget ac" data-id="x">{question}</div>'
        return build.check(Ctx(), {'decimal': 'point'}, {'a.html': html})

    def numeric(self, attrs):
        return self.problems(f'<div class="ac-q" data-type="numeric" {attrs}><p>q</p></div>')

    def test_radix(self):
        self.assertEqual(self.numeric('data-radix="16" data-answer="0xff" data-width="2"'), [])
        self.assertEqual(self.numeric('data-radix="any" data-answer="255"'), [])
        self.assertTrue(self.numeric('data-radix="2" data-answer="12"'))
        self.assertTrue(self.numeric('data-radix="3" data-answer="1"'))
        self.assertTrue(self.numeric('data-radix="16" data-answer="ff" data-unit="m"'))
        self.assertTrue(self.numeric('data-radix="16" data-answer="fff" data-width="2"'))
        self.assertTrue(self.numeric('data-answer="1" data-width="2"'))

    def test_attached_prefix_answer(self):
        self.assertEqual(self.numeric('data-answer="100n F" data-unit="F" data-si="true"'), [])
        self.assertTrue(self.numeric('data-answer="100 n F" data-unit="F" data-si="true"'))

    def order(self, answer, items):
        return self.problems(f'<div class="ac-q" data-type="order" data-answer="{answer}"><p>q</p><ol class="ac-items">{items}</ol></div>')

    def test_repeated_items(self):
        li = lambda v, t: f'<li data-v="{v}"><b>{t}</b></li>'
        shared = li('I', 'I') + li('V', 'V') + li('IV', 'IV') + li('I', 'I')
        self.assertEqual(self.order('I|IV|V|I', shared), [])
        distinct = li('a', 'I') + li('c', 'V') + li('b', 'IV') + li('d', 'I')
        self.assertEqual(self.order('a|b|c|d', distinct), [])
        self.assertTrue(self.order('I|IV|V|V', shared))
        self.assertTrue(self.order('a|b|c', distinct))
        self.assertTrue(self.order('a|b|a|b', li('a', 'one') + li('a', 'two') + li('b', 'x') + li('b', 'x')))
        # already in order, counting equal items as equal
        self.assertTrue(self.order('d|b|c|a', li('a', 'I') + li('b', 'IV') + li('c', 'V') + li('d', 'I')))
