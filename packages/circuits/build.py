"""circuits build hooks: check every schematic spec (parts, ids, loose ends, ground, simulation)."""
import json
import math
import re
from html.parser import HTMLParser

TWO = ('wire', 'resistor', 'capacitor', 'inductor', 'voltage', 'current', 'battery', 'switch',
       'diode', 'led', 'zener', 'lamp', 'meter')
GATES = ('and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer')
LOGIC = GATES + ('mux', 'dff', 'input', 'clock', 'output')
SINGLE = {'ground': 'g', 'port': 'p', 'input': 'out', 'clock': 'out', 'output': 'in'}
NONLINEAR = ('diode', 'led', 'zener', 'npn', 'pnp', 'nmos', 'pmos', 'transformer')
BLOCKS = ('npn', 'pnp', 'nmos', 'pmos', 'opamp', 'transformer', 'mux', 'dff')
TYPES = set(TWO) | set(GATES) | set(SINGLE) | set(BLOCKS)
SIMULATIONS = ('dc', 'ac', 'logic')
ROWS = {1: [0], 2: [-1, 1], 3: [-1, 0, 1], 4: [-2, -1, 1, 2]}
SIDES = ('top', 'bottom', 'left', 'right')

SPEC_KEYS = {'components', 'simulate', 'frequency', 'frequencySlider', 'acValues', 'sliders', 'nodes',
             'voltages', 'currents', 'resistorStyle', 'gateStyle', 'scale', 'alt', 'truthTable', 'precision', 'fit'}
COMMON = {'type', 'id', 'label', 'side', 'precision'}
TURN = {'rotate', 'flipX', 'flipY'}
KEYS = {
    'wire': {'from', 'to', 'via'},
    'resistor': {'value', 'style', 'min', 'max', 'hideValue'},
    'capacitor': {'value', 'polarised', 'min', 'max', 'hideValue'},
    'inductor': {'value', 'min', 'max', 'hideValue'},
    'voltage': {'value', 'kind', 'phase', 'control', 'gain', 'min', 'max', 'hideValue'},
    'current': {'value', 'kind', 'phase', 'control', 'gain', 'min', 'max', 'hideValue'},
    'battery': {'value', 'cells', 'min', 'max', 'hideValue'},
    'switch': {'closed'},
    'diode': {'value', 'hideValue'}, 'led': {'value', 'hideValue'}, 'zener': {'value', 'hideValue'},
    'lamp': {'value', 'min', 'max', 'hideValue'},
    'meter': {'kind'},
    'input': {'value'}, 'mux': {'inputs'}, 'dff': {'initial'},
}
_VALUE = re.compile(r'^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*(meg|[fpnuµμmkKMGT])?\s*(Ω|ohms?|V|A|F|H|Hz)?\s*$')
_SCALE = {'f': 1e-15, 'p': 1e-12, 'n': 1e-9, 'u': 1e-6, 'µ': 1e-6, 'μ': 1e-6, 'm': 1e-3, 'k': 1e3,
          'K': 1e3, 'M': 1e6, 'meg': 1e6, 'G': 1e9, 'T': 1e12, None: 1}


def parse_value(v):
    """A number or a string such as "4.7k" or "100 nF"; None if it is neither."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    m = _VALUE.match(v) if isinstance(v, str) else None
    if not m:
        return None
    return float(m.group(1) + (m.group(2) or '')) * _SCALE[m.group(3)] * (-1 if v.strip().startswith('-') else 1)


def _digits(v):
    return isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= 9


def _point(p):
    return (isinstance(p, list) and len(p) == 2
            and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in p))


def local_pins(c):
    """The same pin table as circuits.js localPins()."""
    ty = c['type']
    if ty in SINGLE:
        return {SINGLE[ty]: (0, 0)}
    if ty in ('npn', 'pnp'):
        return {'b': (-1, 0), 'c': (0, -1), 'e': (0, 1)}
    if ty in ('nmos', 'pmos'):
        return {'g': (-1, 0), 'd': (0, -1), 's': (0, 1)}
    if ty == 'opamp':
        return {'inn': (-2, -1), 'inp': (-2, 1), 'out': (2, 0)}
    if ty == 'transformer':
        return {'p1': (-1, -1), 'p2': (-1, 1), 's1': (1, -1), 's2': (1, 1)}
    if ty == 'dff':
        return {'d': (-2, -1), 'clk': (-2, 1), 'q': (2, -1), 'qn': (2, 1)}
    if ty == 'mux':
        if c.get('inputs') == 4:
            pins = {'d%d' % i: (-2, y) for i, y in enumerate(ROWS[4])}
            pins.update(s1=(-1, 3), s0=(1, 3), out=(2, 0))
            return pins
        return {'d0': (-2, -1), 'd1': (-2, 1), 's0': (0, 2), 'out': (2, 0)}
    n = 1 if ty in ('not', 'buffer') else c.get('inputs', 2)
    pins = {'in%d' % i: (-2, y) for i, y in enumerate(ROWS.get(n, ROWS[2]))}
    pins['out'] = (2, 0)
    return pins


def _orient(c, p):
    x = -p[0] if c.get('flipX') else p[0]
    y = -p[1] if c.get('flipY') else p[1]
    for _ in range((c.get('rotate', 0) % 360) // 90):
        x, y = -y, x
    return x, y


def _k(p):
    return (round(p[0], 3), round(p[1], 3))


def _inside(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    if not n:
        return False
    u = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n
    return 1e-6 < u < 1 - 1e-6 and abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / math.sqrt(n) < 1e-3


def _part_problems(c, simulate):
    """Problems with one component's own keys."""
    out = []
    ty = c['type']
    allowed = COMMON | KEYS.get(ty, set())
    if ty in TWO:
        allowed |= {'from', 'to'}
    else:
        allowed |= {'at'} | TURN
    if ty in GATES and ty not in ('not', 'buffer'):
        allowed.add('inputs')
    for key in sorted(set(c) - allowed):
        out.append('unknown key "%s"' % key)
    if ty in TWO:
        if not _point(c.get('from')) or not _point(c.get('to')):
            out.append('needs "from" and "to" as [x, y]')
        elif _k(c['from']) == _k(c['to']) and not c.get('via'):
            out.append('"from" and "to" are the same point')
        if 'via' in c and not (isinstance(c['via'], list) and all(_point(p) for p in c['via'])):
            out.append('"via" must be a list of [x, y] points')
    elif not _point(c.get('at')):
        out.append('needs "at" as [x, y]')
    if c.get('rotate', 0) not in (0, 90, 180, 270, -90, -180, -270):
        out.append('"rotate" must be 0, 90, 180 or 270')
    if 'precision' in c and not _digits(c['precision']):
        out.append('"precision" must be a whole number from 1 to 9')
    if 'side' in c and c['side'] not in SIDES:
        out.append('"side" must be top, bottom, left or right')
    if 'style' in c and c['style'] not in ('zigzag', 'box'):
        out.append('"style" must be "zigzag" or "box"')
    if ty in GATES and 'inputs' in c and c['inputs'] not in (2, 3, 4):
        out.append('"inputs" must be 2, 3 or 4')
    if ty == 'mux' and c.get('inputs', 2) not in (2, 4):
        out.append('a multiplexer has "inputs" 2 or 4')
    if ty == 'meter' and c.get('kind', 'voltage') not in ('voltage', 'current', 'resistance'):
        out.append('meter "kind" must be voltage, current or resistance')
    kind = c.get('kind')
    if ty in ('voltage', 'current'):
        if 'kind' in c and kind not in ('dc', 'ac', 'dependent'):
            out.append('source "kind" must be dc, ac or dependent')
        if kind == 'dependent':
            ctl = c.get('control')
            if not (isinstance(ctl, dict) and len(ctl) == 1 and set(ctl) <= {'current', 'voltage'}):
                out.append('a dependent source needs "control": {"current": id} or {"voltage": id or [node, node]}')
            if parse_value(c.get('gain')) is None:
                out.append('a dependent source needs a numeric "gain"')
    if simulate in ('dc', 'ac'):
        if ty in ('resistor', 'capacitor', 'inductor', 'voltage', 'current', 'battery', 'lamp') and kind != 'dependent':
            v = parse_value(c.get('value'))
            if v is None:
                out.append('simulation needs a numeric "value" (like 470, "4.7k" or "100n")')
            elif v < 0 and ty in ('resistor', 'capacitor', 'inductor', 'lamp'):
                out.append('"value" cannot be negative')
        if simulate == 'ac' and (ty == 'battery' or kind == 'dc'):
            out.append('a DC source cannot be part of an AC analysis')
        if simulate == 'dc' and kind == 'ac':
            out.append('an AC source cannot be part of a DC analysis')
        if ty == 'meter' and c.get('kind') == 'resistance':
            out.append('a resistance meter cannot be simulated')
    return out


def check_spec(spec):
    """Problems with one circuit spec (a dict), as strings."""
    if not isinstance(spec, dict):
        return ['the spec is not a JSON object']
    out = ['unknown key "%s"' % k for k in sorted(set(spec) - SPEC_KEYS)]
    simulate = spec.get('simulate')
    if simulate is not None and simulate not in SIMULATIONS:
        out.append('"simulate" must be "dc", "ac" or "logic"')
    for key, values in (('resistorStyle', ('zigzag', 'box')), ('gateStyle', ('distinctive', 'rectangular')),
                        ('acValues', ('peak', 'rms'))):
        if key in spec and spec[key] not in values:
            out.append('"%s" must be %s' % (key, ' or '.join('"%s"' % v for v in values)))
    if 'precision' in spec and not _digits(spec['precision']):
        out.append('"precision" must be a whole number from 1 to 9')
    if spec.get('fit', 'auto') not in ('auto', 'width', 'scroll'):
        out.append('"fit" must be "auto", "width" or "scroll"')
    if simulate == 'ac' and not (parse_value(spec.get('frequency')) or 0) > 0:
        out.append('an AC analysis needs a "frequency" above zero')
    comps = spec.get('components')
    if not isinstance(comps, list) or not comps:
        return out + ['"components" must be a non-empty list']

    ids, good = {}, []
    for i, c in enumerate(comps):
        if not isinstance(c, dict) or c.get('type') not in TYPES:
            name = c.get('type') if isinstance(c, dict) else c
            out.append('component %d: unknown type %r' % (i + 1, name))
            continue
        ty = c['type']
        cid = c.get('id')
        where = '%s %s' % (ty, cid) if cid else 'component %d (%s)' % (i + 1, ty)
        if cid is not None:
            if not isinstance(cid, str) or not cid:
                out.append('%s: "id" must be a non-empty string' % where)
            elif cid in ids:
                out.append('duplicate id "%s"' % cid)
            else:
                ids[cid] = c
        elif ty not in ('wire', 'ground'):
            out.append('%s: needs an "id"' % where)
        problems = _part_problems(c, simulate)
        out += ['%s: %s' % (where, p) for p in problems]
        if simulate and ty in NONLINEAR:
            out.append('%s: a %s is drawing only and cannot be simulated' % (where, ty))
        elif simulate == 'logic' and ty not in LOGIC + ('wire', 'port'):
            out.append('%s: a logic simulation takes only logic parts and wires' % where)
        elif simulate in ('dc', 'ac') and ty in LOGIC:
            out.append('%s: logic parts need "simulate": "logic"' % where)
        if not any(p.startswith(('needs', '"rotate"', '"via"')) for p in problems):
            good.append((where, c))

    # loose ends: every pin must meet another pin, a wire or a port
    pins, segments, count = [], [], {}

    def touch(p, n=1):
        count[_k(p)] = count.get(_k(p), 0) + n

    for where, c in good:
        ty = c['type']
        if ty == 'wire':
            path = [c['from']] + c.get('via', []) + [c['to']]
            segments += list(zip(path, path[1:]))
            for i, p in enumerate(path):
                end = i in (0, len(path) - 1)
                touch(p, 1 if end else 2)
                if end:
                    pins.append((where, 'end', p, ty))
        elif ty in TWO:
            for name, p in (('from', c['from']), ('to', c['to'])):
                touch(p)
                pins.append((where, name, p, ty))
        else:
            for name, off in local_pins(c).items():
                d = _orient(c, off)
                p = [c['at'][0] + d[0], c['at'][1] + d[1]]
                touch(p)
                pins.append((where, name, p, ty))
    for where, name, p, ty in pins:
        if ty == 'port' or (ty == 'dff' and name in ('q', 'qn')):
            continue
        if count[_k(p)] < 2 and not any(_inside(p, a, b) for a, b in segments):
            out.append('%s: unconnected %s at [%g, %g]' % (where, 'wire end' if ty == 'wire' else 'pin "%s"' % name, p[0], p[1]))

    if simulate in ('dc', 'ac') and not any(c['type'] == 'ground' for _, c in good):
        out.append('a %s simulation needs a "ground" component' % simulate.upper())

    if simulate == 'logic':
        out += _drivers(good, segments, pins)

    nodes = spec.get('nodes', [])
    if not isinstance(nodes, list) or not all(isinstance(n, dict) and _point(n.get('at')) for n in nodes):
        out.append('"nodes" must be a list of {"at": [x, y], "label": text}')
        nodes = []
    if any('precision' in n and not _digits(n['precision']) for n in nodes):
        out.append('a node\'s "precision" must be a whole number from 1 to 9')
    labels = {str(n.get('label')) for n in nodes}
    for _, c in good:
        ctl = c.get('control')
        if c.get('kind') == 'dependent' and isinstance(ctl, dict):
            ref = ctl.get('current', ctl.get('voltage'))
            if isinstance(ref, list):
                if len(ref) != 2 or any(str(r) not in labels | {'ground'} for r in ref):
                    out.append('%s: "control" names a node that has no label' % c.get('id'))
            elif ref not in ids or ids[ref].get('type') not in TWO or ids[ref].get('type') == 'wire':
                out.append('%s: "control" refers to unknown two-terminal part %r' % (c.get('id'), ref))
    for key, ref in (('voltages', 'across'), ('currents', 'on')):
        for m in spec.get(key, []):
            if not isinstance(m, dict) or m.get(ref) not in ids or ids[m.get(ref)].get('type') not in TWO:
                out.append('"%s": "%s" must be the id of a two-terminal part' % (key, ref))
    if isinstance(spec.get('sliders'), list):
        out += ['"sliders": unknown id %r' % s for s in spec['sliders'] if s not in ids]
    return out


def _drivers(good, segments, pins):
    """Logic: every input pin needs exactly one driver on its net."""
    up = {}

    def find(k):
        up.setdefault(k, k)
        while up[k] != k:
            k = up[k]
        return k

    def union(a, b):
        up[find(a)] = find(b)

    for a, b in segments:
        union(_k(a), _k(b))
    for _, _, p, _ in pins:
        for a, b in segments:
            if _inside(p, a, b):
                union(_k(p), _k(a))
    outputs = {'input': ('out',), 'clock': ('out',), 'mux': ('out',), 'dff': ('q', 'qn')}
    outputs.update({g: ('out',) for g in GATES})
    drivers = {}
    for where, name, p, ty in pins:
        if name in outputs.get(ty, ()):
            drivers.setdefault(find(_k(p)), []).append(where)
    out = ['outputs of %s are wired together' % ' and '.join(w) for w in drivers.values() if len(w) > 1]
    for where, name, p, ty in pins:
        if ty not in ('wire', 'port') and name not in outputs.get(ty, ()) and find(_k(p)) not in drivers:
            out.append('%s: input pin "%s" is not driven by any output' % (where, name))
    return out


class _Specs(HTMLParser):
    """Collects (line, text or None) for every element with class "circ"."""

    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.found, self.script = [], [], None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'script' and (a.get('type') or '') == 'application/json' and self.stack:
            host = self.stack[-1][1]
            if host is not None and host[1] is None:
                host[1] = ''
                self.script = host
        if tag in self.VOID:
            return
        host = None
        if 'circ' in (a.get('class') or '').split():
            host = [self.getpos()[0], None]
            self.found.append(host)
        self.stack.append((tag, host))

    def handle_data(self, data):
        if self.script is not None:
            self.script[1] += data

    def handle_endtag(self, tag):
        if tag == 'script':
            self.script = None
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break


def check(ctx, opts, outputs):
    problems = []
    for key, values in (('resistorStyle', ('zigzag', 'box')), ('gateStyle', ('distinctive', 'rectangular'))):
        if opts.get(key) not in values:
            problems.append('site.json: circuits %s must be one of %s' % (key, ', '.join(values)))
    for rel, html in sorted(outputs.items()):
        if not rel.endswith('.html') or 'circ' not in html:
            continue
        parser = _Specs()
        parser.feed(html)
        parser.close()
        for line, text in parser.found:
            where = '%s: line %d: circuits' % (rel, line)
            if text is None:
                problems.append(where + ': no <script type="application/json"> spec')
                continue
            try:
                spec = json.loads(text)
            except ValueError as e:
                problems.append('%s: spec is not valid JSON (%s)' % (where, e))
                continue
            problems += ['%s: %s' % (where, p) for p in check_spec(spec)]
    return problems
