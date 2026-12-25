"""python3 -m unittest packages/music-notation/tests/test_build.py"""
import importlib.util
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('mn_build', ROOT / 'build.py')
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def page(cls, body, attrs='', kind='application/json'):
    return {'a.html': '<div class="widget %s" %s><script type="%s">%s</script></div>' % (cls, attrs, kind, body)}


def problems(*args, **kw):
    return build.check(None, {}, page(*args, **kw))


class CheckTests(unittest.TestCase):
    def test_bar_lengths(self):
        self.assertEqual(build.check_score({'time': '4/4', 'music': 'C/q D E F | G/h A/q |'}),
                         ['bar 2 of staff 1 voice 1 has 3 quarter notes, 4 expected'])
        self.assertEqual(build.check_score({'time': '3/4', 'pickup': True, 'music': 'G/q | C/h. | D/h |'}), [])
        self.assertEqual(build.check_score({'time': '2/4', 'music': '{3 C/e D E} F/q | R |'}), [])
        self.assertEqual(build.check_score({'time': '6/8', 'music': 'C/q. D/e E F | M:2/4 G/h |'}), [])

    def test_rhythm_shorthand(self):
        self.assertEqual(build.rhythm_to_music('q e e | {3 e e e} r/q M:6/8 q._"a 4"'),
                         'x/q x/e x/e | {3 x/e x/e x/e} r/q M:6/8 x/q._"a 4"')
        self.assertEqual(build.check_score({'time': '2/4', 'rhythm': 'q e e | h'}), [])

    def test_text_form(self):
        self.assertEqual(problems('mn-score', 'key: G\ntime: 3/4\nD4/q E4 F#4 |\n', kind='text/plain'), [])

    def test_messages(self):
        self.assertIn('invalid JSON', problems('mn-score', '{')[0])
        self.assertIn('unknown key(s) "tmie"', problems('mn-score', '{"tmie": "4/4", "music": "C"}')[0])
        self.assertIn('expected a note', problems('mn-score', '{"music": "H4"}')[0])
        self.assertIn('unknown clef', problems('mn-score', '{"clef": "soprano", "music": "C"}')[0])
        self.assertIn('without data-id', problems('mn-quiz', '{"type": "note"}')[0])
        self.assertIn('unknown interval', problems('mn-quiz', '{"type": "interval", "types": ["M3", "P3"]}', 'data-id="a"')[0])
        self.assertIn('unknown chord', problems('mn-explore', '{"kind": "chord", "type": "maj"}')[0])
        self.assertIn('wrong type', problems('mn-keyboard', '{"marked": 5}')[0])

    def test_duplicate_ids(self):
        one = '<div class="widget mn-quiz" data-id="x"><script type="application/json">{"type":"note"}</script></div>'
        self.assertIn('also used', build.check(None, {}, {'a.html': one, 'b.html': one})[0])

    def test_example_is_clean(self):
        html = (ROOT / 'example.html').read_text(encoding='utf-8')
        self.assertEqual(build.check(None, {}, {'example.html': html}), [])


if __name__ == '__main__':
    unittest.main()
