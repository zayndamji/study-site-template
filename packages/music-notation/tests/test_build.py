"""python3 -m unittest packages/music-notation/tests/test_build.py"""
import importlib.util
import json
import pathlib
import tempfile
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



CASES = json.loads((ROOT / 'tests' / 'cases.json').read_text(encoding='utf-8'))


class SharedCases(unittest.TestCase):
    """The same table parse.js is tested against."""

    def test_scores(self):
        for case in CASES['scores']:
            with self.subTest(case['name']):
                spec, staves, times = build.read_score(case['spec'])
                short = [int(p.split()[1]) for p in build.length_problems(spec, staves, times)]
                self.assertEqual(short, case['short'])
                self.assertEqual(len(build.tie_problems(staves)), case['ties'])
                self.assertEqual(len(build.ending_problems(staves[0][0])), case['endings'])
                if 'numbers' in case:
                    self.assertEqual(build.bar_numbers(spec, staves[0][0], times), case['numbers'])

    def test_errors(self):
        for case in CASES['errors']:
            with self.assertRaises(build.SpecError) as caught:
                build.parse_voice(case['music'])
            self.assertIn(case['message'], str(caught.exception))

    def test_spellings(self):
        for case in CASES['spellings']:
            chord = build.harmony.spell(build.harmony.label(case['label']), build.harmony._key(case['key']))
            self.assertEqual(build.harmony.names(chord[2]), case['notes'], case['label'])

    def test_roman_checks(self):
        for case in CASES['romanChecks']:
            self.assertEqual(len(build.roman_problems(case['spec'])), case['warnings'], case['name'])


class Ctx:
    def __init__(self, content_dir, pages):
        self.content_dir, self.pages, self.warnings = content_dir, pages, []

    def warn(self, message):
        self.warnings.append(message)


class ReportingTests(unittest.TestCase):
    def test_specs_inside_templates_are_checked(self):
        html = ('<template class="q-explain"><div class="widget mn-score"><script type="application/json">'
                '{"music": "Q9"}</script></div></template>')
        self.assertIn('expected a note', build.check(None, {}, {'a.html': html})[0])

    def test_the_content_file_and_line_are_named(self):
        spec = '<script type="application/json">{"music": "H4"}</script>'
        widget = '<div class="widget mn-score">%s</div>' % spec
        with tempfile.TemporaryDirectory() as folder:
            (pathlib.Path(folder) / 'units').mkdir()
            (pathlib.Path(folder) / 'units' / '01.html').write_text('<p>a</p>\n\n' + widget, encoding='utf-8')
            ctx = Ctx(folder, [{'file': 'unit-01.html', 'source': 'units/01.html'}])
            found = build.check(ctx, {}, {'unit-01.html': '<head>\n' * 30 + widget, 'summaries.html': widget})
            self.assertEqual(len(found), 1, found)
            self.assertTrue(found[0].startswith('content/units/01.html: line 3: mn-score:'), found[0])
        self.assertIn('({"music": "H4"})', build.check(None, {}, {'made.html': widget})[0])

    def test_roman_warnings_do_not_fail_the_check(self):
        widget = '<div class="widget mn-score"><script type="application/json">{"key":"C","music":"[D4 F4]$\\"I\\""}</script></div>'
        ctx = Ctx(None, [])
        self.assertEqual(build.check(ctx, {}, {'a.html': widget}), [])
        self.assertIn('"checkRoman": false', ctx.warnings[0])
        ctx = Ctx(None, [])
        build.check(ctx, {'checkRoman': False}, {'a.html': widget})
        self.assertEqual(ctx.warnings, [])

    def test_new_exercises(self):
        for spec in ({'type': 'roman', 'keys': ['C', 'Am'], 'types': ['I', 'V65']}, {'type': 'cadence', 'mode': 'hear'},
                     {'type': 'inversion'}, {'type': 'scale', 'answer': 'write'}, {'type': 'key', 'answer': 'write'},
                     {'type': 'roman', 'answer': 'write'}, {'type': 'triad', 'answer': 'write', 'inversions': True}):
            self.assertEqual(build.check_widget('mn-quiz', spec), [], spec)
        for spec, message in (({'type': 'cadence', 'keys': ['B']}, 'cadences are written in'),
                              ({'type': 'roman', 'types': ['I', 'VIII']}, 'unknown roman numeral'),
                              ({'type': 'inversion', 'mode': 'hear', 'types': ['major', 'augmented']}, 'sound alike'),
                              ({'type': 'cadence', 'answer': 'write'}, 'write'),
                              ({'type': 'scale', 'input': 'keys'}, 'note and interval')):
            with self.assertRaises(build.SpecError) as caught:
                build.check_widget('mn-quiz', spec)
            self.assertIn(message, str(caught.exception))


if __name__ == '__main__':
    unittest.main()
