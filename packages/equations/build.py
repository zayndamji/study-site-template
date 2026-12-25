"""equations: turn TeX maths in finished pages into MathML at build time.

Elements with class "tex" (span = inline, div = display) are converted by texmath.py; with the
delimiter options, $…$ / \\(…\\) / \\[…\\] in page text too. The work happens in finalize, so text
that other packages insert (summary sheets, gathered pages, home extras) is covered as well.
"""
from __future__ import annotations

import html as htmllib
import re
import xml.etree.ElementTree as ET

import texmath

# a comment, a doctype, or a start / end tag whose quoted attributes may hold "<" and ">"
_TAG = re.compile(r'<!--.*?-->|<![^>]*>|<(?P<close>/)?(?P<name>[A-Za-z][\w:-]*)'
                  r'(?P<attrs>(?:\s+|/(?!>)|[^\s/>"\'=]+(?:\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>"\']+))?)*)\s*/?>', re.S)
_ATTR = re.compile(r'([^\s/>"\'=]+)(?:\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>"\']+)))?')
_RAW = ('script', 'style', 'textarea', 'title')
_OPAQUE = ('pre', 'code', 'math', 'svg', 'select', 'kbd', 'samp')
_OPAQUE_CLASSES = {'no-tex', 'tx-error'}
_VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
# real elements found inside a formula mean that a "<" was not written as &lt;
_HTML_INSIDE = re.compile(r'</?(?:a|b|i|u|p|s|em|br|div|span|strong|sub|sup|mark|small|code|font|img)\b[^<>]*>', re.I)


def _attrs(text):
    return {m.group(1).lower(): htmllib.unescape(next((g for g in m.groups()[1:] if g is not None), ''))
            for m in _ATTR.finditer(text or '')}


def _render_attrs(attrs):
    return ''.join(f' {k}="{htmllib.escape(v, quote=True)}"' for k, v in attrs.items())


# ------------------------------------------------------------------------------ options
def _macros(raw, where, warn):
    out = {}
    if raw in (None, ''):
        return out
    if not isinstance(raw, dict):
        warn(f'equations: {where} must be an object like {{"\\\\R": "\\\\mathbb{{R}}"}}')
        return out
    for name, body in raw.items():
        try:
            texmath.macro_table({name: body})
        except texmath.TexError as e:
            warn(f'equations: {where}: {name!r}: {e.message}')
            continue
        out[name] = body
    return out


def configure(ctx, opts):
    opts['macros'] = _macros(opts.get('macros'), 'option "macros"', ctx.warn)
    if opts.get('numbering') not in ('marked', 'all'):
        ctx.warn(f'equations: option "numbering" must be "marked" or "all", not {opts.get("numbering")!r}')
        opts['numbering'] = 'marked'
    colors = opts.get('colors')
    if not isinstance(colors, dict) or not all(isinstance(v, str) and texmath._COLOR_OK.match(v) for v in colors.values()):
        ctx.warn('equations: option "colors" must map names to CSS colours such as "#a33" or "var(--ok)"')
        opts['colors'] = {}
    if not re.match(r'^[\w\s,"\'().-]*$', str(opts.get('font') or '')):
        ctx.warn(f'equations: option "font" is not a CSS font list: {opts["font"]!r}')
        opts['font'] = ''
    # load the maths font the way the site loads its other fonts; a site without web fonts stays without
    theme = ctx.config['theme']['fonts']
    urls = [theme['css']] if isinstance(theme.get('css'), str) else list(theme.get('css') or [])
    if opts.get('fontCss') and urls and any(re.match(r'https?://', u) for u in urls):
        theme['css'] = urls + [opts['fontCss']]
    ctx._equation_problems = []


def head(ctx, opts, page):
    if not opts.get('font'):
        return ''
    return f'<style data-package="equations">:root {{ --tx-font: {opts["font"]}; }}</style>'


# ------------------------------------------------------------------------------ plain text (rail titles)
_SUP = str.maketrans('0123456789+−=()n', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ')
_SUB = str.maketrans('0123456789+−=()', '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎')


# accent character as texmath writes it -> the combining character that says the same
_COMBINING = {'ˆ': '\u0302', '\u0302': '\u0302', '˜': '\u0303', '\u0303': '\u0303', '‾': '\u0304', '→': '\u20d7',
              '˙': '\u0307', '¨': '\u0308', '˙˙˙': '\u20db', '´': '\u0301', '`': '\u0300', 'ˇ': '\u030c',
              '˘': '\u0306', '˚': '\u030a', '←': '\u20d6', '↔': '\u20e1'}


def _with_alt(math):
    """Add alttext, the one-line reading of the formula, for scripts that need it as plain text
    (drop-down entries, button names): textContent would include the TeX source."""
    text = re.sub(r'\s+', ' ', plain_text(ET.fromstring(math))).strip()
    text = htmllib.escape(text, quote=True).replace('{{', '{&#123;').replace('%%', '%&#37;')
    return math.replace('<math ', f'<math alttext="{text}" ', 1)


def _script(text, table, mark):
    if text and all(ord(c) in table for c in text):
        return text.translate(table)
    return mark + (text if len(text) == 1 else f'({text})')


def plain_text(element):
    """A one-line reading of a MathML tree, for places that can only hold text."""
    name = element.tag.split('}')[-1]
    if name == 'math' and len(element):
        return plain_text(element[0])
    kids = [plain_text(c) for c in element]
    text = (element.text or '').replace('\u2061', '')
    if name in ('annotation', 'mphantom'):
        return ''
    if name == 'semantics':
        return kids[0]
    if name == 'mspace':
        return ' ' if not element.get('width', '').startswith('-') else ''
    if name in ('mi', 'mn', 'mtext'):
        return text
    if name == 'mo':
        spaced = text in '=<>≤≥≠≈≡→⇒⇔↦∈⊂⊆+−±×∼≃≅∝' and element.get('form') != 'prefix'
        return f' {text} ' if spaced and text else text
    group = lambda s: s if len(s) <= 1 or s.isalnum() else f'({s})'
    if name == 'mfrac':
        return f'{group(kids[0])}/{group(kids[1])}'
    if name == 'msqrt':
        return '√' + group(''.join(kids))
    if name == 'mroot':
        return _script(kids[1], _SUP, '^') + '√' + group(kids[0])
    if name == 'mrow' and element.get('class') in ('tx-overline', 'tx-underline'):
        mark = '\u0305' if element.get('class') == 'tx-overline' else '\u0332'
        return ''.join(c if c.isspace() else c + mark for c in ''.join(kids))
    if name in ('msup', 'mover'):
        if name == 'mover' and element.get('accent') == 'true':
            # keep the accent: without it an estimator or a mean reads as a different symbol
            mark = _COMBINING.get((list(element)[1].text or '') if len(element) > 1 else '')
            return ''.join(c if c.isspace() else c + mark for c in kids[0]) if mark else kids[0]
        return kids[0] + _script(kids[1], _SUP, '^')
    if name in ('msub', 'munder'):
        if element.get('accentunder') == 'true':
            return kids[0]
        return kids[0] + _script(kids[1], _SUB, '_')
    if name in ('msubsup', 'munderover'):
        return kids[0] + _script(kids[1], _SUB, '_') + _script(kids[2], _SUP, '^')
    if name == 'mtr':
        return ' '.join(kids) + '; '
    return ''.join(kids)


_MATH = re.compile(r'<math\b.*?</math>', re.S)

_SECTION = re.compile(r'<section\b(?P<attrs>(?:[^>"]|"[^"]*")*)>(?P<between>\s*<h2\b[^>]*>)(?P<title>.*?)</h2>', re.S)


def _heading_text(title):
    title = re.sub(r'<span class="n">.*?</span>', '', title, flags=re.S)
    title = _MATH.sub(lambda m: htmllib.escape(plain_text(ET.fromstring(m.group(0)))), title)
    return re.sub(r'\s+', ' ', htmllib.unescape(re.sub(r'<[^>]+>', '', title))).strip()


_CONTROL = re.compile(r'<(?P<tag>button|a|summary)\b(?P<attrs>(?:[^>"]|"[^"]*")*)>(?P<body>.*?)</(?P=tag)>', re.S)


def _control_names(html):
    """Checkers and some screen readers find no name in a button or link that holds only MathML."""
    def fix(m):
        body = m.group('body')
        if '<math' not in body or 'aria-label' in m.group('attrs'):
            return m.group(0)
        name = htmllib.escape(_heading_text(body), quote=True)
        return f'<{m.group("tag")}{m.group("attrs")} aria-label="{name}">{body}</{m.group("tag")}>'
    return _CONTROL.sub(fix, html)


def _toc_titles(html):
    """The section list takes a heading's textContent, which would include the TeX annotation:
    give such sections a plain title."""
    def fix(m):
        if '<math' not in m.group('title') or 'data-toc-title' in m.group('attrs'):
            return m.group(0)
        title = htmllib.escape(_heading_text(m.group('title')), quote=True)
        return f'<section{m.group("attrs")} data-toc-title="{title}">{m.group("between")}{m.group("title")}</h2>'
    return _SECTION.sub(fix, html)


# ------------------------------------------------------------------------------ one document
class _Document:
    def __init__(self, ctx, opts, rel, page, macros):
        self.ctx, self.opts, self.rel, self.page, self.macros = ctx, opts, rel, page, macros
        self.count = 0
        self.numbers = {}       # element id -> number text, for eqref links
        self.template = 0

    def problem(self, raw, message, source):
        where = _locate(self.ctx, self.page, raw) or self.rel
        snippet = re.sub(r'\s+', ' ', source).strip()
        if len(snippet) > 80:
            snippet = snippet[:77] + '…'
        file, _, line = where.partition('\n')
        entry = f'{file}: {line + ": " if line else ""}equations: {message} — in "{snippet}"'
        if entry not in self.ctx._equation_problems:
            self.ctx._equation_problems.append(entry)
            self.ctx.warn(entry)

    def error_html(self, el, source, extra):
        label = self.ctx.esc(self.opts['errorLabel'])
        attrs = _render_attrs(extra)
        inner = f'<span class="tx-error-label">{label}</span> <code>{texmath.annotate(source)}</code>'
        cls = 'tx-error tx-display' if el == 'div' else 'tx-error'
        return f'<{el} class="{cls}"{attrs}>{inner}</{el}>'

    def convert(self, source, display, raw):
        """(Result, None) or (None, message)."""
        try:
            return texmath.convert(source, display, self.macros, self.opts['colors']), None
        except texmath.TexError as e:
            near = ''
            if e.pos is not None and 0 < e.pos < len(source):
                near = f' (at character {e.pos + 1}, near "{source[max(0, e.pos - 10):e.pos + 10].strip()}")'
            self.problem(raw, e.message + near, source)
            return None, e.message

    def auto_number(self):
        self.count += 1
        vals = self.ctx.page_vals(self.page) if self.page else {}
        return self.ctx.fmt(self.opts['autoNumber'], count=self.count, num=vals.get('num', ''), badge=vals.get('badge', ''))

    def element(self, el, attrs, inner, raw):
        """The HTML that replaces <span|div class="tex">inner</span|div>."""
        display = el == 'div'
        classes = [c for c in attrs.pop('class', '').split() if c != 'tex']
        number = attrs.pop('data-number', None)
        text = re.sub(r'<!--.*?-->', '', inner, flags=re.S)
        found = _HTML_INSIDE.search(text)
        source = htmllib.unescape(text).strip()
        keep = {k: v for k, v in attrs.items() if k == 'id'}
        if found:
            self.problem(raw, f'HTML element {found.group(0)!r} inside a formula (write &lt; or \\lt for "less than")', source)
            return self.error_html(el, source, keep)
        result, _ = self.convert(source, display, raw)
        if result is None:
            return self.error_html(el, source, keep)
        if result.label and 'id' not in attrs:
            attrs['id'] = result.label
        shown = None
        if not display:
            if result.tag is not None or number is not None:
                self.problem(raw, 'equation numbers need a display formula (<div class="tex">)', source)
        elif result.tag is not None:
            shown = result.tag if result.tag_star else self.ctx.fmt(self.opts['numberFormat'], n=result.tag)
            key = result.tag
        elif not result.nonumber and number != 'none':
            if number not in (None, '', 'auto'):
                key = number
                shown = self.ctx.fmt(self.opts['numberFormat'], n=key)
            elif (number is not None or self.opts['numbering'] == 'all') and not self.template:
                key = self.auto_number()
                shown = self.ctx.fmt(self.opts['numberFormat'], n=key)
        if shown is not None:
            attrs['data-tx-num'] = key
            if 'id' in attrs:
                self.numbers[attrs['id']] = key
        math = _with_alt(texmath.math_element(result, source))
        kind = 'tx-display' if display else 'tx-inline'
        cls = ' '.join(['tx', kind] + classes + (['tx-numbered'] if shown is not None else []))
        head = f'<{el} class="{self.ctx.esc(cls)}"{_render_attrs(attrs)}>'
        if not display:
            return f'{head}{math}</{el}>'
        num = ''
        if shown is not None:
            sr = self.opts.get('numberLabel')
            sr = f'<span class="sr-only">{self.ctx.esc(sr)} </span>' if sr else ''
            num = f'<span class="tx-num">{sr}{self.ctx.esc(shown)}</span>'
        return f'{head}<{el} class="tx-scroll">{math}</{el}>{num}</{el}>'

    # ---- $…$ and friends in running text ----
    def delimiter_pattern(self):
        parts = []
        if self.opts.get('bracketDelimiters'):
            parts += [r'\\\[(?P<bd>.+?)\\\]', r'\\\((?P<bi>.+?)\\\)']
        if self.opts.get('dollarDelimiters'):
            parts += [r'(?P<esc>\\\$)', r'\$\$(?P<dd>.+?)\$\$',
                      # as in Pandoc: no space inside the dollars, no digit after the closing one
                      r'(?<!\$)\$(?![\s$])(?P<di>(?:\\.|[^$\\])+?)(?<![\s\\])\$(?![\d$])']
        return re.compile('|'.join(parts), re.S) if parts else None

    def text(self, segment, rx):
        def sub(m):
            g = m.groupdict()
            if g.get('esc'):
                return '&#36;'
            display = g.get('bd') is not None or g.get('dd') is not None
            raw = next(g[k] for k in ('bd', 'bi', 'dd', 'di') if g.get(k) is not None)
            source = htmllib.unescape(raw).strip()
            result, _ = self.convert(source, display, m.group(0))
            if result is None:
                return self.error_html('span', source, {})
            math = _with_alt(texmath.math_element(result, source))
            if not display:
                return f'<span class="tx tx-inline">{math}</span>'
            # spans, so that a delimited formula inside <p> stays valid HTML
            return f'<span class="tx tx-display"><span class="tx-scroll">{math}</span></span>'
        return rx.sub(sub, segment)

    def run(self, doc):
        rx = self.delimiter_pattern()
        out, last, pos = [], 0, 0
        opaque = []             # open elements whose content is left alone
        while True:
            m = _TAG.search(doc, pos)
            end = m.start() if m else len(doc)
            if rx and not opaque and end > pos:
                segment = doc[pos:end]
                new = self.text(segment, rx)
                if new != segment:
                    out += [doc[last:pos], new]
                    last = end
            if not m:
                break
            pos = m.end()
            name = (m.group('name') or '').lower()
            if not name:
                continue
            if m.group('close'):
                if name == 'template':
                    self.template = max(0, self.template - 1)
                if opaque and name == opaque[-1]:
                    opaque.pop()
                continue
            if name in _RAW:
                stop = re.compile(r'</' + name + r'\s*>', re.I).search(doc, pos)
                pos = stop.end() if stop else len(doc)
                continue
            selfclosed = m.group(0).endswith('/>')
            if name == 'template':
                self.template += 1
            if name in _VOID or selfclosed:
                continue
            if opaque:
                if name == opaque[-1]:
                    opaque.append(name)
                continue
            attrs = _attrs(m.group('attrs'))
            classes = set(attrs.get('class', '').split())
            if name in ('span', 'div') and 'tex' in classes:
                close = _closing(doc, name, pos)
                if close is None:
                    self.problem(m.group(0), f'<{name} class="tex"> is never closed', doc[pos:pos + 60])
                    continue
                raw = doc[m.start():close[1]]
                out += [doc[last:m.start()], self.element(name, attrs, doc[pos:close[0]], raw)]
                last = pos = close[1]
            elif name in _OPAQUE or classes & _OPAQUE_CLASSES or classes & {'tx'}:
                opaque.append(name)
        out.append(doc[last:])
        return ''.join(out)


def _closing(doc, name, pos):
    """(start, end) of the end tag that closes the element opened just before pos."""
    level = 1
    for m in re.compile(r'<!--.*?-->|<(/?)' + name + r'(?=[\s/>])[^>]*>', re.S | re.I).finditer(doc, pos):
        if m.group(1) is None:
            continue
        level += -1 if m.group(1) else 1
        if not level:
            return m.start(), m.end()
    return None


def _locate(ctx, page, raw):
    """'content/…\\nline N' of the source file that holds this markup, or None."""
    cache = getattr(ctx, '_equation_sources', None)
    if cache is None:
        cache = ctx._equation_sources = {}
        if ctx.content_dir.exists():
            for f in sorted(ctx.content_dir.rglob('*.html')):
                cache[f] = f.read_text(encoding='utf-8', errors='replace')
    files = list(cache)
    if page and page.get('source'):
        files.sort(key=lambda f: f != ctx.content_dir / page['source'])
    for f in files:
        at = cache[f].find(raw)
        if at >= 0:
            line = cache[f].count('\n', 0, at) + 1
            return f'{f.relative_to(ctx.site_dir)}\nline {line}'
    return None


# ------------------------------------------------------------------------------ eqref links
_EQREF = re.compile(r'<a\b(?P<attrs>(?:[^>"]|"[^"]*")*)>(?P<text>.*?)</a>', re.S)
_NUMBERED = re.compile(r'<(?:div|span) class="[^"]*\btx-numbered\b[^"]*"[^>]*>')
_SKIP_REFS = re.compile(r'(<(script|style|pre|code)\b.*?</\2\s*>)', re.S | re.I)


def _numbers(doc):
    out = {}
    for m in _NUMBERED.finditer(doc):
        a = _attrs(m.group(0))
        if a.get('id') and 'data-tx-num' in a:
            out[a['id']] = a['data-tx-num']
    return out


def _link(ctx, opts, rel, numbers, ids, document):
    def fix(m):
        a = _attrs(m.group('attrs'))
        if 'eqref' not in a.get('class', '').split():
            return m.group(0)
        href = a.get('href', '')
        file, sep, frag = href.partition('#')
        target = file or rel
        attrs = m.group('attrs')
        if sep and not file and frag not in ids.get(rel, ()):
            # a sheet gathered onto another page: point back at the page that has the equation
            homes = [r for r, found in ids.items() if frag in found]
            if len(homes) == 1:
                target = homes[0]
                attrs = attrs.replace(f'href="{href}"', f'href="{ctx.esc(target)}#{ctx.esc(frag)}"')
        number = numbers.get(target, {}).get(frag)
        text = m.group('text')
        if not sep or number is None:
            why = 'has no number' if frag in ids.get(target, ()) else 'does not exist'
            document.problem(m.group(0), f'eqref: the equation "{href}" {why}', href)
            number = None
        if not text.strip() or '{n}' in text:
            if number is None:
                text = ctx.esc(opts['refMissing'])
            elif '{n}' in text:
                text = text.replace('{n}', ctx.esc(number))
            else:
                text = ctx.esc(ctx.fmt(opts['refText'], n=number))
        return f'<a{attrs}>{text}</a>'

    parts = _SKIP_REFS.split(document.html)
    out = []
    i = 0
    while i < len(parts):
        out.append(_EQREF.sub(fix, parts[i]))
        if i + 1 < len(parts):
            out.append(parts[i + 1])
        i += 3
    return ''.join(out)


def finalize(ctx, opts, outputs):
    ctx._equation_sources = None
    pages = {p['file']: p for p in ctx.ready_pages()}
    shared = dict(opts['macros'])
    local = {}
    for rel, page in pages.items():
        raw = (page.get('meta') or {}).get('texMacros')
        local[rel] = _macros(raw, f'{page.get("source", rel)}: "texMacros"', ctx.warn)
    every = dict(shared)
    for m in local.values():
        every.update(m)

    delimiters = opts.get('dollarDelimiters') or opts.get('bracketDelimiters')
    documents = {}
    for rel in list(outputs):
        if not rel.endswith('.html'):
            continue
        html = outputs[rel]
        macros = dict(shared, **local[rel]) if rel in pages else every
        document = _Document(ctx, opts, rel, pages.get(rel), macros)
        if delimiters or re.search(r'class=["\'][^"\']*(?<![\w-])tex(?![\w-])', html):
            html = document.run(html)
        document.html = html
        documents[rel] = document

    numbers = {rel: _numbers(d.html) for rel, d in documents.items()}
    ids = {rel: set(re.findall(r'\sid="([^"]*)"', d.html)) for rel, d in documents.items()}
    for rel, document in documents.items():
        html = document.html
        if 'eqref' in html:
            html = _link(ctx, opts, rel, numbers, ids, document)
        outputs[rel] = _control_names(_toc_titles(html)) if '<math' in html else html


def check(ctx, opts, outputs):
    return list(getattr(ctx, '_equation_problems', []))
