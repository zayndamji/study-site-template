"""notation build hooks: turn the `tags` option into colour classes (light, dark and print), and draw
Karnaugh maps from their JSON specs (static SVG, so readers need no script)."""
import html
import itertools
import json
import re

_NAME = re.compile(r'^[A-Za-z_][\w-]*$')
_SAFE = re.compile(r'^[\w\s.%#(),+\-/]*$')
_FONTS = ('body', 'display', 'math', 'mono')


def _core_tokens():
    from studylib.common import CORE_DIR
    return set(re.findall(r'--([a-z][a-z0-9-]*)\s*:', (CORE_DIR / 'core.css').read_text(encoding='utf-8')))


def _colour(v, tokens):
    """A token name → var(--token); a plain CSS colour as written; anything else → None."""
    if not isinstance(v, str) or not v.strip():
        return None
    v = v.strip()
    if v in tokens:
        return f'var(--{v})'
    return v if _SAFE.match(v) else None


def configure(ctx, opts):
    raw = opts.get('tags') or {}
    if not isinstance(raw, dict):
        ctx.warn('notation: option "tags" must be an object like {"noun": {"light": "#1f45c4", "dark": "#93acff"}}')
        raw = {}
    tokens = _core_tokens()
    out = {}
    for name, spec in raw.items():
        if not _NAME.match(str(name)):
            ctx.warn(f'notation: tag name {name!r} is not a CSS class name; ignored')
            continue
        if isinstance(spec, str):
            spec = {'light': spec}
        if not isinstance(spec, dict):
            ctx.warn(f'notation: tags[{name!r}] must be a colour or {{"light": …, "dark": …}}; ignored')
            continue
        light = _colour(spec.get('light'), tokens)
        dark = _colour(spec.get('dark'), tokens) or light
        if not light:
            ctx.warn(f'notation: tags[{name!r}] has no usable "light" colour; ignored')
            continue
        var = spec.get('var') or f'nt-{name}'
        if not _NAME.match(str(var)):
            ctx.warn(f'notation: tags[{name!r}].var {var!r} is not a CSS variable name; using nt-{name}')
            var = f'nt-{name}'
        font = spec.get('font')
        if font is not None and font not in _FONTS:
            ctx.warn(f'notation: tags[{name!r}].font must be one of {", ".join(_FONTS)}; ignored')
            font = None
        style = spec.get('style')
        if style is not None and style not in ('normal', 'italic'):
            ctx.warn(f'notation: tags[{name!r}].style must be "normal" or "italic"; ignored')
            style = None
        out[name] = {'light': light, 'dark': dark, 'var': var, 'weight': spec.get('weight'), 'font': font, 'style': style}
    opts['tags'] = out


def head(ctx, opts, page):
    tags = opts.get('tags') or {}
    if not tags:
        return ''
    light = '; '.join(f'--{t["var"]}: {t["light"]}' for t in tags.values())
    dark = '; '.join(f'--{t["var"]}: {t["dark"]}' for t in tags.values())
    css = [f':root {{ {light}; }}',
           f'@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{ {dark}; }} }}',
           f':root[data-theme="dark"] {{ {dark}; }}',
           '@media print { :root, :root[data-theme="dark"] { ' + ' '.join(f'--{t["var"]}: {t["light"]} !important;' for t in tags.values()) + ' } }']
    for name, t in tags.items():
        w = f' font-weight: {t["weight"]};' if isinstance(t.get('weight'), (int, str)) and str(t['weight']).isdigit() else ''
        if t.get('font'):
            w += f' font-family: var(--f-{t["font"]});'
        if t.get('style'):
            w += f' font-style: {t["style"]};'
        # the table variants match the specificity of table header rules (and come later, so they win)
        css.append(f'.{name}, table.t th.{name}, table.t td.{name} {{ color: var(--{t["var"]});{w} }}')
    return f'<style data-package="notation">{" ".join(css)}</style>'


# ---------- Karnaugh maps ----------
_KMAP = re.compile(r'(<div\b[^>]*\bclass="(?:[^"]*\s)?kmap(?:\s[^"]*)?"[^>]*>)\s*<script type="application/json">(.*?)</script>\s*</div>', re.S)
_KMAP_KEYS = {'variables', 'name', 'minterms', 'dontCares', 'values', 'groups', 'expression'}
CELL, TOP = 52, 40
_DASH = ('', '7 3', '2 3', '10 3 2 3')


def gray(bits):
    """The Gray code of `bits` bits: neighbours (also the last and first) differ in one bit."""
    return [i ^ (i >> 1) for i in range(1 << bits)]


def kmap_values(spec):
    """(variables, ['0' | '1' | 'X'] in minterm order) of a spec; ValueError says what is wrong."""
    if not isinstance(spec, dict):
        raise ValueError('the spec is not a JSON object')
    for k in spec:
        if k not in _KMAP_KEYS:
            raise ValueError(f'unknown key "{k}"')
    names = spec.get('variables')
    if not (isinstance(names, list) and 2 <= len(names) <= 4 and all(isinstance(v, str) and v for v in names)
            and len(set(names)) == len(names)):
        raise ValueError('"variables" must list 2 to 4 different names')
    size = 1 << len(names)
    if ('values' in spec) == ('minterms' in spec):
        raise ValueError('give "minterms" or "values" (one of them)')
    if 'values' in spec:
        if 'dontCares' in spec:
            raise ValueError('with "values", write don\'t cares as "x" in the values')
        raw = spec['values']
        cells = [str(v).upper().replace('-', 'X') for v in raw] if isinstance(raw, (str, list)) else []
        if len(cells) != size or any(v not in ('0', '1', 'X') for v in cells):
            raise ValueError(f'"values" must give {size} entries, each 0, 1 or x, in minterm order')
        return names, cells
    cells = ['0'] * size
    for key, mark in (('minterms', '1'), ('dontCares', 'X')):
        given = spec.get(key, [])
        if not isinstance(given, list) or any(type(m) is not int or not 0 <= m < size for m in given):
            raise ValueError(f'"{key}" must be a list of numbers from 0 to {size - 1}')
        for m in given:
            if cells[m] != '0':
                raise ValueError(f'minterm {m} is listed twice')
            cells[m] = mark
    return names, cells


def cube_cells(cube):
    """The minterms of a cube (value, free): every setting of the free bits."""
    value, free = cube
    out, sub = [], free
    while True:
        out.append(value | sub)
        if not sub:
            return sorted(out)
        sub = (sub - 1) & free


def as_cube(cells):
    """The cube that is exactly these minterms, or None (they are not a rectangle of 1, 2, 4 … cells)."""
    cells = sorted(set(cells))
    if not cells:
        return None
    every, some = cells[0], 0
    for m in cells:
        every &= m
        some |= m
    cube = (every, some & ~every)
    return cube if cube_cells(cube) == cells else None


def minimal_cover(cells):
    """A smallest set of the largest groups that covers every 1 (don't cares may be used)."""
    size = len(cells)
    ok = [(v, f) for f in range(size) for v in range(size) if not v & f and all(cells[m] != '0' for m in cube_cells((v, f)))]
    primes = [c for c in ok if not any(d != c and set(cube_cells(c)) < set(cube_cells(d)) for d in ok)]
    ones = {m for m in range(size) if cells[m] == '1'}
    primes = [c for c in primes if ones & set(cube_cells(c))]
    essential = []
    for m in sorted(ones):
        holders = [c for c in primes if m in cube_cells(c)]
        if len(holders) == 1 and holders[0] not in essential:
            essential.append(holders[0])
    left = ones - {m for c in essential for m in cube_cells(c)}
    rest = [c for c in primes if c not in essential and left & set(cube_cells(c))]
    for n in range(len(rest) + 1):
        best = None
        for pick in itertools.combinations(rest, n):
            if left <= {m for c in pick for m in cube_cells(c)}:
                literals = -sum(bin(f).count('1') for _, f in pick)
                if best is None or literals < best[0]:
                    best = (literals, list(pick))
        if best:
            return sorted(essential + best[1], key=lambda c: cube_cells(c))
    return essential


def literals(cube, names):
    """[(name, complemented)] of a group's product term."""
    value, free = cube
    n = len(names)
    return [(name, not value >> (n - 1 - i) & 1) for i, name in enumerate(names) if not free >> (n - 1 - i) & 1]


def runs(positions, length):
    """Positions on one Gray-coded axis → [(first, last, open_before, open_after)]: a group that wraps
    round the edge is two pieces, each left open where it continues."""
    out = []
    for p in sorted(positions):
        if out and p == out[-1][1] + 1:
            out[-1][1] = p
        else:
            out.append([p, p])
    wraps = len(out) > 1 and out[0][0] == 0 and out[-1][1] == length - 1
    return [(a, z, wraps and a == 0, wraps and z == length - 1) for a, z in out]


def _outline(x0, y0, x1, y1, open_top, open_right, open_bottom, open_left):
    """A rounded rectangle without its open sides."""
    r = 11
    corner = lambda a, b: 0 if a or b else r
    tl, tr = corner(open_top, open_left), corner(open_top, open_right)
    br, bl = corner(open_bottom, open_right), corner(open_bottom, open_left)
    d = []
    sides = (
        (open_top, (x0 + tl, y0), (x1 - tr, y0), tr, (x1, y0 + tr)),
        (open_right, (x1, y0 + tr), (x1, y1 - br), br, (x1 - br, y1)),
        (open_bottom, (x1 - br, y1), (x0 + bl, y1), bl, (x0, y1 - bl)),
        (open_left, (x0, y1 - bl), (x0, y0 + tl), tl, (x0 + tl, y0)),
    )
    for is_open, start, end, radius, after in sides:
        if is_open:
            continue
        d.append('M%g %gL%g %g' % (start + end))
        if radius:
            d.append('A%g %g 0 0 1 %g %g' % ((radius, radius) + after))
    return ''.join(d)


def _term_html(lits, opts):
    if not lits:
        return '1'
    esc = html.escape
    parts = [f'<span class="sr-only">{esc(str(opts["kmapNot"]))} </span><span class="kmap-not">{esc(n)}</span>' if neg
             else f'<span>{esc(n)}</span>' for n, neg in lits]
    return ('' if all(len(n) == 1 for n, _ in lits) else ' · ').join(parts)


def render_kmap(spec, opts):
    """The HTML of one map. ValueError says what is wrong with the spec."""
    names, cells = kmap_values(spec)
    esc = html.escape
    n = len(names)
    row_bits, col_bits = n // 2, n - n // 2
    rows, cols = gray(row_bits), gray(col_bits)
    join = lambda list_: ('' if all(len(v) == 1 for v in list_) else ' ').join(list_)
    row_name, col_name = join(names[:row_bits]), join(names[row_bits:])

    groups = []
    given = spec.get('groups')
    if given is None:
        groups = [(c, None) for c in minimal_cover(cells)]
    else:
        if not isinstance(given, list):
            raise ValueError('"groups" must be a list of {"cells": [...], "label": text}')
        for i, g in enumerate(given):
            ms = g.get('cells') if isinstance(g, dict) else None
            if not isinstance(ms, list) or set(g) - {'cells', 'label'} or any(type(m) is not int or not 0 <= m < len(cells) for m in ms):
                raise ValueError(f'groups[{i + 1}] needs "cells" (minterm numbers) and may have a "label"')
            cube = as_cube(ms)
            if cube is None:
                raise ValueError(f'groups[{i + 1}]: {ms} is not a rectangle of 1, 2, 4, 8 or 16 cells')
            if any(cells[m] == '0' for m in ms):
                raise ValueError(f'groups[{i + 1}] contains a 0')
            groups.append((cube, g.get('label')))

    left = max(40, 8 * len(row_name) + 16)
    width, height = left + len(cols) * CELL + 10, TOP + len(rows) * CELL + 10
    out_name = str(spec.get('name') or opts['kmapName'])
    listed = lambda mark: ', '.join(str(m) for m, v in enumerate(cells) if v == mark) or str(opts['kmapNone'])
    alt = _fill(opts['kmapAlt'], name=out_name, vars=', '.join(names), ones=listed('1'), dcs=listed('X'))
    svg = [f'<svg class="kmap-svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-label="{esc(alt)}">']

    def text(x, y, value, cls, anchor='middle'):
        svg.append(f'<text class="{cls}" x="{x:g}" y="{y:g}" text-anchor="{anchor}">{esc(value)}</text>')

    text(left - 8, TOP - 8, row_name, 'kmap-var', 'end')
    text(left + len(cols) * CELL / 2, 12, col_name, 'kmap-var')
    for c, code in enumerate(cols):
        text(left + (c + 0.5) * CELL, TOP - 8, format(code, f'0{col_bits}b'), 'kmap-code')
    for r, code in enumerate(rows):
        text(left - 8, TOP + (r + 0.5) * CELL + 4, format(code, f'0{row_bits}b'), 'kmap-code', 'end')
    for r, rc in enumerate(rows):
        for c, cc in enumerate(cols):
            m = rc << col_bits | cc
            x, y = left + c * CELL, TOP + r * CELL
            svg.append(f'<rect class="kmap-cell" x="{x}" y="{y}" width="{CELL}" height="{CELL}"/>')
            value = str(opts['kmapDontCare']) if cells[m] == 'X' else cells[m]
            text(x + CELL / 2, y + CELL / 2 + 3, value, 'kmap-val' + (' kmap-zero' if cells[m] == '0' else ''))
            text(x + CELL / 2, y + CELL - 14, str(m), 'kmap-index')  # clear of the group outlines

    items = []
    for k, (cube, label) in enumerate(groups):
        ms = cube_cells(cube)
        col_set = {cols.index(m & ((1 << col_bits) - 1)) for m in ms}
        row_set = {rows.index(m >> col_bits) for m in ms}
        inset = 3 + (k % 4) * 3
        cls = f'kmap-g kmap-g{k % 4 + 1}'
        dash = f' stroke-dasharray="{_DASH[k % 4]}"' if _DASH[k % 4] else ''
        across, down = runs(col_set, len(cols)), runs(row_set, len(rows))
        badge = None
        for ra, rz, open_top, open_bottom in down:
            for ca, cz, open_left, open_right in across:
                x0 = left - 5 if open_left else left + ca * CELL + inset
                x1 = left + len(cols) * CELL + 5 if open_right else left + (cz + 1) * CELL - inset
                y0 = TOP - 5 if open_top else TOP + ra * CELL + inset
                y1 = TOP + len(rows) * CELL + 5 if open_bottom else TOP + (rz + 1) * CELL - inset
                svg.append(f'<rect class="{cls} kmap-fill" x="{x0:g}" y="{y0:g}" width="{x1 - x0:g}" height="{y1 - y0:g}" rx="10"/>')
                svg.append(f'<path class="{cls}"{dash} d="{_outline(x0, y0, x1, y1, open_top, open_right, open_bottom, open_left)}"/>')
                if badge is None:  # the group's number, in a different corner for each of four
                    right, low = k % 4 in (1, 3), k % 4 >= 2
                    badge = (x1 - 7 if right else x0 + 7, y1 - 5 if low else y0 + 12)
        text(badge[0], badge[1], str(k + 1), f'{cls} kmap-badge')
        wraps = any(a or b for _, _, a, b in across + down)
        term = esc(str(label)) if label is not None else _term_html(literals(cube, names), opts)
        styles = opts['kmapStyles']
        line = _fill(esc(str(opts['kmapGroup'])), n=str(k + 1), style=esc(str(styles[k % len(styles)])), term=term,
                     cells=', '.join(map(str, ms)))
        if wraps:
            line += esc(str(opts['kmapWraps']))
        swatch = (f'<svg class="kmap-swatch" width="28" height="12" viewBox="0 0 28 12" aria-hidden="true">'
                  f'<path class="{cls}"{dash} d="M1 6H27"/></svg>')
        items.append(f'<li>{swatch}<span>{line}</span></li>')
    svg.append('</svg>')

    out = [f'<div class="diagram-wrap kmap-wrap">{"".join(svg)}</div>']
    if items:
        out.append(f'<ul class="kmap-groups">{"".join(items)}</ul>')
    covered = {m for cube, _ in groups for m in cube_cells(cube)}
    ones = {m for m, v in enumerate(cells) if v == '1'}
    # the sum is only the function if the groups cover every 1
    if spec.get('expression', True) and ones <= covered:
        terms = [_term_html(literals(cube, names), opts) for cube, _ in groups if ones & set(cube_cells(cube))]
        total = esc(str(opts['kmapPlus'])).join(terms) if terms else '0'
        out.append('<p class="kmap-sum">' + _fill(esc(str(opts['kmapExpression'])), name=esc(out_name), sum=total) + '</p>')
    return ''.join(out)


def _fill(template, **vals):
    return re.sub(r'\{(\w+)\}', lambda m: vals.get(m.group(1), m.group(0)), str(template))


def finalize(ctx, opts, outputs):
    """Draw every <div class="kmap"> (on lesson pages and on pages other packages gather)."""
    for rel in sorted(outputs):
        if not rel.endswith('.html') or 'kmap' not in outputs[rel]:
            continue

        def draw(m, rel=rel, page=outputs[rel]):
            try:
                body = render_kmap(json.loads(m.group(2)), opts)
            except ValueError as e:
                line = page.count('\n', 0, m.start()) + 1
                ctx.warn(f'{rel}: line {line}: notation: Karnaugh map: {e}')
                body = f'<p class="kmap-error">{html.escape(str(opts["kmapError"]))}</p>'
            return m.group(1) + body + '</div>'

        outputs[rel] = _KMAP.sub(draw, outputs[rel])
