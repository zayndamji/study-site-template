"""`study.py check`: build the site into a temporary folder, then verify the output and the sources.

The check build never touches the site's own output folder and does not copy static/ (static files
are looked up in the site), so several checks can run at once and a large static/ costs nothing.

Checks (each problem is printed as `file: message`; exit status 1 if any):
  - every HTML page parses with balanced block tags and has unique element ids
  - every tag is a real HTML element, so unescaped code such as <stdio.h> is caught
  - local links and #anchors resolve; local images, audio, video, frames, scripts and styles exist
  - inline scripts and the bundle pass `node --check` (skipped if node is missing)
  - quizzes have data-id (unique across the site) and every question's answer is one of its options
  - steppers contain an ol.steps with items; sections have an id and an h2
  - content files that no page uses
  - unfilled placeholders (%%name%% or {{name}}) left in page text
  - each package's own check() hook
With a variant (site.json "variants"), the variant's build is checked: its excluded files count as missing.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .build import Ctx, build, excluded
from .common import log

BLOCK = {'div', 'section', 'article', 'details', 'summary', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr',
         'td', 'th', 'nav', 'header', 'footer', 'main', 'figure', 'figcaption', 'blockquote', 'p', 'span',
         'button', 'label', 'select', 'template', 'svg', 'g', 'a', 'h1', 'h2', 'h3', 'h4', 'pre', 'code'}
PLACEHOLDER = re.compile(r'%%[A-Za-z_]\w*%%|\{\{\s*[A-Za-z_]\w*\s*\}\}')  # names start with a letter: {{137}} is maths
_SCRIPTS = re.compile(r'<(script|style|template)\b.*?</\1>', re.S | re.I)


def _text_only(html):
    """The page without scripts, styles and templates (code may legitimately contain {{ }})."""
    return _SCRIPTS.sub('', html)


HTML_TAGS = set('''a abbr address area article aside audio b base bdi bdo big blockquote body br button canvas caption center cite
code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure font footer form
h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark math menu meta
meter nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section
select slot small source span strike strong style sub summary sup svg table tbody td template textarea tfoot th thead time
title tr track tt u ul var video wbr'''.split())

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.problems = [], []
        self.ids, self.links, self.assets, self.scripts = [], [], [], []
        self.quizzes, self.steppers, self.sections = [], [], []
        self._script, self._in_script = None, False
        self._q = None
        self._foreign = 0   # inside <svg> or <math>, which have elements of their own

    def _collect(self, tag, a):
        """What every tag is checked for, self-closing or not: a known name and the files it loads."""
        if tag not in HTML_TAGS and '-' not in tag and not self._foreign:
            self.problems.append(f'line {self.getpos()[0]}: <{tag}> is not an HTML element (write &lt;{tag}&gt; to show it as text)')
        if tag in ('img', 'source', 'audio', 'video', 'track', 'iframe', 'embed') and a.get('src'):
            self.assets.append(a['src'])
        if tag == 'video' and a.get('poster'):
            self.assets.append(a['poster'])
        if tag == 'object' and a.get('data'):
            self.assets.append(a['data'])
        if tag in ('img', 'source') and a.get('srcset'):
            self.assets += [c.split()[0] for c in re.split(r',\s+', a['srcset'].strip()) if c.split()]
        if tag == 'link' and a.get('href') and a.get('rel') in ('stylesheet', 'icon'):
            self.assets.append(a['href'])

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self._collect(tag, a)
        if tag in ('svg', 'math'):
            self._foreign += 1
        if a.get('id'):
            self.ids.append(a['id'])
        cls = (a.get('class') or '').split()
        if tag == 'a' and a.get('href'):
            self.links.append(a['href'])
        if tag == 'script':
            if a.get('src'):
                self.assets.append(a['src'])
            elif a.get('type') in (None, '', 'text/javascript', 'module'):
                self._in_script, self._script, self._module = True, [], a.get('type') == 'module'
        if 'quiz' in cls:
            self.quizzes.append({'id': a.get('data-id'), 'qs': [], 'line': self.getpos()[0]})
        if 'q' in cls and self.quizzes:
            self._q = {'answer': a.get('data-answer'), 'opts': []}
            self.quizzes[-1]['qs'].append(self._q)
        if tag == 'button' and self._q is not None and 'data-v' in a:
            self._q['opts'].append(a['data-v'])
        if 'stepper' in cls:
            self.steppers.append({'line': self.getpos()[0], 'steps': 0, 'depth': len(self.stack)})
        if tag == 'li' and self.steppers and 'steps' in self._parent_classes():
            self.steppers[-1]['steps'] += 1
        if tag == 'section' and 'note' in cls:
            self.sections.append({'id': a.get('id'), 'line': self.getpos()[0], 'h2': False})
        if tag == 'h2' and self.sections:
            self.sections[-1]['h2'] = True
        if tag in BLOCK and tag not in VOID:
            self.stack.append((tag, self.getpos()[0], cls))

    def _parent_classes(self):
        return self.stack[-1][2] if self.stack else []

    def handle_startendtag(self, tag, attrs):
        a = dict(attrs)
        if a.get('id'):
            self.ids.append(a['id'])
        self._collect(tag, a)

    def handle_endtag(self, tag):
        if tag == 'script' and self._in_script:
            self.scripts.append((''.join(self._script), self.getpos()[0], self._module))
            self._in_script = False
        if tag in ('svg', 'math'):
            self._foreign = max(0, self._foreign - 1)
        if tag not in BLOCK or tag in VOID:
            return
        if not self.stack:
            self.problems.append(f'line {self.getpos()[0]}: stray </{tag}>')
            return
        if self.stack[-1][0] == tag:
            self.stack.pop()
        elif any(t == tag for t, _, _ in self.stack):
            while self.stack and self.stack[-1][0] != tag:
                t, line, _ = self.stack.pop()
                if t not in ('p', 'li', 'td', 'th', 'tr', 'thead', 'tbody'):  # implicitly closed in HTML
                    self.problems.append(f'line {line}: <{t}> not closed before </{tag}> (line {self.getpos()[0]})')
            self.stack.pop()
        else:
            self.problems.append(f'line {self.getpos()[0]}: </{tag}> without a matching open tag')

    def handle_data(self, data):
        if self._in_script:
            self._script.append(data)


# one node process for every script: starting node per script takes most of a check's time
_NODE_JS = r"""
const vm = require('vm');
const out = JSON.parse(require('fs').readFileSync(0, 'utf8')).map(([code, module]) => {
  try { module ? new vm.SourceTextModule(code) : new vm.Script(code); return null; }
  catch (e) { return String(e); }
});
process.stdout.write(JSON.stringify(out));
"""


def _node_check(scripts):
    """Syntax problems of [(label, code, is a module)]; nothing when node is missing."""
    node = shutil.which('node')
    if not node or not scripts:
        return []
    r = subprocess.run([node, '--experimental-vm-modules', '--no-warnings', '-e', _NODE_JS],
                       input=json.dumps([[code, module] for _, code, module in scripts]),
                       capture_output=True, text=True, encoding='utf-8', timeout=120)
    if r.returncode:
        return [f'script check failed to run: {(r.stderr or r.stdout).strip()[-300:]}']
    return [f'{label}: script syntax error: {err}'
            for (label, _, _), err in zip(scripts, json.loads(r.stdout)) if err]


def run_checks(site_dir: Path, rebuild=True, page=None, variant=None) -> int:
    """page: only report problems in the output file(s) of this page id (the whole site is still
    built, so links into other pages are checked)."""
    tmp = None
    try:
        if rebuild:
            tmp = tempfile.mkdtemp(prefix='study-check-')
        return _run(site_dir, tmp, page, variant)
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


def _run(site_dir: Path, tmp, page, variant=None) -> int:
    if tmp:
        ctx = build(site_dir, quiet=True, out_dir=tmp, copy_static=False, variant=variant)
    else:
        ctx = Ctx(site_dir, variant=variant)
        for f in ctx.out_dir.rglob('*.html'):
            ctx.outputs[str(f.relative_to(ctx.out_dir))] = f.read_text(encoding='utf-8')
    out = ctx.out_dir
    problems: list[str] = []
    parsed: dict[str, Page] = {}
    scripts: list[tuple] = []   # (label, code, is a module)
    for rel, text in sorted(ctx.outputs.items()):
        if not rel.endswith('.html'):
            continue
        p = Page()
        try:
            p.feed(text)
            p.close()
        except Exception as e:  # parser errors are rare but should not crash the checker
            problems.append(f'{rel}: could not parse ({e})')
            continue
        parsed[rel] = p
        problems += [f'{rel}: {m}' for m in p.problems]
        for t, line, _ in p.stack:
            if t not in ('p', 'li', 'td', 'th', 'tr', 'thead', 'tbody'):
                problems.append(f'{rel}: line {line}: <{t}> never closed')
        seen = set()
        for i in p.ids:
            if i in seen:
                problems.append(f'{rel}: duplicate id "{i}"')
            seen.add(i)
        for s in p.sections:
            if not s['id']:
                problems.append(f'{rel}: line {s["line"]}: section.note without an id (the rail and review need one)')
            if not s['h2']:
                problems.append(f'{rel}: line {s["line"]}: section.note without an h2')
        for m in PLACEHOLDER.finditer(_text_only(text)):
            problems.append(f'{rel}: unfilled placeholder "{m.group(0)}"')
        for st in p.steppers:
            if not st['steps']:
                problems.append(f'{rel}: line {st["line"]}: .stepper has no ol.steps > li items')
        scripts += [(f'{rel}: inline script ending line {line}', code, module) for code, line, module in p.scripts if code.strip()]
    # quizzes: ids unique across the site (answers are stored by id)
    quiz_ids: dict[str, str] = {}
    for rel, p in parsed.items():
        for q in p.quizzes:
            if not q['id']:
                problems.append(f'{rel}: line {q["line"]}: .quiz without data-id (answers cannot be saved)')
                continue
            if q['id'] in quiz_ids:
                problems.append(f'{rel}: quiz id "{q["id"]}" also used in {quiz_ids[q["id"]]}')
            quiz_ids[q['id']] = rel
            for j, qq in enumerate(q['qs']):
                if qq['answer'] is None:
                    problems.append(f'{rel}: quiz "{q["id"]}" question {j + 1} has no data-answer')
                elif not qq['opts']:
                    problems.append(f'{rel}: quiz "{q["id"]}" question {j + 1} has no options (button[data-v])')
                elif qq['answer'] not in qq['opts']:
                    problems.append(f'{rel}: quiz "{q["id"]}" question {j + 1}: answer "{qq["answer"]}" is not one of its options')
    # links, anchors, assets
    ids_by_page = {rel: set(p.ids) for rel, p in parsed.items()}
    for rel, p in parsed.items():
        base = Path(rel).parent
        for href in p.links + p.assets:
            u = urlsplit(href)
            if u.scheme or not href or href.startswith('//') or href.startswith('mailto:') or href.startswith('javascript:'):
                continue
            target = str((base / unquote(u.path)).as_posix()) if u.path else rel
            target = re.sub(r'(^|/)\./', r'\1', target)
            exists = target in ctx.outputs or (out / target).exists() or (
                (ctx.static_dir / target).exists() and not excluded(ctx, target))
            if u.path and not exists:
                problems.append(f'{rel}: broken link/asset "{href}"')
                continue
            if u.fragment and target in ids_by_page and unquote(u.fragment) not in ids_by_page[target]:
                problems.append(f'{rel}: link "{href}" points to a missing #{u.fragment}')
    # the bundle
    bundle = out / 'assets' / 'study.js'
    if bundle.exists():
        scripts.append(('assets/study.js', bundle.read_text(encoding='utf-8'), False))
    problems += _node_check(scripts)
    # progress keys: two reviewed pages must not share one
    keys: dict[str, str] = {}
    for p in ctx.ready_pages():
        if ctx.kinds[p['kind']].get('review'):
            if p['storageKey'] in keys:
                problems.append(f'site.json: {p["kind"]} {p["id"]} and {keys[p["storageKey"]]} share the storageKey '
                                f'"{p["storageKey"]}", so they would share review progress (use "{{kind}}-{{id}}")')
            keys[p['storageKey']] = f'{p["kind"]} {p["id"]}'
    # unused content files
    used = {ctx.content_dir / src for src in [p['source'] for p in ctx.pages] + ctx.config['variant'].get('skipped', [])}
    pk_dirs = {ctx.content_dir / (p.options.get('dir') or '') for p in ctx.packages if p.options.get('dir')}
    for kd in {(ctx.content_dir / p['source']).parent for p in ctx.pages}:
        if kd.exists() and kd not in pk_dirs:
            for f in kd.glob('*.html'):
                if f not in used:
                    problems.append(f'{f.relative_to(ctx.site_dir)}: not listed in site.json "pages"')
    for found in ctx.call('check', ctx.outputs):
        problems += list(found)
    if page is not None:
        # an id, or kind:id where several kinds use the same ids
        chosen = [p for p in ctx.pages if str(page) in (p['id'], f'{p["kind"]}:{p["id"]}')]
        files = {p['file'] for p in chosen}
        sources = {str(Path(ctx.config['build']['contentDir']) / p['source']) for p in chosen}
        if not files:
            print(f'error: no page with id "{page}"')
            return 2
        problems = [pr for pr in problems if pr.split(':', 1)[0] in files | sources]
        parsed = {rel: p for rel, p in parsed.items() if rel in files}
    if shutil.which('node') is None:
        log('note: node not found; script syntax checks skipped')
    for pr in problems:
        print(pr)
    n = len(parsed)
    if problems:
        print(f'\n{len(problems)} problem(s) in {n} page(s).')
        return 1
    print(f'OK: {n} page(s), {len(quiz_ids)} quiz(zes), {len(ctx.packages)} package(s), no problems.')
    return 0
