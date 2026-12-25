"""distributions build hooks: check every explorer spec (names, parameters, query, presets)."""
import json
import math
from html.parser import HTMLParser

INF = float('inf')


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


# parameter rules: (kind, low, high); "int" whole numbers, "open" means strictly above low
_PROB = ('real', 0, 1)
_SUCCESS = ('open', 0, 1)


def _pos(high):
    return ('open', 0, high)


PARAMS = {
    'bernoulli': {'p': _PROB},
    'binomial': {'n': ('int', 0, 1e7), 'p': _PROB},
    'geometric': {'p': _SUCCESS},
    'negative-binomial': {'r': _pos(1e6), 'p': _SUCCESS},
    'poisson': {'lambda': _pos(1e7)},
    'hypergeometric': {'N': ('int', 1, 1e7), 'K': ('int', 0, 1e7), 'n': ('int', 0, 1e7)},
    'discrete-uniform': {'a': ('int', -1e9, 1e9), 'b': ('int', -1e9, 1e9)},
    'table': {},
    'uniform': {'a': ('real', -1e12, 1e12), 'b': ('real', -1e12, 1e12)},
    'normal': {'mean': ('real', -1e12, 1e12), 'sd': _pos(1e12), 'variance': _pos(1e24)},
    'exponential': {'rate': _pos(1e12), 'scale': _pos(1e12)},
    'gamma': {'shape': _pos(1e7), 'rate': _pos(1e12), 'scale': _pos(1e12)},
    'beta': {'alpha': _pos(1e7), 'beta': _pos(1e7)},
    'chi-square': {'df': _pos(1e7)},
    't': {'df': _pos(1e7)},
    'f': {'df1': _pos(1e7), 'df2': _pos(1e7)},
    'lognormal': {'meanlog': ('real', -300, 300), 'sdlog': _pos(30)},
}
DEFAULTS = {
    'bernoulli': {'p': 0.5}, 'binomial': {'n': 10, 'p': 0.5}, 'geometric': {'p': 0.25},
    'negative-binomial': {'r': 3, 'p': 0.5}, 'poisson': {'lambda': 4},
    'hypergeometric': {'N': 50, 'K': 20, 'n': 10}, 'discrete-uniform': {'a': 1, 'b': 6},
    'uniform': {'a': 0, 'b': 1}, 'normal': {'mean': 0, 'sd': 1, 'variance': 1},
    'exponential': {'rate': 1, 'scale': 1}, 'gamma': {'shape': 2, 'rate': 1, 'scale': 1},
    'beta': {'alpha': 2, 'beta': 2}, 'chi-square': {'df': 3}, 't': {'df': 5}, 'f': {'df1': 4, 'df2': 10},
    'lognormal': {'meanlog': 0, 'sdlog': 1}, 'table': {},
}
FORMS = {'normal': ('sd', 'variance'), 'exponential': ('rate', 'scale'), 'gamma': ('rate', 'scale')}
QUERIES = ('le', 'lt', 'ge', 'gt', 'between', 'quantile', 'none')
VIEWS = ('density', 'cdf', 'both')
CONVENTIONS = ('trials', 'failures')
SPEC_KEYS = ('dist', 'compare', 'view', 'query', 'x', 'xLabel', 'variable', 'story', 'height',
             'sampling', 'data', 'presets')
DIST_KEYS = ('name', 'params', 'form', 'convention', 'label', 'paramLabels', 'sliders')


def _keys(obj, allowed, where):
    return [f'{where}: unknown key "{k}"' for k in obj if k not in allowed]


def _table(params):
    vals = params.get('values')
    w = params.get('probs', params.get('weights'))
    out = _keys(params, ('values', 'probs', 'weights'), 'table')
    if not isinstance(vals, list) or not vals or not all(_num(v) for v in vals):
        return out + ['a table needs a non-empty list of numbers in "values"']
    if len(set(vals)) != len(vals):
        return out + ['a table\'s "values" must be distinct']
    if not isinstance(w, list) or len(w) != len(vals) or not all(_num(x) and x >= 0 for x in w) or sum(w) <= 0:
        return out + ['a table needs one non-negative number per value in "probs" or "weights"']
    if 'probs' in params and abs(sum(w) - 1) > 1e-6:
        out.append(f'a table\'s "probs" must add up to 1 (they add up to {sum(w):g})')
    return out


def check_params(name, params, convention=None):
    """Problems with one distribution's parameters (mirrors validate() in distributions.js)."""
    if name not in PARAMS:
        return [f'unknown distribution {name!r} (use one of: {", ".join(PARAMS)})']
    if params is None:
        params = {}
    if not isinstance(params, dict):
        return ['"params" must be an object']
    if name == 'table':
        return _table(params)
    rules = PARAMS[name]
    out = [f'{name}: unknown parameter "{k}"' for k in params if k not in rules]
    pair = FORMS.get(name)
    used = dict(rules)
    if pair:
        if all(f in params for f in pair):
            out.append(f'{name}: give "{pair[0]}" or "{pair[1]}", not both')
        keep = next((f for f in pair if f in params), pair[0])
        for f in pair:
            if f != keep:
                used.pop(f, None)
    values = {}
    for key, (kind, low, high) in used.items():
        v = params.get(key, DEFAULTS[name][key])
        values[key] = v
        if not _num(v):
            out.append(f'{name}: "{key}" must be a number')
        elif kind == 'int' and v != int(v):
            out.append(f'{name}: "{key}" must be a whole number')
        elif (kind == 'open' and not v > low) or v < low:
            out.append(f'{name}: "{key}" must be {"greater than" if kind == "open" else "at least"} {low:g}')
        elif v > high:
            out.append(f'{name}: "{key}" must be at most {high:g}')
    if out:
        return out
    v = values
    if name == 'uniform' and not v['a'] < v['b']:
        out.append('uniform: "a" must be less than "b"')
    if name == 'discrete-uniform' and not 0 <= v['b'] - v['a'] <= 1e6:
        out.append('discrete-uniform: "a" must not exceed "b" (and b − a at most 1000000)')
    if name == 'hypergeometric' and (v['K'] > v['N'] or v['n'] > v['N']):
        out.append('hypergeometric: "K" and "n" must not be greater than "N"')
    if name == 'negative-binomial' and convention == 'trials' and v['r'] != int(v['r']):
        out.append('negative-binomial: "r" must be a whole number when counting trials')
    return out


def check_query(q, where='query'):
    if not isinstance(q, dict):
        return [f'"{where}" must be an object']
    out = _keys(q, ('type', 'a', 'b', 'p'), where)
    kind = q.get('type', 'le')
    if kind not in QUERIES:
        out.append(f'{where}: "type" must be one of {", ".join(QUERIES)}, not {kind!r}')
    for k in ('a', 'b', 'p'):
        if k in q and not _num(q[k]):
            out.append(f'{where}: "{k}" must be a number')
    if _num(q.get('p')) and not 0 <= q['p'] <= 1:
        out.append(f'{where}: "p" must be from 0 to 1')
    if kind == 'between' and _num(q.get('a')) and _num(q.get('b')) and q['a'] > q['b']:
        out.append(f'{where}: "a" must not be greater than "b"')
    return out


def check_spec(spec, default_convention=None):
    """Problems with one explorer spec (a parsed JSON value), as strings."""
    if not isinstance(spec, dict):
        return ['the spec is not a JSON object']
    out = _keys(spec, SPEC_KEYS, 'spec')
    base = spec.get('dist')
    if not isinstance(base, dict):
        return out + ['"dist" must be an object such as {"name": "poisson", "params": {"lambda": 4}}']
    out += _keys(base, DIST_KEYS, 'dist')
    name = base.get('name')
    name = name if isinstance(name, str) else None
    conv = base.get('convention')
    if conv is not None and (conv not in CONVENTIONS or name not in ('geometric', 'negative-binomial')):
        out.append('"convention" is "trials" or "failures", for geometric and negative-binomial only')
    conv = conv or (default_convention or {}).get(name)
    form = base.get('form')
    if form is not None and form not in FORMS.get(name, ()):
        out.append(f'"form" {form!r} does not apply to {name}')
    params = base.get('params')
    problems = check_params(name, params, conv)
    out += problems
    for key in ('sliders', 'paramLabels'):
        value = base.get(key, {})
        if not isinstance(value, dict):
            out.append(f'"{key}" must be an object')
            continue
        for k, v in value.items():
            if name in PARAMS and k not in PARAMS[name]:
                out.append(f'{key}: {name} has no parameter "{k}"')
            if key == 'sliders':
                if not isinstance(v, dict) or any(x not in ('min', 'max', 'step') or not _num(v[x]) for x in v):
                    out.append(f'sliders.{k} must be {{"min", "max", "step"}} numbers')
                elif ('min' in v and 'max' in v and not v['min'] < v['max']) or v.get('step', 1) <= 0:
                    out.append(f'sliders.{k}: need min < max and a positive step')
    compare = spec.get('compare')
    if compare is not None:
        if not isinstance(compare, dict):
            out.append('"compare" must be an object')
        elif 'match' in compare:
            out += _keys(compare, ('match', 'label', 'continuity'), 'compare')
            if compare['match'] not in ('normal', 'poisson'):
                out.append('compare: "match" must be "normal" or "poisson"')
        else:
            out += _keys(compare, ('name', 'params', 'form', 'convention', 'label', 'continuity'), 'compare')
            other = compare.get('name') if isinstance(compare.get('name'), str) else None
            out += ['compare: ' + p for p in check_params(other, compare.get('params'), compare.get('convention'))]
    if spec.get('view', 'density') not in VIEWS:
        out.append(f'"view" must be one of {", ".join(VIEWS)}')
    if 'query' in spec:
        out += check_query(spec['query'])
    x = spec.get('x')
    if x is not None and not (isinstance(x, list) and len(x) == 2 and all(_num(v) for v in x) and x[0] < x[1]):
        out.append('"x" must be [min, max] with min < max')
    if 'height' in spec and not (_num(spec['height']) and spec['height'] > 0):
        out.append('"height" must be a positive number')
    sampling = spec.get('sampling')
    if sampling is not None and sampling is not False:
        if not isinstance(sampling, dict):
            out.append('"sampling" must be an object or false')
        else:
            out += _keys(sampling, ('n', 'meanOf', 'seed'), 'sampling')
            for k in ('n', 'meanOf', 'seed'):
                v = sampling.get(k)
                if k in sampling and not (_num(v) and v == int(v) and v >= (0 if k == 'seed' else 1)):
                    out.append(f'sampling: "{k}" must be a whole number' + ('' if k == 'seed' else ' of at least 1'))
    data = spec.get('data')
    if data is not None:
        if not isinstance(data, dict) or not isinstance(data.get('values'), list) or not data['values'] \
                or not all(_num(v) for v in data['values']):
            out.append('"data" needs a non-empty list of numbers in "values"')
        else:
            out += _keys(data, ('values', 'label'), 'data')
    presets = spec.get('presets', [])
    if not isinstance(presets, list):
        return out + ['"presets" must be a list']
    for i, preset in enumerate(presets):
        where = f'preset {i + 1}'
        if not isinstance(preset, dict) or not preset.get('label'):
            out.append(f'{where}: needs a "label"')
            continue
        out += _keys(preset, ('label', 'params', 'query', 'note'), where)
        extra = preset.get('params', {})
        if not isinstance(extra, dict):
            out.append(f'{where}: "params" must be an object')
        elif not problems and name != 'table':
            merged = dict(params or {})
            merged.update(extra)
            out += [f'{where}: {p}' for p in check_params(name, merged, conv)]
        if 'query' in preset:
            out += check_query(preset['query'], f'{where} query')
    return out


class _Hosts(HTMLParser):
    """Finds every .dist-explorer and the JSON script directly inside it."""
    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []  # (tag, host or None)
        self.hosts = []  # {'line', 'spec'}
        self._in = None

    def handle_starttag(self, tag, attrs):
        if tag in self.VOID:
            return
        a = dict(attrs)
        host = None
        if 'dist-explorer' in (a.get('class') or '').split():
            host = {'line': self.getpos()[0], 'spec': None}
            self.hosts.append(host)
        elif tag == 'script' and a.get('type') == 'application/json' and self.stack and self.stack[-1][1]:
            self._in = self.stack[-1][1]
            self._in['spec'] = ''
        self.stack.append((tag, host))

    def handle_endtag(self, tag):
        if tag == 'script':
            self._in = None
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if self._in is not None:
            self._in['spec'] += data


def check(ctx, opts, outputs):
    problems = []
    for key, allowed in (('view', VIEWS), ('rateForm', ('rate', 'scale')), ('spreadForm', ('sd', 'variance')),
                         ('geometricConvention', CONVENTIONS), ('negativeBinomialConvention', CONVENTIONS)):
        if opts.get(key) not in allowed:
            problems.append(f'site.json: distributions {key} must be one of {", ".join(allowed)}')
    conventions = {'geometric': opts.get('geometricConvention'),
                   'negative-binomial': opts.get('negativeBinomialConvention')}
    for rel, html in sorted(outputs.items()):
        if not rel.endswith('.html') or 'dist-explorer' not in html:
            continue
        parser = _Hosts()
        parser.feed(html)
        for host in parser.hosts:
            where = f'{rel}: line {host["line"]}: distributions'
            if host['spec'] is None:
                problems.append(f'{where}: no <script type="application/json"> spec directly inside .dist-explorer')
                continue
            try:
                spec = json.loads(host['spec'])
            except ValueError as e:
                problems.append(f'{where}: spec is not valid JSON ({e})')
                continue
            problems += [f'{where}: {p}' for p in check_spec(spec, conventions)]
    return problems
