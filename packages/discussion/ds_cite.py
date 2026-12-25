"""References, citations and footnotes: pure functions used by build.py (no site context needed)."""
import json
import re
import unicodedata

from ds_html import apply, parse, start_tag

TYPES = ('book', 'article', 'chapter', 'web', 'other')
FIELDS = ('type', 'authors', 'author', 'editors', 'year', 'title', 'short', 'container', 'publisher', 'place',
          'volume', 'issue', 'pages', 'edition', 'url', 'note', 'date')
KEY_RX = re.compile(r'^[A-Za-z0-9][\w:.-]*$')


def fill(template, vals):
    """Fill {name} placeholders; leaves unknown ones."""
    return re.sub(r'\{(\w+)\}', lambda m: str(vals.get(m.group(1), m.group(0))), str(template or ''))


def load_references(text):
    """(refs, problems) from the text of a references file: {"key": {fields}, …}."""
    try:
        data = json.loads(text)
    except ValueError as e:
        return {}, [f'not valid JSON ({e})']
    if isinstance(data, dict) and isinstance(data.get('references'), dict):
        data = data['references']
    if not isinstance(data, dict):
        return {}, ['must be an object of "key": {fields}']
    refs, problems = {}, []
    for key, r in data.items():
        if key.startswith('$'):
            continue
        if not KEY_RX.match(key):
            problems.append(f'"{key}": keys are letters, digits, and . : - _ (no spaces)')
        if not isinstance(r, dict):
            problems.append(f'"{key}": the entry must be an object')
            continue
        for f in r:
            if f not in FIELDS:
                problems.append(f'"{key}": unknown field "{f}"')
        if not r.get('title'):
            problems.append(f'"{key}": no "title"')
        if r.get('type', 'other') not in TYPES:
            problems.append(f'"{key}": unknown type {r.get("type")!r} (one of {", ".join(TYPES)})')
        for f in ('authors', 'editors'):
            v = r.get(f)
            if v is not None and not (isinstance(v, str) or isinstance(v, list) and all(
                    isinstance(x, str) or isinstance(x, dict) and (x.get('family') or x.get('name')) for x in v)):
                problems.append(f'"{key}": "{f}" must be a string or a list of "Family, Given" strings')
                r = dict(r, **{f: []})
        refs[key] = r
    return refs, problems


def names(value):
    """[(family, given)] from "Family, Given" strings, {"family","given"} or {"name": organisation}."""
    if not value:
        return []
    out = []
    for n in value if isinstance(value, list) else [value]:
        if isinstance(n, dict):
            out.append((n.get('family') or n.get('name') or '', n.get('given') or ''))
        else:
            family, _, given = str(n).partition(',')
            out.append((family.strip(), given.strip()))
    return out


def authors_of(r):
    return names(r.get('authors') or r.get('author'))


def join_names(parts, o, serial=False):
    a = o.get('andWord') or '&'
    if len(parts) < 3:
        sep = ', ' if serial and len(parts) == 2 and ',' in parts[0] else ' '
        return (sep + a + ' ').join(parts)
    return ', '.join(parts[:-1]) + f', {a} ' + parts[-1]


def list_authors(people, o):
    """Authors in a reference list: the first one inverted, the rest in reading order."""
    out = []
    for i, (fam, giv) in enumerate(people):
        out.append(fam if not giv else (f'{fam}, {giv}' if i == 0 else f'{giv} {fam}'))
    limit = o.get('listEtAlFrom') or 0
    if limit and len(out) >= limit:
        return f'{out[0]}, {o.get("etAl")}'
    return join_names(out, o, serial=True)


def cite_authors(r, o):
    fams = [f for f, _ in authors_of(r)]
    if not fams:
        return short_title(r)
    limit = o.get('citeEtAlFrom') or 0
    if limit and len(fams) >= limit:
        return f'{fams[0]} {o.get("etAl")}'
    return join_names(fams, o)


def short_title(r):
    if r.get('short'):
        return str(r['short'])
    words = str(r.get('title', '')).split(':')[0].split()
    return ' '.join(words[:4]) + ('…' if len(words) > 4 else '')


def year_of(r):
    """The year as a whole number (negative: before the common era), or None."""
    m = re.match(r'\s*(-?\d+)', str(r.get('year') or ''))
    return int(m.group(1)) if m else None


def shown_date(r, o):
    """The date printed for a work. An entry's "date" replaces its year; "" or false prints none."""
    if 'date' in r:
        return str(r['date'] or '')
    year = str(r.get('year') or '')
    if re.match(r'-\d+$', year):
        return fill(o.get('eraBce') or '{year} BCE', {'year': year[1:]})
    return year or str(o.get('noDate') or '')


def sort_key(r, o=None):
    def norm(s):
        return ''.join(c for c in unicodedata.normalize('NFKD', str(s).casefold()) if not unicodedata.combining(c))
    people = authors_of(r)
    lead = ' '.join(f'{f} {g}' for f, g in people) if people else r.get('title', '')
    year = year_of(r)
    last = (o or {}).get('undatedSort') == 'last'
    return (norm(lead), ((1 if last else 0) if year is None else (0 if last else 1)), year or 0, norm(r.get('title', '')))


def year_suffixes(refs, o):
    """{key: 'a'|'b'…} for works that would read the same in an author-year citation."""
    same = {}
    for k, r in refs.items():
        if shown_date(r, o):            # a work printed without a date cannot carry a letter after it
            same.setdefault((cite_authors(r, o), shown_date(r, o)), []).append(k)
    out = {}
    for group in same.values():
        if len(group) > 1:
            for i, k in enumerate(sorted(group, key=lambda k: (sort_key(refs[k], o), k))):
                out[k] = 'abcdefghijklmnopqrstuvwxyz'[i % 26]
    return out


def template(tmpl, vals, esc):
    """Expand a style template: {field} is replaced, a <<…>> group disappears when any of its fields
    is empty, *…* becomes italics. Values and literal text are escaped."""
    def render(part, group):
        tokens = re.split(r'(\{\w+\})', part)
        out = []
        for i, tok in enumerate(tokens):
            if i % 2:
                v = str(vals.get(tok[1:-1]) or '')
                if not v and group:
                    return None
                out.append(('v', v))
            elif tok:
                out.append(('t', tok))
        return out

    tokens = []
    for i, part in enumerate(re.split(r'<<(.*?)>>', str(tmpl or ''), flags=re.S)):
        got = render(part, i % 2 == 1)
        tokens += got or []
    out, last = [], ''
    for kind, text in tokens:
        if kind == 't':
            # "J." followed by the template's "." (or "?" then ".") must not double up
            stopped = re.search(r'[.?!]["”’\']*$', last)
            if text[:1] == '.' and stopped:
                text = text[1:]
            out.append(esc(text).replace('*', '\x01'))
        else:
            out.append(esc(text))
        last = (text or last) if re.search(r'\w|[.?!]', text) else last
    s = ''.join(out)
    s = re.sub('\x01(.*?)\x01', r'<em>\1</em>', s).replace('\x01', '')
    return s.strip()


def entry_html(key, r, preset, o, esc, suffix=''):
    entries = preset.get('entries') or {}
    year = shown_date(r, o)
    vals = {f: r.get(f) for f in FIELDS}
    vals.update(authors=list_authors(authors_of(r), o),
                editors=join_names([f'{g} {f}'.strip() for f, g in names(r.get('editors'))], o),
                year=year + suffix)
    html = template(entries.get(r.get('type', 'other')) or entries.get('other'), vals, esc)
    if r.get('note'):
        html += ' ' + esc(r['note'])
    url = str(r.get('url') or '')
    if url and o.get('showUrls') and re.match(r'https?://', url):
        html += f' <a class="ds-url" href="{esc(url)}">{esc(url)}</a>'
    return html


class Citer:
    """Citation text for one page: numbers works in the order they are first cited."""

    def __init__(self, refs, preset, o, esc):
        self.refs, self.preset, self.o, self.esc = refs, preset, o, esc
        self.order = []
        self.suffix = year_suffixes(refs, o) if preset.get('yearSuffix') else {}
        count = {}
        for r in refs.values():
            a = cite_authors(r, o)
            count[a] = count.get(a, 0) + 1
        self.shared = {a for a, n in count.items() if n > 1}
        self.ambiguous = self.shared if preset.get('addTitle') else set()

    def loc(self, page, loc=''):
        """The locator: "loc" is printed as written, "page" gets the style's page prefix."""
        out = []
        if loc:
            out.append(fill(self.preset.get('locFormat') or '{loc}', {'loc': loc}))
        if page:
            many = re.search(r'[-–,]', page)
            out.append(fill(self.preset.get('pagesFormat' if many else 'pageFormat') or '{page}', {'page': page}))
        return ', '.join(out)

    def item(self, key, page, narrative, loc=''):
        r = self.refs[key]
        if key not in self.order:
            self.order.append(key)
        authors = cite_authors(r, self.o)
        date = shown_date(r, self.o)
        # undated works by one author are told apart by title, as there is no year to add a letter to
        undated_twin = self.preset.get('yearSuffix') and not date and authors in self.shared
        if (authors in self.ambiguous or undated_twin) and authors_of(r):
            authors += ', ' + short_title(r)
        year = date + self.suffix.get(key, '') if date else ''
        where = self.loc(page, loc)
        vals = {'n': self.order.index(key) + 1, 'authors': authors, 'loc': where, 'year': year,
                'yearloc': ', '.join(x for x in (year, where) if x)}
        return template(self.preset.get('narrative' if narrative else 'item'), vals, self.esc)


def rewrite_cites(src, citer, list_href=''):
    """Fill every <a class="ds-cite" data-ref="key [key…]" data-page="…" data-loc="…">. -> (html, problems)."""
    root, _ = parse(src)
    edits, problems = [], []
    esc, preset = citer.esc, citer.preset
    for n in root.walk():
        if not n.has('ds-cite'):
            continue
        keys = (n.attrs.get('data-ref') or '').split()
        if not keys:
            problems.append('.ds-cite without data-ref')
            continue
        missing = [k for k in keys if k not in citer.refs]
        if missing:
            problems += [f'unknown reference key "{k}"' for k in missing]
            edits.append((n.open_end, n.close_start, esc('[?' + ' '.join(missing) + ']')))
            continue
        narrative = n.attrs.get('data-mode') == 'narrative'
        page = n.attrs.get('data-page', '').strip()
        loc = n.attrs.get('data-loc', '').strip()
        links = []
        for k in keys:
            one = len(keys) == 1
            text = citer.item(k, page if one else '', narrative, loc if one else '')
            href = f'{list_href}#dsref-{k}' if list_href is not None else ''
            links.append((href, text))
        a, b = ('', '') if narrative else (esc(preset.get('open') or ''), esc(preset.get('close') or ''))
        sep = esc(preset.get('sep') or '; ')
        own = n.inner(src).strip()
        attrs = dict(n.attrs)
        attrs.pop('href', None)
        if len(keys) == 1:
            if links[0][0]:
                attrs['href'] = links[0][0]
            html = start_tag('a', attrs) + (own or a + links[0][1] + b) + '</a>'
        else:
            body = sep.join(f'<a href="{esc(h)}">{t}</a>' if h else t for h, t in links)
            html = start_tag('span', attrs) + a + body + b + '</span>'
        edits.append((n.start, n.end, html))
    return apply(src, edits), problems


def reference_list(refs, keys, preset, o, esc, suffix, heading='', after=''):
    """The list shown at <!-- references -->. keys: the works cited, in first-citation order."""
    if not keys:
        return ''
    numbered = preset.get('numbered')
    if not numbered:
        keys = sorted(keys, key=lambda k: sort_key(refs[k], o))
    items = ''.join(f'<li id="dsref-{esc(k)}">{entry_html(k, refs[k], preset, o, esc, suffix.get(k, ""))}</li>'
                    for k in keys)
    tag = 'ol' if numbered else 'ul'
    cls = 'ds-reflist' + (' ds-numbered' if numbered else '')
    head = f'<h3>{esc(heading)}</h3>' if heading else ''
    return f'<div class="ds-references">{head}<{tag} class="{cls}">{items}</{tag}>{after}</div>'


def footnotes(src, o, esc, start=0):
    """Turn <span class="ds-fn">…</span> into numbered marks (from start + 1) and collect the notes.
    -> (html with marks, footnote list html or '', problems)"""
    root, _ = parse(src)
    edits, notes, problems = [], [], []
    for n in root.walk():
        if not n.has('ds-fn') or n.inside('ds-fn'):
            continue
        if any(a.tag in ('script', 'template', 'pre', 'code') for a in _ancestors(n)):
            continue
        inner = n.inner(src).strip()
        if not inner:
            problems.append('empty .ds-fn footnote')
        notes.append(inner)
        i = start + len(notes)
        label = esc(fill(o.get('footnoteLabel'), {'n': i}))
        edits.append((n.start, n.end,
                      f'<sup class="ds-fnref"><a id="dsfnref-{i}" href="#dsfn-{i}" aria-label="{label}">{i}</a></sup>'))
    if not notes:
        return src, '', problems
    back = esc(o.get('footnoteBack') or '')
    items = ''.join(f'<li id="dsfn-{i}">{t} <a class="ds-fnback" href="#dsfnref-{i}" aria-label="{back}">↩</a></li>'
                    for i, t in enumerate(notes, start + 1))
    head = f'<h3>{esc(o["footnotesHeading"])}</h3>' if o.get('footnotesHeading') else ''
    first = f' start="{start + 1}"' if start else ''
    return apply(src, edits), f'<div class="ds-footnotes">{head}<ol{first}>{items}</ol></div>', problems


def _ancestors(n):
    while n.parent is not None:
        n = n.parent
        yield n


def keys_in(fragment):
    """Reference keys of every filled .ds-cite in a piece of the finished page."""
    root, _ = parse(fragment)
    return [k for n in root.walk() if n.has('ds-cite') for k in (n.attrs.get('data-ref') or '').split()]
