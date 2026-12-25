"""Tests of the build and check tools.   python3 -m unittest discover -s tests"""
import contextlib
import io
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))

from studylib.build import build  # noqa: E402
from studylib.check import run_checks  # noqa: E402
from studylib.common import StudyError, fill, fmt  # noqa: E402
from studylib.scaffold import new_site  # noqa: E402


def section(body, sid='a'):
    return f'<section class="note" id="{sid}"><h2><span class="n">01</span> T</h2>{body}</section>'


KINDS = {'lecture': {'noun': 'Lecture'}, 'lab': {'noun': 'Lab'}}


class SiteCase(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix='study-test-'))
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)

    def site(self, body='x', noun='Lecture', files=None, **cfg):
        d = self.dir / 'site'
        with contextlib.redirect_stderr(io.StringIO()):
            new_site(d, title='Test', noun=noun)
        c = json.loads((d / 'site.json').read_text(encoding='utf-8'))
        c.update(cfg)
        (d / 'site.json').write_text(json.dumps(c), encoding='utf-8')
        (d / 'content/units/01.html').write_text(section(body), encoding='utf-8')
        for rel, text in (files or {}).items():
            (d / rel).parent.mkdir(parents=True, exist_ok=True)
            (d / rel).write_text(text, encoding='utf-8')
        return d

    def check(self, d, **kw):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            status = run_checks(d, **kw)
        return status, out.getvalue()

    def build(self, d):
        with contextlib.redirect_stderr(io.StringIO()):
            return build(d, quiet=True)


class Check(SiteCase):
    def test_clean_site(self):
        self.assertEqual(self.check(self.site())[0], 0)

    def test_unescaped_code(self):
        status, out = self.check(self.site('<p>Use <stdio.h> and a vector<int>.</p>'))
        self.assertEqual(status, 1)
        self.assertIn('<stdio.h> is not an HTML element', out)
        self.assertIn('<int> is not an HTML element', out)

    def test_svg_math_and_custom_elements_are_known(self):
        body = ('<svg><g><path d="M0 0"/><linearGradient id="g"></linearGradient></g></svg>'
                '<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math><my-widget></my-widget>')
        self.assertEqual(self.check(self.site(body))[0], 0)

    def test_missing_media(self):
        _, out = self.check(self.site(
            '<audio src="a.mp3"></audio><video src="b.mp4" poster="c.jpg"><track src="d.vtt"></video>'
            '<iframe src="e.html"></iframe><object data="f.pdf"></object><img src="g.png" srcset="h.png 2x">'))
        for name in ('a.mp3', 'b.mp4', 'c.jpg', 'd.vtt', 'e.html', 'f.pdf', 'g.png', 'h.png'):
            self.assertIn(f'broken link/asset "{name}"', out)

    def test_present_media(self):
        self.assertEqual(self.check(self.site('<audio src="a.mp3"></audio>', files={'static/a.mp3': ''}))[0], 0)

    def test_quiz_without_options(self):
        _, out = self.check(self.site('<div class="widget quiz" data-id="q"><div class="q" data-answer="a">'
                                      '<div class="q-opts"></div></div></div>'))
        self.assertIn('has no options', out)

    @unittest.skipUnless(shutil.which('node'), 'needs node')
    def test_script_syntax(self):
        d = self.site('<script>let a = 1;</script><script type="module">export const b = await 1;</script>')
        self.assertEqual(self.check(d)[0], 0)
        (d / 'content/units/01.html').write_text(section('<script>let a = ;</script>'), encoding='utf-8')
        self.assertIn('script syntax error: SyntaxError', self.check(d)[1])

    def test_page_filter_by_kind(self):
        d = self.site(kinds=KINDS, pages=[{'id': '01', 'kind': 'lecture'}, {'id': '01', 'kind': 'lab'}],
                      files={'content/lectures/01.html': section('<bad>'), 'content/labs/01.html': section('fine')})
        self.assertEqual(self.check(d, page='lab:01')[0], 0)
        self.assertEqual(self.check(d, page='lecture:01')[0], 1)

    def test_shared_storage_key(self):
        kinds = {k: dict(v, storageKey='{id}') for k, v in KINDS.items()}
        d = self.site(kinds=kinds, pages=[{'id': '01', 'kind': 'lecture'}, {'id': '01', 'kind': 'lab'}],
                      files={'content/lectures/01.html': section('x'), 'content/labs/01.html': section('x')})
        self.assertIn('share the storageKey', self.check(d)[1])


class Build(SiteCase):
    def test_title_is_escaped(self):
        d = self.site(pages=[{'id': '01', 'title': 'Using <stdio.h> & more'}])
        html = self.build(d).outputs['lecture-01.html']
        self.assertIn('<h1>Using &lt;stdio.h&gt; &amp; more</h1>', html)

    def test_markup_in_a_heading_stays_together(self):
        d = self.site()
        (d / 'content/units/01.html').write_text('<section class="note" id="a"><h2><span class="n">01</span> The <code>free</code> list</h2></section>', encoding='utf-8')
        self.assertIn('</span> <span class="h-title">The <code>free</code> list</span></h2>', self.build(d).outputs['lecture-01.html'])

    def test_maths_delimiters_in_a_heading_stay_together(self):
        for title in ('The $z$ interval', 'The \\(z\\) interval'):
            d = self.site()
            (d / 'content/units/01.html').write_text(f'<section class="note" id="a"><h2>{title}</h2></section>', encoding='utf-8')
            self.assertIn(f'<h2><span class="h-title">{title}</span></h2>', self.build(d).outputs['lecture-01.html'])
            shutil.rmtree(d)

    def test_noun_with_a_space(self):
        self.assertIn('case-study-01.html', self.build(self.site(noun='Case Study')).outputs)

    def test_braces_in_home_after(self):
        d = self.site(home={'after': '<p>{1, 2} {pages}</p>', 'afterFile': 'after.html'},
                      files={'content/after.html': '<style>@media print { .x { color: red } }</style><p>{}</p>'})
        html = self.build(d).outputs['index.html']
        self.assertIn('<p>{1, 2} 1</p>', html)
        self.assertIn('@media print { .x { color: red } }', html)

    def test_two_pages_one_file(self):
        same = {k: {'file': 'p-{id}.html', 'source': 'units/{id}.html'} for k in KINDS}
        with self.assertRaisesRegex(StudyError, 'p-01.html'):
            self.build(self.site(kinds=same, pages=[{'id': '01', 'kind': k} for k in KINDS]))

    def test_storage_keys(self):
        files = {f'content/{k}s/{i}.html': section('x') for k in KINDS for i in ('01', '02')}
        d = self.site(kinds=KINDS, files=files, pages=[
            {'id': '01', 'kind': 'lecture'}, {'id': '01', 'kind': 'lab'}, {'id': '02', 'kind': 'lab'}])
        pages = {(p['kind'], p['id']): p for p in self.build(d).pages}
        self.assertEqual(pages['lecture', '01']['storageKey'], '01')
        self.assertEqual(pages['lab', '01']['storageKey'], 'lab-01')
        self.assertNotIn('legacyKey', pages['lab', '01'])       # was shared: nothing to trust
        self.assertEqual(pages['lab', '02']['legacyKey'], '02')  # was its own: progress moves over

    def test_privacy_examples_are_allowed(self):
        d = self.site('<pre>ssh me@host.example.com; ls /home/user</pre>', packages={'privacy': {}})
        self.assertEqual(self.check(d)[0], 0)
        shell = '<pre>PATH=/home/user:/usr/bin (cwd /home/user) cd /home/me; ls /home/student.</pre>'
        (d / 'content/units/01.html').write_text(section(shell), encoding='utf-8')
        self.assertEqual(self.check(d)[0], 0)
        (d / 'content/units/01.html').write_text(section('<p>jo@real-host.org /home/jo</p>'), encoding='utf-8')
        with self.assertRaisesRegex(StudyError, 'jo@real-host.org'):
            self.build(d)


class Order(SiteCase):
    def test_privacy_sees_text_other_packages_add_later(self):
        late = {'package.json': json.dumps({'name': 'late', 'title': 'L', 'description': 'd', 'category': 'site', 'build': 'build.py'}),
                'build.py': "def finalize(ctx, opts, outputs):\n    outputs['index.html'] += 'sec' + 'ret-word'\n"}
        d = self.site(files={f'packages/late/{k}': v for k, v in late.items()},
                      packages={'privacy': {'forbid': ['secret-word']}, 'late': {}})
        with self.assertRaisesRegex(StudyError, 'secret-word'):
            self.build(d)


class Text(unittest.TestCase):
    def test_fmt(self):
        self.assertEqual(fmt('{id} {x} {{n}} {n:03d} { a: b }', id='7', n=5), '7 {x} {n} 005 { a: b }')
        self.assertEqual(fmt(None), '')

    def test_fill(self):
        self.assertEqual(fill('a{{b}} {n} {n: 1} {0}', n=2), 'a{{b}} 2 {n: 1} {0}')


class Docs(unittest.TestCase):
    def test_every_package_is_in_the_readme(self):
        text = (ROOT / 'README.md').read_text(encoding='utf-8')
        missing = [p.parent.name for p in (ROOT / 'packages').glob('*/package.json') if f'`{p.parent.name}`' not in text]
        self.assertEqual(missing, [])

    def test_schema_references_resolve(self):
        text = (ROOT / 'schema/site.schema.json').read_text(encoding='utf-8')
        defs = json.loads(text)['$defs']
        for name in re.findall(r'#/\$defs/(\w+)', text):
            self.assertIn(name, defs)


if __name__ == '__main__':
    unittest.main()
