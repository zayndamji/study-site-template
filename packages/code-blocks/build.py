"""code-blocks: `study.py check` reports unknown language names and data-mark lines that do not exist."""
import re
from html.parser import HTMLParser

# Names code-blocks.js knows (a test keeps the two lists in step).
LANGUAGES = ('cpp c java js ts py rust go swift kotlin haskell asm bash console makefile sql r matlab '
             'verilog vhdl json html css diff text').split()
ALIASES = dict(pair.split('=') for pair in (
    'c++=cpp cc=cpp h=cpp hpp=cpp javascript=js jsx=js mjs=js typescript=ts tsx=ts python=py python3=py '
    'plain=text none=text s=asm assembly=asm nasm=asm gas=asm x86=asm arm=asm riscv=asm mips=asm '
    'sh=bash shell=bash zsh=bash shell-session=console shellsession=console terminal=console make=makefile '
    'mk=makefile m=matlab octave=matlab v=verilog sv=verilog systemverilog=verilog vhd=vhdl jsonc=json '
    'xml=html htm=html svg=html rs=rust golang=go hs=haskell kt=kotlin kts=kotlin patch=diff').split())
KEYS = ('extends', 'kw', 'ty', 'line', 'block', 'str', 'caseInsensitive', 'functions', 'aliases')

_CLASS = re.compile(r'(?:^|\s)language-([\w+#-]+)')
_VOID = ('br', 'hr', 'img', 'input', 'wbr', 'meta', 'link')


def _words(v):
    return [str(x) for x in v] if isinstance(v, list) else str(v or '').split()


def known_names(custom):
    """Every accepted language name, given the "languages" option."""
    names = set(LANGUAGES) | set(ALIASES)
    for name, spec in (custom or {}).items():
        names.add(str(name).lower())
        if isinstance(spec, dict):
            names |= {a.lower() for a in _words(spec.get('aliases'))}
    return names


def check_languages(custom):
    """Problems with the "languages" option, as strings."""
    if not isinstance(custom, dict):
        return ['"languages" must be an object of name: settings']
    out, known = [], known_names(custom)
    for name, spec in custom.items():
        where = f'language {name!r}'
        if not isinstance(spec, dict):
            out.append(f'{where}: the settings must be an object')
            continue
        out += [f'{where}: unknown key {k!r} (known: {", ".join(KEYS)})' for k in spec if k not in KEYS]
        if 'extends' in spec and str(spec['extends']).lower() not in known:
            out.append(f'{where}: "extends" names an unknown language {spec["extends"]!r}')
        for key in ('kw', 'ty', 'line', 'str', 'aliases'):
            v = spec.get(key, '')
            if not (isinstance(v, str) or isinstance(v, list) and all(isinstance(x, str) for x in v)):
                out.append(f'{where}: "{key}" must be a string or a list of strings')
        block = spec.get('block')
        if block:
            pairs = block if isinstance(block, list) and isinstance(block[0], list) else [block]
            if not all(isinstance(p, list) and len(p) == 2 and all(isinstance(x, str) and x for x in p) for p in pairs):
                out.append(f'{where}: "block" must be [open, close] or a list of such pairs')
    return out


def line_count(text):
    """Lines of a listing as code-blocks.js shows it (common indent and outer blank lines removed)."""
    s = re.sub(r'\r\n?', '\n', text)
    s = re.sub(r'\n[ \t]*\Z', '', re.sub(r'\A\n', '', s))
    rows = s.split('\n')
    indents = [len(re.match(r'[ \t]*', r).group(0)) for r in rows if r.strip()]
    if indents:
        rows = [r[min(indents):] for r in rows]
    if len(rows) > 1 and not rows[-1]:
        rows.pop()
    return len(rows)


class _Listings(HTMLParser):
    """Collects every <pre> (language names, data-mark, text) and inline <code> language."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.pres, self.inline, self.pre = [], [], None

    def handle_starttag(self, tag, attrs):
        a = {k: v or '' for k, v in attrs}
        found = _CLASS.search(a.get('class', ''))
        lang = a.get('data-lang') or (found.group(1) if found else '')
        line = self.getpos()[0]
        if tag == 'pre':
            self.pre = {'line': line, 'mark': a.get('data-mark'), 'lang': lang, 'text': []}
        elif tag == 'code' and lang:
            if self.pre is None:
                self.inline.append((line, lang))
            elif not self.pre['lang']:
                self.pre['lang'] = lang

    def handle_startendtag(self, tag, attrs):
        if tag not in _VOID:
            self.handle_starttag(tag, attrs)

    def handle_data(self, data):
        if self.pre is not None:
            self.pre['text'].append(data)

    def handle_endtag(self, tag):
        if tag == 'pre' and self.pre is not None:
            text = ''.join(self.pre['text'])
            # a browser drops one newline right after <pre>
            self.pre['text'] = text[1:] if text.startswith('\n') else text
            self.pres.append(self.pre)
            self.pre = None


def check_html(html, known):
    """Problems in one page: (line, message) pairs."""
    p = _Listings()
    p.feed(html)
    p.close()
    out = [(line, f'unknown language {lang!r}') for line, lang in p.inline if lang.lower() not in known]
    for pre in p.pres:
        if pre['lang'] and pre['lang'].lower() not in known:
            out.append((pre['line'], f'unknown language {pre["lang"]!r}'))
        if pre['mark'] is None:
            continue
        total = line_count(pre['text'])
        for part in filter(None, re.split(r'[\s,]+', pre['mark'])):
            m = re.match(r'(\d+)(?:-(\d+))?\Z', part)
            first, last = (int(m.group(1)), int(m.group(2) or m.group(1))) if m else (0, 0)
            if not m or first < 1 or last < first:
                out.append((pre['line'], f'data-mark: cannot read {part!r} (write e.g. "2,4-6")'))
            elif last > total:
                out.append((pre['line'], f'data-mark: line {part} is beyond the listing ({total} line{"" if total == 1 else "s"})'))
    return sorted(out)


def check(ctx, opts, outputs):
    custom = opts.get('languages') or {}
    problems = [f'site.json: code-blocks: {p}' for p in check_languages(custom)]
    known = known_names(custom if isinstance(custom, dict) else {})
    default = str(opts.get('defaultLang') or '')
    if default and default.lower() not in known:
        problems.append(f'site.json: code-blocks: defaultLang: unknown language {default!r}')
    for rel, html in sorted(outputs.items()):
        if rel.endswith('.html') and ('<pre' in html or '<code' in html):
            problems += [f'{rel}: line {line}: code-blocks: {msg}' for line, msg in check_html(html, known)]
    return problems
