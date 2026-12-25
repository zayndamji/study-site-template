"""bits-registers build hooks: check that every widget spec is valid JSON and self-consistent."""
import json
import re
from html.parser import HTMLParser

KINDS = ('br-bits', 'br-float', 'br-arith', 'br-bytes', 'br-regs')
OPS = ('and', 'or', 'xor', 'not', 'shl', 'shr', 'sar', 'add', 'sub')
FORMATS = {'binary16': (5, 10), 'binary32': (8, 23), 'binary64': (11, 52), 'bfloat16': (8, 7)}
TYPES = {'uint8': 1, 'int8': 1, 'uint16': 2, 'int16': 2, 'uint32': 4, 'int32': 4, 'uint64': 8,
         'int64': 8, 'float16': 2, 'bfloat16': 2, 'float32': 4, 'float64': 8}
SAFE = 2 ** 53 - 1
_INT = re.compile(r'([+-]?)(0x[0-9a-f]+|0b[01]+|0o[0-7]+|[0-9]+)\Z', re.I)
_DEC = re.compile(r'[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)(e[+-]?[0-9]+)?\Z|[+-]?(inf|infinity|∞|nan)\Z', re.I)


def _int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def number(v):
    """The integer a spec value stands for, or None (JSON numbers must be exact in a browser)."""
    if _int(v):
        return v if -SAFE <= v <= SAFE else None
    if not isinstance(v, str):
        return None
    m = _INT.match(re.sub(r'[\s_]', '', v))
    if not m:
        return None
    digits = m.group(2).lower()
    base = {'0x': 16, '0b': 2, '0o': 8}.get(digits[:2], 10)
    n = int(digits[2:] if base != 10 else digits, base)
    return -n if m.group(1) == '-' else n


def _value(out, v, width, what):
    n = number(v)
    if n is None:
        out.append(f'{what}: {v!r} is not an integer (write large values as strings, e.g. "0xFFFFFFFFFFFFFFFF")')
    elif not -(1 << (width - 1)) <= n < (1 << width):
        out.append(f'{what}: {v!r} does not fit in {width} bits')


def _width(out, v, what):
    if _int(v) and 1 <= v <= 64:
        return True
    out.append(f'{what}: width must be a whole number from 1 to 64, not {v!r}')
    return False


def _keys(out, obj, allowed, what):
    if not isinstance(obj, dict):
        out.append(f'{what} must be a JSON object')
        return False
    for k in obj:
        if k not in allowed:
            out.append(f'{what}: unknown key "{k}" (known: {", ".join(sorted(allowed))})')
    return True


def _list(out, obj, key):
    v = obj.get(key, [])
    if isinstance(v, list):
        return v
    out.append(f'"{key}" must be a list')
    return []


def _presets(out, spec, keys):
    """Yield the well-formed presets of a spec."""
    for i, p in enumerate(_list(out, spec, 'presets')):
        if not _keys(out, p, keys | {'label'}, f'preset {i + 1}'):
            continue
        if not isinstance(p.get('label'), str) or not p['label']:
            out.append(f'preset {i + 1}: needs a "label"')
        yield i + 1, p


def _bits(spec, out):
    _keys(out, spec, {'width', 'value', 'fields', 'chars', 'presets'}, 'bits spec')
    w = spec.get('width', 8)
    if not _width(out, w, 'bits spec'):
        return
    _value(out, spec.get('value', 0), w, '"value"')
    used = {}
    for i, f in enumerate(_list(out, spec, 'fields')):
        what = f'field {i + 1}'
        if not _keys(out, f, {'name', 'from', 'to', 'enum', 'meaning'}, what):
            continue
        name = f.get('name')
        if not isinstance(name, str) or not name:
            out.append(f'{what}: needs a "name"')
        a, b = f.get('from'), f.get('to')
        if not (_int(a) and _int(b) and 0 <= min(a, b) and max(a, b) < w):
            out.append(f'{what} ({name}): "from" and "to" must be bit numbers from 0 to {w - 1}')
            continue
        for bit in range(min(a, b), max(a, b) + 1):
            if bit in used:
                out.append(f'{what} ({name}): overlaps field {used[bit]} at bit {bit}')
                break
            used[bit] = name
        enum = f.get('enum', {})
        if not isinstance(enum, dict):
            out.append(f'{what} ({name}): "enum" must be an object of value to meaning')
            continue
        for k in enum:
            n = number(k)
            if n is None or not 0 <= n < (1 << (abs(a - b) + 1)):
                out.append(f'{what} ({name}): enum value {k!r} does not fit the field')
    for i, p in _presets(out, spec, {'value'}):
        _value(out, p.get('value'), w, f'preset {i} "value"')


def _format(out, v, what):
    """(exponent bits, fraction bits) or None."""
    if isinstance(v, str) and v in FORMATS:
        return FORMATS[v]
    if isinstance(v, dict) and _int(v.get('e')) and _int(v.get('f')) and 2 <= v['e'] <= 15 and 1 <= v['f'] <= 112:
        _keys(out, v, {'e', 'f', 'name'}, what)
        return v['e'], v['f']
    out.append(f'{what}: must be one of {", ".join(FORMATS)} or {{"e": 2–15, "f": 1–112}}, not {v!r}')
    return None


def _float_value(out, obj, width, what):
    if 'value' in obj:
        v = obj['value']
        ok = (isinstance(v, (int, float)) and not isinstance(v, bool)) or (isinstance(v, str) and _DEC.match(v.strip()))
        if not ok:
            out.append(f'{what}: "value" must be a decimal such as "0.1", "-2e-3", "inf" or "nan", not {v!r}')
    if 'bits' in obj:
        _value(out, obj['bits'], width, f'{what} "bits"')


def _float(spec, out):
    _keys(out, spec, {'format', 'formats', 'value', 'bits', 'presets'}, 'float spec')
    fmt = _format(out, spec.get('format', 'binary32'), '"format"')
    for i, f in enumerate(_list(out, spec, 'formats')):
        _format(out, f, f'"formats" entry {i + 1}')
    if fmt is None:
        return
    _float_value(out, spec, 1 + sum(fmt), 'float spec')
    for i, p in _presets(out, spec, {'value', 'bits', 'format'}):
        own = _format(out, p['format'], f'preset {i} "format"') if 'format' in p else fmt
        if own:
            _float_value(out, p, 1 + sum(own), f'preset {i}')


def _operands(out, obj, w, op, what):
    for k in ('a', 'b'):
        if k in obj:
            _value(out, obj[k], w, f'{what}"{k}"')
    if 'count' in obj:
        n = number(obj['count'])
        if n is None or not 0 <= n <= w:
            out.append(f'{what}"count" must be a shift count from 0 to {w}')
    if op is not None and op not in OPS:
        out.append(f'{what}unknown operation {op!r} (known: {", ".join(OPS)})')


def _arith(spec, out):
    _keys(out, spec, {'width', 'widths', 'op', 'ops', 'a', 'b', 'count', 'carryOnSubtract', 'presets'}, 'arith spec')
    w = spec.get('width', 8)
    if not _width(out, w, 'arith spec'):
        return
    for x in _list(out, spec, 'widths'):
        _width(out, x, '"widths"')
    ops = _list(out, spec, 'ops')
    for op in ops:
        if op not in OPS:
            out.append(f'"ops": unknown operation {op!r}')
    if spec.get('carryOnSubtract', 'borrow') not in ('borrow', 'carry'):
        out.append('"carryOnSubtract" must be "borrow" or "carry"')
    _operands(out, spec, w, spec.get('op'), '')
    if ops and 'op' in spec and spec['op'] not in ops:
        out.append(f'"op" {spec["op"]!r} is not in "ops"')
    for i, p in _presets(out, spec, {'a', 'b', 'count', 'op', 'width'}):
        pw = p.get('width', w)
        if not _width(out, pw, f'preset {i}'):
            continue
        _operands(out, p, pw, p.get('op'), f'preset {i} ')
        if ops and 'op' in p and p['op'] not in ops:
            out.append(f'preset {i}: "op" {p["op"]!r} is not in "ops"')


def byte_list(data):
    """The bytes of a "data" value, or None."""
    if isinstance(data, list):
        values = [number(v) for v in data]
        if any(v is None or not -128 <= v <= 255 for v in values):
            return None
        return [v & 255 for v in values]
    if not isinstance(data, str):
        return None
    out = []
    for part in re.split(r'[\s,]+', data.strip()):
        if not part:
            continue
        p = re.sub(r'^0x', '', part, flags=re.I)
        if not re.match(r'(?:[0-9a-f]{2})+\Z|[0-9a-f]\Z', p, re.I):
            return None
        out += [int(p[i:i + 2], 16) for i in range(0, len(p), 2)]
    return out


def _selection(out, obj, length, types, what):
    sel = obj.get('select', {})
    if _keys(out, sel, {'start', 'type'}, f'{what}"select"'):
        if 'start' in sel and not (_int(sel['start']) and 0 <= sel['start'] < length):
            out.append(f'{what}"select.start" must be a byte offset from 0 to {length - 1}')
        if 'type' in sel and sel['type'] not in types:
            out.append(f'{what}unknown type {sel["type"]!r} (offered: {", ".join(types)})')
    if obj.get('order', 'little') not in ('little', 'big'):
        out.append(f'{what}"order" must be "little" or "big"')


def _bytes(spec, out):
    _keys(out, spec, {'base', 'data', 'perRow', 'text', 'highlights', 'select', 'order', 'types', 'presets'}, 'bytes spec')
    data = byte_list(spec.get('data'))
    if not data:
        out.append('"data" must be bytes: a hex string such as "de ad be ef" or a list of values 0–255')
        return
    _value(out, spec.get('base', 0), 64, '"base"')
    if 'perRow' in spec and not (_int(spec['perRow']) and 1 <= spec['perRow'] <= 32):
        out.append('"perRow" must be a whole number from 1 to 32')
    types = _list(out, spec, 'types') or list(TYPES)
    for x in types:
        if x not in TYPES:
            out.append(f'"types": unknown type {x!r} (known: {", ".join(TYPES)})')
    for i, m in enumerate(_list(out, spec, 'highlights')):
        what = f'highlight {i + 1}'
        if not _keys(out, m, {'from', 'to', 'label'}, what):
            continue
        a, b = m.get('from'), m.get('to', m.get('from'))
        if not (_int(a) and _int(b) and 0 <= a <= b < len(data)):
            out.append(f'{what}: "from"–"to" must be byte offsets inside the {len(data)} bytes, in order')
        if not m.get('label'):
            out.append(f'{what}: needs a "label"')
    _selection(out, spec, len(data), types, '')
    for i, p in _presets(out, spec, {'data', 'select', 'order'}):
        own = byte_list(p['data']) if 'data' in p else data
        if not own:
            out.append(f'preset {i}: "data" is not a list of bytes')
            continue
        _selection(out, p, len(own), types, f'preset {i} ')


def _regs(spec, out):
    _keys(out, spec, {'registers', 'memory', 'flags', 'code', 'lang', 'steps', 'display', 'cellWidth'}, 'registers spec')
    names, flags = {}, set()
    registers = _list(out, spec, 'registers')
    if not registers:
        out.append('"registers" must list at least one register')

    def claim(name, width):
        if not isinstance(name, str) or not name:
            out.append('every register and view needs a "name"')
        elif name in names:
            out.append(f'register name {name!r} is used twice')
        else:
            names[name] = width

    for r in registers:
        if not _keys(out, r, {'name', 'width', 'value', 'views'}, 'register'):
            continue
        w = r.get('width', 32)
        if not _width(out, w, f'register {r.get("name")}'):
            continue
        claim(r.get('name'), w)
        _value(out, r.get('value', 0), w, f'register {r.get("name")}')
        for v in _list(out, r, 'views'):
            if not _keys(out, v, {'name', 'bits', 'from', 'to', 'clears'}, f'view of {r.get("name")}'):
                continue
            a, b = v.get('from'), v.get('to')
            if _int(v.get('bits')) and 1 <= v['bits'] <= w and a is None and b is None:
                claim(v.get('name'), v['bits'])
            elif 'bits' not in v and _int(a) and _int(b) and 0 <= min(a, b) and max(a, b) < w:
                claim(v.get('name'), abs(a - b) + 1)
            else:
                out.append(f'view {v.get("name")!r} of {r.get("name")}: give either "bits" (1–{w}) or "from" and "to" inside the register')
    cell = spec.get('cellWidth', 8)
    if not _width(out, cell, '"cellWidth"'):
        cell = 8
    memory = {}
    for c in _list(out, spec, 'memory'):
        if not _keys(out, c, {'addr', 'value', 'width'}, 'memory cell'):
            continue
        a, w = number(c.get('addr')), c.get('width', 8)
        if a is None or not 0 <= a < (1 << 64):
            out.append(f'memory cell: "addr" {c.get("addr")!r} is not an address')
        elif a in memory:
            out.append(f'memory address {c.get("addr")!r} is listed twice')
        elif _width(out, w, 'memory cell'):
            memory[a] = w
            _value(out, c.get('value', 0), w, f'memory {c.get("addr")}')
    for f in _list(out, spec, 'flags'):
        if _keys(out, f, {'name', 'value'}, 'flag'):
            if not f.get('name') or f.get('name') in flags:
                out.append('every flag needs its own "name"')
            flags.add(f.get('name'))
            if f.get('value', 0) not in (0, 1):
                out.append(f'flag {f.get("name")}: "value" must be 0 or 1')
    if spec.get('display', 'hex') not in ('hex', 'unsigned', 'signed'):
        out.append('"display" must be "hex", "unsigned" or "signed"')
    code = spec.get('code', '')
    if isinstance(code, list) and all(isinstance(x, str) for x in code):
        code = '\n'.join(code)
    if not isinstance(code, str):
        out.append('"code" must be a string or a list of lines')
        code = ''
    # the listing loses one leading and one trailing blank line when drawn (code-blocks tidy)
    code = re.sub(r'\n[ \t]*\Z', '', re.sub(r'\A\n', '', code.replace('\r\n', '\n')))
    n_lines = len(code.split('\n')) if code else 0
    steps = _list(out, spec, 'steps')
    if not steps:
        out.append('"steps" must list at least one step')
    for i, s in enumerate(steps):
        what = f'step {i + 1}'
        if not _keys(out, s, {'line', 'note', 'set', 'mem', 'flags'}, what):
            continue
        if 'line' in s:
            for n in s['line'] if isinstance(s['line'], list) else [s['line']]:
                if not (_int(n) and 1 <= n <= n_lines):
                    out.append(f'{what}: "line" {n!r} is not a line of the {n_lines}-line listing')
        for key in ('set', 'mem', 'flags'):
            if not isinstance(s.get(key, {}), dict):
                out.append(f'{what}: "{key}" must be an object')
                s = dict(s, **{key: {}})
        for name, v in s.get('set', {}).items():
            if name not in names:
                out.append(f'{what}: unknown register {name!r} (known: {", ".join(names)})')
            else:
                _value(out, v, names[name], f'{what} {name}')
        for addr, v in s.get('mem', {}).items():
            a = number(addr)
            if a is None or not 0 <= a < (1 << 64):
                out.append(f'{what}: {addr!r} is not an address')
            else:
                _value(out, v, memory.setdefault(a, cell), f'{what} memory {addr}')
        for name, v in s.get('flags', {}).items():
            if name not in flags:
                out.append(f'{what}: unknown flag {name!r}')
            if v not in (0, 1):
                out.append(f'{what}: flag {name!r} must be 0 or 1')


_CHECKS = {'br-bits': _bits, 'br-float': _float, 'br-arith': _arith, 'br-bytes': _bytes, 'br-regs': _regs}


def check_spec(kind, spec):
    """Problems with one spec, as strings. kind is the host's class, e.g. "br-bits"."""
    if not isinstance(spec, dict):
        return ['the spec is not a JSON object']
    out = []
    _CHECKS[kind](spec, out)
    return out


class _Scan(HTMLParser):
    """Collect (kind, line, spec text or None) for every widget host."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hosts = []
        self._open = []          # [host, div depth inside it]
        self._reading = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'div':
            kind = next((c for c in (a.get('class') or '').split() if c in KINDS), None)
            if kind:
                host = [kind, self.getpos()[0], None]
                self.hosts.append(host)
                self._open.append([host, 0])
            elif self._open:
                self._open[-1][1] += 1
        elif tag == 'script' and self._open and a.get('type') == 'application/json':
            self._reading = self._open[-1][0]
            self._reading[2] = ''

    def handle_endtag(self, tag):
        if tag == 'script':
            self._reading = None
        elif tag == 'div' and self._open:
            if self._open[-1][1]:
                self._open[-1][1] -= 1
            else:
                self._open.pop()

    def handle_data(self, data):
        if self._reading is not None:
            self._reading[2] += data


def check_html(rel, html):
    scan = _Scan()
    scan.feed(html)
    problems = []
    for kind, line, text in scan.hosts:
        where = f'{rel}: line {line}: bits-registers ({kind})'
        if text is None:
            problems.append(f'{where}: no <script type="application/json"> spec inside the widget')
            continue
        try:
            spec = json.loads(text)
        except ValueError as e:
            problems.append(f'{where}: spec is not valid JSON ({e})')
            continue
        problems += [f'{where}: {p}' for p in check_spec(kind, spec)]
    return problems


def check(ctx, opts, outputs):
    problems = []
    if opts.get('order') not in ('little', 'big'):
        problems.append('site.json: bits-registers "order" must be "little" or "big"')
    if opts.get('carryOnSubtract') not in ('borrow', 'carry'):
        problems.append('site.json: bits-registers "carryOnSubtract" must be "borrow" or "carry"')
    for rel, html in sorted(outputs.items()):
        if rel.endswith('.html') and any(k in html for k in KINDS):
            problems += check_html(rel, html)
    return problems
