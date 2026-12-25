import html
import json
import sys
import unittest
from pathlib import Path

PKG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PKG))

import ds_cite  # noqa: E402
import ds_specs  # noqa: E402
from ds_html import apply, parse  # noqa: E402

META = json.loads((PKG / 'package.json').read_text(encoding='utf-8'))
OPTS = {k: v['default'] for k, v in META['options'].items()}
esc = lambda s: html.escape('' if s is None else str(s), quote=True)

REFS = {
    'b': {'type': 'book', 'authors': ['Reed, Ann'], 'year': 2001, 'title': 'Tides', 'publisher': 'Pier', 'place': 'Holm'},
    'a': {'type': 'article', 'authors': ['Moss, J.', 'Vale, Kit'], 'year': 1999, 'title': 'Why wait?',
          'container': 'Notes', 'volume': '4', 'issue': '2', 'pages': '1–9'},
    'x': {'authors': ['Reed, Ann'], 'year': 2001, 'title': 'Ebbs'},
    'm': {'authors': ['Ng, A', 'Oh, B', 'Pi, C'], 'title': 'Many hands'},
}


def cite(style, src):
    citer = ds_cite.Citer(REFS, OPTS['stylePresets'][style], OPTS, esc)
    out, problems = ds_cite.rewrite_cites(src, citer)
    return out, problems, citer


def text(fragment):
    from ds_html import text_of
    return text_of(fragment)


class Dates(unittest.TestCase):
    def test_shared_table(self):
        for value, want in json.loads((PKG / 'tests' / 'dates.json').read_text()):
            got = ds_specs.parse_date(value)
            self.assertEqual(got and [got['y'], got['m'], got['d'], got['circa']], want, repr(value))

    def test_order_and_span(self):
        d = ds_specs.parse_date
        self.assertLess(ds_specs.date_value(d('44 BCE')), ds_specs.date_value(d('44-03 BCE')))
        self.assertLess(ds_specs.date_value(d(-500)), ds_specs.date_value(d(-44)))
        self.assertEqual(ds_specs.years_between(d('27 BCE'), d('14 CE')), 40)

    def test_timeline_check(self):
        probs = ds_specs.check_timeline({'events': [{'date': '1900', 'end': '1800', 'title': 't'},
                                                    {'date': 'x', 'title': 't', 'lane': 'z'}]})
        self.assertIn('event 1: ends before it starts', probs)
        self.assertIn("event 2: bad date 'x'", probs)
        self.assertTrue(any('defines no "lanes"' in p for p in probs))

    def test_argmap_check(self):
        probs = ds_specs.check_argmap({'claim': {'text': 'c', 'children': [{'type': 'guess', 'text': ''}]}}, ['claim'])
        self.assertEqual(len(probs), 2)


class Citations(unittest.TestCase):
    def test_numbered_in_order_of_first_citation(self):
        out, probs, citer = cite('numbered', '<a class="ds-cite" data-ref="b" data-page="12"></a> '
                                 '<a class="ds-cite" data-ref="a"></a> <a class="ds-cite" data-ref="b" data-page="3-5"></a>')
        self.assertEqual(text(out), '[1, p. 12] [2] [1, pp. 3-5]')
        self.assertEqual(citer.order, ['b', 'a'])
        self.assertEqual(probs, [])

    def test_author_year_suffixes_and_groups(self):
        out, _, _ = cite('author-year', '<a class="ds-cite" data-ref="b a"></a> '
                         '<a class="ds-cite" data-ref="x" data-mode="narrative"></a> <a class="ds-cite" data-ref="m"></a>')
        self.assertEqual(text(out), '(Reed 2001b; Moss and Vale 1999) Reed (2001a) (Ng et al. n.d.)')

    def test_author_page_adds_title_when_ambiguous(self):
        out, _, _ = cite('author-page', '<a class="ds-cite" data-ref="x" data-page="7"></a>')
        self.assertEqual(text(out), '(Reed, Ebbs 7)')

    def test_unknown_key(self):
        out, probs, _ = cite('numbered', '<a class="ds-cite" data-ref="nope"></a>')
        self.assertIn('[?nope]', out)
        self.assertEqual(probs, ['unknown reference key "nope"'])

    def test_entries(self):
        p = OPTS['stylePresets']
        self.assertEqual(text(ds_cite.entry_html('b', REFS['b'], p['numbered'], OPTS, esc)),
                         'Reed, Ann. Tides. Holm: Pier, 2001.')
        self.assertEqual(text(ds_cite.entry_html('a', REFS['a'], p['numbered'], OPTS, esc)),
                         'Moss, J., and Kit Vale. “Why wait?” Notes 4(2), 1999, pp. 1–9.')
        self.assertEqual(text(ds_cite.entry_html('b', REFS['b'], p['author-year'], OPTS, esc)),
                         'Reed, Ann. 2001. Tides. Holm: Pier.')

    def test_entry_escapes(self):
        r = {'title': '<b>*x*</b>', 'url': 'javascript:alert(1)'}
        out = ds_cite.entry_html('k', r, OPTS['stylePresets']['numbered'], OPTS, esc)
        self.assertNotIn('<b>', out)
        self.assertNotIn('href', out)

    def test_footnotes(self):
        out, notes, probs = ds_cite.footnotes('<p>A<span class="ds-fn">one <span>x</span></span> B<span class="ds-fn">two</span></p>',
                                              OPTS, esc)
        self.assertEqual(text(out), 'A1 B2')
        self.assertIn('<li id="dsfn-1">one <span>x</span> <a class="ds-fnback" href="#dsfnref-1"', notes)
        self.assertEqual(probs, [])

    def test_reference_file(self):
        refs, probs = ds_cite.load_references('{"ok": {"title": "T"}, "bad key": {"titel": "T"}}')
        self.assertEqual(len(probs), 3)
        self.assertEqual(ds_cite.load_references('[')[0], {})


class Passages(unittest.TestCase):
    SRC = ('<figure class="ds-passage" data-kind="verse" data-every="2"><div class="ds-col"><p>one</p>'
           '<p>two <span class="ds-anchor" data-note="n">w</span></p></div>'
           '<div class="ds-notes"><div class="ds-note" data-note="n"><p>hi</p></div></div></figure>')

    def run_(self, src):
        import build
        return build.layout_page(src, OPTS, esc)

    def test_numbers_and_moves_notes(self):
        out, probs = self.run_(self.SRC)
        self.assertEqual(probs, [])
        root, _ = parse(out)
        units = [n for n in root.walk() if n.has('ds-unit')]
        self.assertEqual([(u.attrs['data-n'], 'data-show' in u.attrs) for u in units], [('1', False), ('2', True)])
        self.assertNotIn('ds-notes', out)
        self.assertLess(out.index('w<sup'), out.index('ds-notewrap'))

    def test_missing_targets(self):
        _, probs = self.run_(self.SRC.replace('data-note="n">w', 'data-note="q">w')
                             .replace('<div class="ds-notes">', '<div class="ds-notes"><div class="ds-note" data-line="9">z</div>'))
        self.assertEqual(len(probs), 3)

    def test_apply(self):
        self.assertEqual(apply('abc', [(1, 1, 'X'), (2, 3, 'Y'), (1, 1, 'Z')]), 'aXZbY')


if __name__ == '__main__':
    unittest.main()
