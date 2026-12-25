"""page-search build hook: write the text of every section to an index the home page loads on demand."""
from __future__ import annotations

import hashlib
import json
import re
from html.parser import HTMLParser

from studylib.build import excluded, strip_variant

SKIP = {'script', 'style', 'template', 'svg', 'annotation', 'button', 'select', 'textarea'}
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
BLOCK = {'p', 'div', 'li', 'td', 'th', 'tr', 'h1', 'h2', 'h3', 'h4', 'pre', 'br', 'summary', 'figcaption', 'dt', 'dd'}


class Sections(HTMLParser):
    """Collects [id, heading, text] of every section.note on a page."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.found, self.stack = [], []
        self.skip = self.heading = self.number = 0
        self.depth = None   # stack depth of the open section

    def handle_starttag(self, tag, attrs):
        if tag in BLOCK:
            self._add(' ')
        if tag in VOID:
            return
        a = dict(attrs)
        classes = (a.get('class') or '').split()
        self.stack.append(tag)
        if tag == 'section' and 'note' in classes and a.get('id'):
            self.found.append([a['id'], '', ''])
            self.depth = len(self.stack)
        elif tag in SKIP and not self.skip:
            self.skip = len(self.stack)
        elif tag == 'h2' and self.depth and not self.found[-1][1]:
            self.heading = len(self.stack)
        elif self.heading and 'n' in classes:
            self.number = len(self.stack)   # the section number is not part of the title

    def handle_endtag(self, tag):
        if tag in VOID or tag not in self.stack:
            return
        while self.stack:
            level = len(self.stack)
            for name in ('skip', 'heading', 'number', 'depth'):
                if getattr(self, name) == level:
                    setattr(self, name, None if name == 'depth' else 0)
            if self.stack.pop() == tag:
                break
        if tag in BLOCK:
            self._add(' ')

    def handle_data(self, data):
        if not self.skip and not self.number:
            self._add(data)

    def _add(self, text):
        if self.depth and not self.skip:
            self.found[-1][1 if self.heading else 2] += text


def sections(html):
    p = Sections()
    p.feed(html)
    p.close()
    return [[sid, re.sub(r'\s+', ' ', title).strip(), re.sub(r'\s+', ' ', text).strip()] for sid, title, text in p.found]


def finalize(ctx, opts, outputs):
    pages = []
    for page in ctx.ready_pages():
        if (opts['kinds'] is not None and page['kind'] not in opts['kinds']) or excluded(ctx, page['file']):
            continue
        # parts marked for other variants are removed after this hook runs, so leave them out here too
        found = sections(strip_variant(outputs.get(page['file'], ''), ctx.variant))
        if found:
            pages.append({'href': page['href'], 'title': page['label'], 'sections': found})
    js = 'window.STUDY_SEARCH=' + json.dumps(pages, ensure_ascii=False, separators=(',', ':')) + ';\n'
    ctx.extra_assets[opts['file']] = js.encode()
    stamp = '?v=' + hashlib.sha256(js.encode()).hexdigest()[:10] if ctx.config['build'].get('cacheBust', True) else ''
    if 'index.html' in outputs:
        meta = f'<meta name="page-search-index" content="{ctx.esc(opts["file"])}{stamp}">\n</head>'
        outputs['index.html'] = outputs['index.html'].replace('</head>', meta, 1)
