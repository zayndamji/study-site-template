"""answer-check build hooks: report question specs that the browser could not grade."""
from html.parser import HTMLParser
import re

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
TYPES = ('numeric', 'text', 'multi', 'order', 'match', 'written')
COMMON = {'type', 'q', 'attempts'}
ATTRS = {
    'numeric': {'answer', 'unit', 'si', 'unit-required', 'tol', 'rel-tol', 'decimal', 'thousands'},
    'text': {'answer', 'case-sensitive', 'collapse-spaces', 'ignore-punctuation', 'ignore-accents'},
    'multi': {'answer'},
    'order': {'answer'},
    'match': set(),
    'written': {'words', 'rows'},
}
BOOLS = ('si', 'unit-required', 'thousands', 'case-sensitive', 'collapse-spaces', 'ignore-punctuation', 'ignore-accents')


class Node:
    def __init__(self, tag, attrs, line):
        self.tag, self.line, self.text = tag, line, ''
        self.attrs = {k: (v if v is not None else '') for k, v in attrs}
        self.children = []

    @property
    def classes(self):
        return (self.attrs.get('class') or '').split()

    def walk(self):
        """Descendants in document order, not looking inside <template>."""
        for child in self.children:
            yield child
            if child.tag != 'template':
                yield from child.walk()

    def direct(self, cls):
        return [c for c in self.children if cls in c.classes]


class Tree(HTMLParser):
    """A minimal element tree, enough to find questions and their lists."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node('#root', [], 0)
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        if tag in ('li', 'p'):  # an unclosed item ends where the next begins
            for i in range(len(self.stack) - 1, 0, -1):
                if self.stack[i].tag == tag:
                    del self.stack[i:]
                    break
                if self.stack[i].tag in ('ul', 'ol', 'div', 'template'):
                    break
        node = Node(tag, attrs, self.getpos()[0])
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(Node(tag, attrs, self.getpos()[0]))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1].text += data


# ---------- numbers: the same spellings the browser reads, with a decimal point ----------
_NUM = r'(?:[1-9]\d{0,2}(?P<sep>[, ])\d{3}(?:(?P=sep)\d{3})*(?!\d)|\d+)(?:\.\d*)?|\.\d+'
_SUPER = str.maketrans('⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺', '0123456789-+')
_PREFIXES = ('da', 'Y', 'Z', 'E', 'P', 'T', 'G', 'M', 'k', 'h', 'd', 'c', 'm', 'µ', 'u', 'n', 'p', 'f', 'a', 'z', 'y')


def _clean(s):
    s = re.sub('[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+', lambda m: '^' + m.group(0).translate(_SUPER), s)
    s = re.sub('[\u2212\u2012\u2013\ufe63\uff0d]', '-', s)
    return re.sub(r'\s+', ' ', s).strip()


def parse_number(s):
    """(value, rest) for a number at the start of `s`, or None."""
    s = _clean(s)
    sign = 1
    m = re.match(r'([+-]) ?', s)
    if m:
        sign, s = (-1 if m.group(1) == '-' else 1), s[m.end():]
    part = r'\d+(?:\.\d+)?'
    m = re.match(r'(?:(\d+) (?=\d+ ?/))?(%s) ?/ ?(%s)(?![\d.,])' % (part, part), s)
    if m:
        if float(m.group(3)) == 0:
            return None
        value = int(m.group(1) or 0) + float(m.group(2)) / float(m.group(3))
        rest = s[m.end():]
    else:
        m = re.match(_NUM, s)
        if not m:
            return None
        value = float(re.sub(r'[, ]', '', m.group(0)))
        rest = s[m.end():]
        e = (re.match(r'[eE]([+-]?\d+)', rest)
             or re.match(r' ?[×x*·⋅] ?10(?:\^|\*\*) ?[({]?([+-]?\d+)[)}]?', rest))
        power = re.match(r' ?(?:\^|\*\*) ?[({]?([+-]?\d+)[)}]?', rest) if m.group(0) == '10' else None
        try:
            if e:
                value *= 10.0 ** int(e.group(1))
                rest = rest[e.end():]
            elif power:
                value = 10.0 ** int(power.group(1))
                rest = rest[power.end():]
        except OverflowError:
            return None
    if re.match(r'\d|[.,] ?\d| \d', rest) or value == float('inf'):
        return None
    return sign * value, rest.strip()


def norm_unit(u):
    u = _clean(u).replace('\u03bc', 'µ').replace('\u2126', 'Ω')
    u = re.sub(r' ?([/^·]) ?', r'\1', u)
    u = re.sub(r'[⋅*]', '·', u).replace(' ', '·')
    return re.sub(r'\.$', '', re.sub(r'·+', '·', u))


def unit_known(given, units, si):
    g = norm_unit(given)

    def same(a, b):
        return a == b or (len(b) >= 3 and b.isalpha() and a.lower() == b.lower())

    names = [norm_unit(u) for u in units]
    if any(same(g, u) for u in names):
        return True
    return bool(si) and any(g.startswith(p) and same(g[len(p):], u) for p in _PREFIXES for u in names)


def split_list(s):
    return [x.strip() for x in (s or '').split('|') if x.strip()]


def _tolerance(raw):
    """(fraction_or_value, is_percent) or None."""
    got = parse_number(raw)
    if not got or got[0] < 0 or got[1] not in ('', '%'):
        return None
    return (got[0] / 100 if got[1] == '%' else got[0]), got[1] == '%'


# ---------- checks ----------
def _numeric(q, opts, report):
    a = q.attrs
    units = split_list(a.get('data-unit'))
    si = a['data-si'] != 'false' if 'data-si' in a else opts.get('siPrefixes')
    answer = a.get('data-answer', '').strip()
    if not answer:
        report('has no data-answer')
    else:
        lead = next((u for u in units if not re.search(r'\d', u) and answer.startswith(u)), '')
        got = parse_number(answer[len(lead):])
        if not got:
            report(f'data-answer "{answer}" is not a number (write it with a decimal point)')
        else:
            rest = got[1]
            if rest and not (rest == '%' and not units) and not unit_known(rest, units, si):
                report(f'data-answer "{answer}" ends in "{rest}", which is not one of its units')
    if a.get('data-decimal', 'point') not in ('point', 'comma'):
        report(f'data-decimal must be "point" or "comma", not "{a["data-decimal"]}"')
    if 'data-tol' in a:
        t = _tolerance(a['data-tol'])
        if t is None or t[1]:
            report(f'data-tol "{a["data-tol"]}" must be a number of zero or more (percentages go in data-rel-tol)')
    if 'data-rel-tol' in a:
        t = _tolerance(a['data-rel-tol'])
        if t is None:
            report(f'data-rel-tol "{a["data-rel-tol"]}" must be a fraction or percentage of zero or more')
        elif t[0] >= 1:
            report(f'data-rel-tol "{a["data-rel-tol"]}" accepts an error of 100% or more (write 5% or 0.05)')
    if 'data-unit' in a and not units:
        report('data-unit is empty')


def _values(q, cls, report):
    """The data-v values of the items of one authored list (position when absent)."""
    lists = q.direct(cls)
    if not lists:
        report(f'needs a list with class "{cls}" directly inside it')
        return None
    items = [c for c in lists[0].children if c.tag == 'li']
    values = [li.attrs.get('data-v') or str(i) for i, li in enumerate(items)]
    for v in sorted({v for v in values if values.count(v) > 1}):
        report(f'{cls}: value "{v}" is used twice')
    if len(items) < 2:
        report(f'{cls} needs at least two items')
    return values


def _question(q, opts, report):
    a = q.attrs
    kind = a.get('data-type')
    if kind not in TYPES:
        report(f'unknown data-type "{kind or ""}" (use {", ".join(TYPES)})')
        return
    for name in a:
        if name.startswith('data-') and name[5:] not in COMMON | ATTRS[kind]:
            report(f'attribute {name} is not used by {kind} questions')
    for name in BOOLS:
        if a.get('data-' + name, 'true') not in ('true', 'false'):
            report(f'data-{name} must be "true" or "false"')
    for name in ('attempts', 'words', 'rows'):
        if 'data-' + name in a and not a['data-' + name].isdigit():
            report(f'data-{name} must be a whole number')
    if kind == 'numeric':
        _numeric(q, opts, report)
    elif kind == 'text':
        scripts = [c for c in q.children if c.tag == 'script' and 'ac-accept' in c.classes]
        accepted = [x.strip() for x in scripts[0].text.split('\n') if x.strip()] if scripts else split_list(a.get('data-answer'))
        if not accepted:
            report('has no accepted answer (data-answer or <script type="text/plain" class="ac-accept">)')
    elif kind in ('multi', 'order'):
        values = _values(q, 'ac-opts' if kind == 'multi' else 'ac-items', report)
        answer = split_list(a.get('data-answer'))
        if not answer:
            report('has no data-answer')
        elif values is not None:
            for v in answer:
                if v not in values:
                    report(f'data-answer "{v}" is not among its items ({", ".join(values)})')
            if len(set(answer)) != len(answer):
                report('data-answer names an item twice')
            if kind == 'order':
                if len(answer) != len(values) or set(answer) != set(values):
                    report('data-answer must name every item exactly once')
                elif answer == values:
                    report('the items are already listed in the right order (list them shuffled)')
    elif kind == 'match':
        choices = _values(q, 'ac-choices', report)
        pairs = q.direct('ac-pairs')
        items = [c for c in pairs[0].children if c.tag == 'li'] if pairs else []
        if not items:
            report('needs a list with class "ac-pairs" with at least one item')
        for li in items:
            want = li.attrs.get('data-answer')
            if not want:
                report(f'ac-pairs item on line {li.line} has no data-answer')
            elif choices is not None and want not in choices:
                report(f'data-answer "{want}" is not among the choices ({", ".join(choices)})')


def check(ctx, opts, outputs):
    problems = []
    if opts.get('decimal') not in ('point', 'comma'):
        problems.append(f'answer-check: option decimal must be "point" or "comma", not {opts.get("decimal")!r}')
    others, widgets = {}, []
    for rel, html in sorted(outputs.items()):
        if not rel.endswith('.html') or not re.search(r'\b(ac|oq|quiz)\b', html):
            continue
        tree = Tree()
        tree.feed(html)
        tree.close()
        for n in tree.root.walk():
            cls = n.classes
            if 'widget' in cls and 'ac' in cls:
                widgets.append((rel, n))
            elif n.attrs.get('data-id') and ('quiz' in cls or 'oq' in cls):
                others.setdefault(n.attrs['data-id'], rel)
    seen = {}
    for rel, w in widgets:
        where = f'{rel}: line {w.line}: answer-check'
        wid = w.attrs.get('data-id')
        if not wid:
            problems.append(f'{where} without data-id (answers cannot be saved)')
        elif wid in seen:
            problems.append(f'{where} id "{wid}" also used in {seen[wid]}')
        else:
            seen[wid] = rel
            if wid in others:
                problems.append(f'{where} id "{wid}" is also a quiz or output-quiz id in {others[wid]}')
        questions = [n for n in w.walk() if 'ac-q' in n.classes]
        if not questions:
            problems.append(f'{where} has no questions (.ac-q)')
        keys = set()
        for i, q in enumerate(questions):
            key = q.attrs.get('data-q') or str(i)
            prefix = f'{rel}: line {q.line}: answer-check "{wid or ""}" question "{key}": '

            def report(message, prefix=prefix):
                problems.append(prefix + message)

            if key in keys:
                report('the question key is used twice in this widget')
            keys.add(key)
            _question(q, opts, report)
    return problems
