"""signals build hooks: check every spec, including the syntax of its expressions."""
import json
import math
import re
from html.parser import HTMLParser

# ---------- expressions: the same grammar as compile() in signals-math.js ----------
FUNCS = {'sin': 1, 'cos': 1, 'tan': 1, 'atan': 1, 'exp': 1, 'ln': 1, 'log10': 1, 'sqrt': 1, 'abs': 1,
         'sign': 1, 'floor': 1, 'min': 2, 'max': 2, 'mod': 2, 'step': 1, 'rect': 1, 'tri': 1, 'sinc': 1}
CONSTS = ('pi', 'tau', 'e')
MAX_LEN, MAX_DEPTH = 400, 40
_TOKEN = re.compile(r'\s*(?:((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|[-+*/^(),]))', re.A)


def check_expr(src, names=()):
    """Raise ValueError if `src` is not an expression over `names`."""
    src = str(src)
    if len(src) > MAX_LEN:
        raise ValueError(f'expression is longer than {MAX_LEN} characters')
    tokens, at, end = [], 0, len(src.rstrip())
    while at < end:
        m = _TOKEN.match(src, at)
        if not m:
            raise ValueError(f'unexpected character at position {at + 1} in "{src}"')
        if m.group(1) is not None:
            tokens.append(('num', m.group(1)))
        elif m.group(2) is not None:
            tokens.append(('name', m.group(2)))
        else:
            tokens.append(('op', '^' if m.group(3) == '**' else m.group(3)))
        at = m.end()
    pos = [0]
    depth = [0]

    def fail(msg):
        raise ValueError(f'{msg} in "{src}"')

    def peek():
        return tokens[pos[0]] if pos[0] < len(tokens) else (None, None)

    def eat(o):
        if peek() == ('op', o):
            pos[0] += 1
            return True
        return False

    def need(o):
        if not eat(o):
            fail(f'expected "{o}"')

    def total():
        term()
        while eat('+') or eat('-'):
            term()

    def term():
        unary()
        while eat('*') or eat('/'):
            unary()

    def unary():
        depth[0] += 1
        if depth[0] > MAX_DEPTH:
            fail('expression is nested too deeply')
        if eat('-') or eat('+'):
            unary()
        else:
            atom()
            if eat('^'):
                unary()
        depth[0] -= 1

    def atom():
        kind, value = peek()
        pos[0] += 1
        if kind is None:
            fail('unexpected end')
        if kind == 'num':
            return
        if kind == 'op':
            if value != '(':
                fail(f'unexpected "{value}"')
            total()
            need(')')
            return
        if eat('('):
            if value not in FUNCS:
                fail(f'unknown function "{value}"')
            count = 1
            total()
            while eat(','):
                total()
                count += 1
            need(')')
            if count != FUNCS[value]:
                fail(f'"{value}" takes {FUNCS[value]} argument(s)')
        elif value not in names and value not in CONSTS:
            fail(f'unknown name "{value}"')

    total()
    if pos[0] != len(tokens):
        fail('unexpected text after the expression')


# ---------- specs ----------
def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


COMMON = {'kind', 'params', 'height', 'at'}
KEYS = {
    'wave': {'signal', 'signals', 'mode', 'fs', 't', 'y', 'sum', 'tUnit', 'yUnit', 'xLabel', 'yLabel'},
    'spectrum': {'signal', 'signals', 'lines', 'fs', 'n', 'window', 'windows', 'magnitude', 'dbFloor', 'phase', 'f', 't', 'y',
                 'yUnit', 'sampling', 'fsRange', 'fsStep'},
    'response': {'num', 'den', 'b', 'a', 'poles', 'zeros', 'gain', 'domain', 'fs', 'f', 'freqUnit', 'xScale', 'plots', 'db',
                 'marks', 't', 'yUnit'},
    'timing': {'lanes', 'cycles', 'period', 'tUnit', 'markers', 'arrows', 'minColumn'},
    'convolve': {'x', 'h', 'mode', 't', 'names', 'tUnit', 'yUnit'},
    'function': {'x', 'y', 'fn', 'curves', 'marks'},
}
SIGNAL_KEYS = {'type', 'label', 'amp', 'offset', 'delay', 'freq', 'period', 'phase', 'duty', 'width', 'tau', 'causal',
               'terms', 'points', 'values', 'start', 'step', 'interp', 'fn', 'support'}
SIGNAL_TYPES = {'sine', 'cosine', 'square', 'triangle', 'saw', 'pulse', 'step', 'impulse', 'exp', 'sum', 'samples', 'expr'}
NUMERIC = ('amp', 'offset', 'delay', 'freq', 'period', 'phase', 'duty', 'width', 'tau', 'start', 'step')
WINDOWS = ('rect', 'hann', 'hamming', 'blackman')
PLOTS = ('magnitude', 'phase', 'pz', 'step', 'impulse')


class Spec:
    """Collects the problems of one spec."""

    def __init__(self):
        self.problems = []
        self.params = []

    def bad(self, msg):
        self.problems.append(msg)

    def expr(self, value, where, extra=()):
        try:
            check_expr(value, tuple(self.params) + tuple(extra))
        except ValueError as e:
            self.bad(f'{where}: {e}')

    def value(self, v, where):
        """A number, or an expression over the parameters."""
        if isinstance(v, str):
            self.expr(v, where)
        elif not _num(v):
            self.bad(f'{where} must be a number or an expression, not {v!r}')

    def values(self, v, where, length=None):
        if not isinstance(v, list) or not v or (length and len(v) != length):
            self.bad(f'{where} must be a list of {length or "one or more"} numbers')
            return
        for x in v:
            self.value(x, where)

    def span(self, v, where):
        self.values(v, where, 2)
        if isinstance(v, list) and len(v) == 2 and all(_num(x) for x in v) and v[0] >= v[1]:
            self.bad(f'{where} must be [low, high] with low < high')

    def unknown(self, obj, allowed, where):
        for k in obj:
            if k not in allowed:
                self.bad(f'{where}: unknown key "{k}"')

    def signal(self, d, where, depth=0):
        if isinstance(d, list):
            d = {'type': 'sum', 'terms': d}
        if not isinstance(d, dict):
            self.bad(f'{where} must be a signal object')
            return None
        self.unknown(d, SIGNAL_KEYS, where)
        kind = d.get('type') or ('expr' if 'fn' in d else 'samples' if 'values' in d or 'points' in d else 'sine')
        if kind not in SIGNAL_TYPES:
            self.bad(f'{where}: unknown signal type {kind!r}')
            return None
        for k in NUMERIC:
            if k in d:
                self.value(d[k], f'{where}.{k}')
        for k in ('freq', 'period', 'tau', 'width'):
            if _num(d.get(k)) and d[k] <= 0:
                self.bad(f'{where}.{k} must be positive')
        if kind == 'expr':
            if not isinstance(d.get('fn'), str):
                self.bad(f'{where}: an "expr" signal needs "fn"')
            else:
                self.expr(d['fn'], f'{where}.fn', ('t', 'n'))
        elif kind == 'sum':
            terms = d.get('terms')
            if not isinstance(terms, list) or not terms or depth > 4:
                self.bad(f'{where}: a "sum" needs a list of "terms"')
            else:
                for i, term in enumerate(terms):
                    self.signal(term, f'{where}.terms[{i + 1}]', depth + 1)
        elif kind == 'samples':
            if 'points' in d:
                if not isinstance(d['points'], list) or not d['points']:
                    self.bad(f'{where}.points must be a list of [t, y] pairs')
                else:
                    for p in d['points']:
                        self.values(p, f'{where}.points', 2)
            else:
                self.values(d.get('values'), f'{where}.values')
            if d.get('interp', 'linear') not in ('linear', 'step', 'none'):
                self.bad(f'{where}.interp must be "linear", "step" or "none"')
        if 'support' in d:
            self.span(d['support'], f'{where}.support')
        return kind

    def signals(self, spec):
        if ('signal' in spec) == ('signals' in spec):
            self.bad('give "signal" or "signals" (one of them)')
            return []
        defs = spec.get('signals', [spec.get('signal')])
        if not isinstance(defs, list) or not defs:
            self.bad('"signals" must be a list of signals')
            return []
        for i, d in enumerate(defs):
            self.signal(d, f'signals[{i + 1}]')
        return defs


def _sinusoids(d):
    if not isinstance(d, dict):
        return False
    kind = d.get('type') or ('expr' if 'fn' in d else 'samples' if 'values' in d or 'points' in d else 'sine')
    if kind == 'sum':
        return all(_sinusoids(t) for t in d.get('terms') or [])
    return kind in ('sine', 'cosine')


def _wave(s, spec):
    s.signals(spec)
    if spec.get('mode', 'continuous') not in ('continuous', 'discrete'):
        s.bad('"mode" must be "continuous" or "discrete"')
    if 'fs' in spec:
        s.value(spec['fs'], 'fs')
    for k in ('t', 'y'):
        if k in spec:
            s.span(spec[k], k)


def _spectrum(s, spec):
    if 'lines' in spec:
        lines = spec['lines']
        if 'signal' in spec or 'signals' in spec or spec.get('sampling'):
            s.bad('"lines" cannot be combined with "signal", "signals" or "sampling"')
        if not isinstance(lines, list) or not lines:
            s.bad('"lines" must be a list of {"f", "amp", "phase"}')
        else:
            for i, line in enumerate(lines):
                if not isinstance(line, dict) or 'f' not in line:
                    s.bad(f'lines[{i + 1}] needs "f"')
                    continue
                s.unknown(line, {'f', 'amp', 'phase'}, f'lines[{i + 1}]')
                for k in line:
                    s.value(line[k], f'lines[{i + 1}].{k}')
    else:
        defs = s.signals(spec)
        if 'fs' not in spec:
            s.bad('a sampled spectrum needs "fs" (samples per second)')
        else:
            s.value(spec['fs'], 'fs')
        if spec.get('sampling') and not all(_sinusoids(d) for d in defs):
            s.bad('"sampling" works with "sine" and "cosine" signals (and sums of them) only')
    n = spec.get('n', 256)
    if not (isinstance(n, int) and 2 <= n <= 4096):
        s.bad('"n" must be a whole number from 2 to 4096')
    if spec.get('window', 'rect') not in WINDOWS:
        s.bad(f'"window" must be one of {", ".join(WINDOWS)}')
    ws = spec.get('windows', False)
    if not isinstance(ws, bool) and not (isinstance(ws, list) and all(w in WINDOWS for w in ws)):
        s.bad('"windows" must be true or a list of window names')
    if spec.get('magnitude', 'linear') not in ('linear', 'db'):
        s.bad('"magnitude" must be "linear" or "db"')
    for k in ('f', 't', 'y', 'fsRange'):
        if k in spec:
            s.span(spec[k], k)


def _response(s, spec):
    zpk = 'poles' in spec or 'zeros' in spec
    ba = 'b' in spec or 'a' in spec
    nd = 'num' in spec or 'den' in spec
    if zpk + ba + nd != 1:
        s.bad('give the system as "num"/"den", or "b"/"a", or "poles"/"zeros" (one of them)')
    for k in ('num', 'den', 'b', 'a'):
        if k in spec:
            s.values(spec[k], k)
    for k in ('den', 'a'):
        v = spec.get(k)
        if isinstance(v, list) and v and all(_num(x) and x == 0 for x in v):
            s.bad(f'"{k}" must not be all zeros')
    for k in ('poles', 'zeros'):
        roots = spec.get(k, [])
        if not isinstance(roots, list) or len(roots) > 12:
            s.bad(f'"{k}" must be a list of at most 12 numbers or [re, im] pairs')
            continue
        for r in roots:
            if isinstance(r, list):
                s.values(r, k, 2)
            else:
                s.value(r, k)
        pairs = [(float(r[0]), float(r[1])) for r in roots
                 if isinstance(r, list) and len(r) == 2 and all(_num(x) for x in r) and r[1]]
        for re_, im in pairs:
            if pairs.count((re_, im)) != pairs.count((re_, -im)):
                s.bad(f'"{k}": complex values must come in conjugate pairs ([{re_:g}, {im:g}] has no partner)')
                break
    for k in ('num', 'den', 'b', 'a'):
        if isinstance(spec.get(k), list) and len(spec[k]) > 13:
            s.bad(f'"{k}": orders above 12 are not supported')
    if 'gain' in spec:
        s.value(spec['gain'], 'gain')
    domain = spec.get('domain', 's')
    if domain not in ('s', 'z'):
        s.bad('"domain" must be "s" or "z"')
    if domain == 'z':
        if 'fs' not in spec:
            s.bad('a "z" system needs "fs" (samples per second)')
        else:
            s.value(spec['fs'], 'fs')
    elif ba:
        s.bad('"b"/"a" are for "domain": "z"')
    if spec.get('freqUnit', 'Hz') not in ('Hz', 'rad/s'):
        s.bad('"freqUnit" must be "Hz" or "rad/s"')
    if spec.get('xScale', 'log') not in ('log', 'linear'):
        s.bad('"xScale" must be "log" or "linear"')
    plots = spec.get('plots', ['magnitude'])
    if not isinstance(plots, list) or not plots or any(p not in PLOTS for p in plots):
        s.bad(f'"plots" must list some of {", ".join(PLOTS)}')
    for k in ('f', 't', 'db'):
        if k in spec:
            s.span(spec[k], k)
    f = spec.get('f')
    if spec.get('xScale', 'log') == 'log' and isinstance(f, list) and f and _num(f[0]) and f[0] <= 0:
        s.bad('a log frequency axis needs "f" to start above 0')
    if 'marks' in spec:
        s.values(spec['marks'], 'marks')


def _timing(s, spec):
    lanes = spec.get('lanes')
    if not isinstance(lanes, list) or not lanes:
        s.bad('"lanes" must be a list of lanes')
        return
    names = []
    for i, lane in enumerate(lanes):
        where = f'lanes[{i + 1}]'
        if not isinstance(lane, dict) or not isinstance(lane.get('name'), str) or not lane['name']:
            s.bad(f'{where} needs a "name"')
            continue
        names.append(lane['name'])
        s.unknown(lane, {'name', 'clock', 'period', 'duty', 'low', 'bits', 'width', 'at', 'bus', 'gap'}, where)
        if sum(k in lane for k in ('clock', 'bits', 'bus')) != 1:
            s.bad(f'{where} needs one of "clock", "bits" or "bus"')
        if 'bits' in lane and not (isinstance(lane['bits'], str) and re.fullmatch(r'[01xXzZ.\s_|]+', lane['bits'])):
            s.bad(f'{where}.bits may hold 0, 1, x, z, "." (repeat) and spaces only')
        for k in ('period', 'width'):
            if k in lane and not (_num(lane[k]) and lane[k] > 0):
                s.bad(f'{where}.{k} must be a positive number')
        if 'duty' in lane and not (_num(lane['duty']) and 0 < lane['duty'] < 1):
            s.bad(f'{where}.duty must be between 0 and 1')
        if 'at' in lane and not (_num(lane['at']) and lane['at'] >= 0):
            s.bad(f'{where}.at must be 0 or more')
        if lane.get('gap', 'z') not in ('z', 'x'):
            s.bad(f'{where}.gap must be "z" or "x"')
        if 'bus' in lane:
            segs = lane['bus']
            ok = isinstance(segs, list) and all(
                isinstance(g, dict) and _num(g.get('from')) and _num(g.get('to')) and 0 <= g['from'] < g['to'] for g in segs)
            if not ok:
                s.bad(f'{where}.bus must be a list of {{"from", "to", "label"}} with from < to')
            else:
                ordered = sorted(segs, key=lambda g: g['from'])
                if any(a['to'] > b['from'] for a, b in zip(ordered, ordered[1:])):
                    s.bad(f'{where}.bus values overlap')
    for n in sorted(set(n for n in names if names.count(n) > 1)):
        s.bad(f'two lanes are called "{n}"')
    for k in ('cycles', 'period', 'minColumn'):
        if k in spec and not (_num(spec[k]) and spec[k] > 0):
            s.bad(f'"{k}" must be a positive number')
    if _num(spec.get('cycles')) and (spec['cycles'] > 500 or spec['cycles'] != int(spec['cycles'])):
        s.bad('"cycles" must be a whole number up to 500')
    for m in spec.get('markers', []):
        if not isinstance(m, dict) or not _num(m.get('at')):
            s.bad('every marker needs a number "at"')
    for i, a in enumerate(spec.get('arrows', [])):
        ends = [a.get('from'), a.get('to')] if isinstance(a, dict) else [None]
        for end in ends:
            if not (isinstance(end, list) and len(end) == 2 and _num(end[1])):
                s.bad(f'arrows[{i + 1}]: "from" and "to" must be ["lane name", column]')
                break
            if end[0] not in names:
                s.bad(f'arrows[{i + 1}]: no lane called {end[0]!r}')


def _convolve(s, spec):
    mode = spec.get('mode', 'discrete')
    if mode not in ('discrete', 'continuous'):
        s.bad('"mode" must be "discrete" or "continuous"')
        return
    for k in ('x', 'h'):
        d = spec.get(k)
        if d is None:
            s.bad(f'"{k}" is missing')
        elif mode == 'discrete':
            if isinstance(d, dict):
                s.unknown(d, {'values', 'start'}, k)
                if 'start' in d and not isinstance(d['start'], int):
                    s.bad(f'{k}.start must be a whole number')
                d = d.get('values')
            s.values(d, k)
            if isinstance(d, list) and len(d) > 40:
                s.bad(f'"{k}" may have at most 40 values')
        elif s.signal(d, k) == 'impulse':
            s.bad(f'{k}: impulses are not supported in continuous convolution')
    if mode == 'continuous':
        if 't' not in spec:
            s.bad('a continuous convolution needs "t": [low, high]')
        else:
            s.span(spec['t'], 't')
    if 'names' in spec and not isinstance(spec['names'], dict):
        s.bad('"names" must be an object with "x", "h" and "y"')


def _function(s, spec):
    x = spec.get('x')
    if not isinstance(x, dict):
        s.bad('a function plot needs "x": {"range": [low, high]}')
        return
    s.unknown(x, {'var', 'label', 'unit', 'range', 'log'}, 'x')
    var = x.get('var', 'x')
    if not isinstance(var, str) or not re.fullmatch(r'[A-Za-z_]\w*', var) or var in CONSTS or var in FUNCS:
        s.bad('x.var must be a name (letters and digits; not a constant or a function)')
        var = 'x'
    elif var in s.params:
        s.bad(f'x.var "{var}" is also a parameter')
    if 'range' not in x:
        s.bad('x.range is missing')
    else:
        s.span(x['range'], 'x.range')
    r = x.get('range')
    if x.get('log') and isinstance(r, list) and r and _num(r[0]) and r[0] <= 0:
        s.bad('a log x axis needs a range that starts above 0')
    y = spec.get('y', {})
    if not isinstance(y, dict):
        s.bad('"y" must be an object')
    else:
        s.unknown(y, {'label', 'unit', 'range'}, 'y')
        if 'range' in y:
            s.span(y['range'], 'y.range')
    if ('fn' in spec) == ('curves' in spec):
        s.bad('give "fn" or "curves" (one of them)')
    else:
        curves = spec.get('curves', [{'fn': spec.get('fn')}])
        if not isinstance(curves, list) or not curves or not all(isinstance(c, dict) for c in curves):
            s.bad('"curves" must be a list of {"fn", "label"}')
        else:
            for i, c in enumerate(curves):
                s.unknown(c, {'fn', 'label'}, f'curves[{i + 1}]')
                if not isinstance(c.get('fn'), str):
                    s.bad(f'curves[{i + 1}] needs "fn"')
                else:
                    s.expr(c['fn'], f'curves[{i + 1}].fn', (var,))
    marks = spec.get('marks', [])
    if not isinstance(marks, list) or not all(isinstance(m, dict) and 'at' in m for m in marks):
        s.bad('"marks" must be a list of {"at", "label"}')
    else:
        for i, m in enumerate(marks):
            s.unknown(m, {'at', 'label'}, f'marks[{i + 1}]')
            s.value(m['at'], f'marks[{i + 1}].at')


def check_spec(spec):
    """Problems with one spec, as strings."""
    if not isinstance(spec, dict):
        return ['the spec is not a JSON object']
    kind = spec.get('kind')
    if not isinstance(kind, str) or kind not in KEYS:
        return [f'"kind" must be one of {", ".join(KEYS)}, not {kind!r}']
    s = Spec()
    s.unknown(spec, KEYS[kind] | COMMON, kind)
    params = spec.get('params', [])
    if not isinstance(params, list):
        s.bad('"params" must be a list')
        params = []
    for i, p in enumerate(params):
        where = f'params[{i + 1}]'
        name = p.get('name') if isinstance(p, dict) else None
        if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z_]\w*', name) or name in ('t', 'n') + CONSTS or name in FUNCS:
            s.bad(f'{where} needs a "name" (letters and digits; not t, n, a constant or a function)')
            continue
        if name in s.params:
            s.bad(f'{where}: "{name}" is defined twice')
        s.params.append(name)
        s.unknown(p, {'name', 'label', 'value', 'min', 'max', 'step', 'unit', 'log'}, where)
        if not all(_num(p.get(k)) for k in ('value', 'min', 'max')) or not p['min'] <= p['value'] <= p['max'] or p['min'] == p['max']:
            s.bad(f'{where} needs numbers "min" < "max" with "value" between them')
        elif p.get('log') and p['min'] <= 0:
            s.bad(f'{where}: a "log" parameter needs "min" above 0')
    {'wave': _wave, 'spectrum': _spectrum, 'response': _response, 'timing': _timing, 'convolve': _convolve, 'function': _function}[kind](s, spec)
    return s.problems


# ---------- pages ----------
class _Finder(HTMLParser):
    """The JSON script of every div.widget.sig: [(line, text or None)]."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.found = []
        self.stack = []  # one entry per open div: index into found, or None
        self.collect = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'div':
            classes = (attrs.get('class') or '').split()
            if 'sig' in classes and 'widget' in classes:
                self.found.append([self.getpos()[0], None])
                self.stack.append(len(self.found) - 1)
            else:
                self.stack.append(None)
        elif tag == 'script' and attrs.get('type') == 'application/json' and self.stack and self.stack[-1] is not None:
            self.collect = self.stack[-1]
            self.found[self.collect][1] = ''

    def handle_data(self, data):
        if self.collect is not None:
            self.found[self.collect][1] += data

    def handle_endtag(self, tag):
        if tag == 'script':
            self.collect = None
        elif tag == 'div' and self.stack:
            self.stack.pop()


def check_html(rel, html):
    finder = _Finder()
    finder.feed(html)
    out = []
    for line, text in finder.found:
        where = f'{rel}: line {line}: signals'
        if text is None:
            out.append(f'{where}: .widget.sig without a <script type="application/json"> spec')
            continue
        try:
            spec = json.loads(text)
        except ValueError as e:
            out.append(f'{where}: spec is not valid JSON ({e})')
            continue
        out += [f'{where}: {p}' for p in check_spec(spec)]
    return out


def check(ctx, opts, outputs):
    problems = []
    if opts.get('freqUnit') not in ('Hz', 'rad/s'):
        problems.append('site.json: signals freqUnit must be "Hz" or "rad/s"')
    n = opts.get('fftLength')
    if not (isinstance(n, int) and 2 <= n <= 4096):
        problems.append('site.json: signals fftLength must be a whole number from 2 to 4096')
    for rel, html in sorted(outputs.items()):
        if rel.endswith('.html') and 'sig' in html:
            problems += check_html(rel, html)
    return problems
