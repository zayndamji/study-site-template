"""memory-diagram build hooks: check JSON scenes (valid JSON, pointers name known targets, blocks and braces)."""
import json
import re

_SPEC = r'<div\b[^>]*\bclass="[^"]*\b{p}(?:figure|trace)\b[^"]*"[^>]*>\s*<script type="application/json">(.*?)</script>'


def configure(ctx, opts):
    p = str(opts.get('classPrefix') if opts.get('classPrefix') is not None else 'md-')
    if not re.match(r'^[A-Za-z_][\w-]*$', p):
        ctx.warn(f'memory-diagram: classPrefix {p!r} is not a valid start of a class name; using "md-"')
        p = 'md-'
    opts['classPrefix'] = p


def _pointers(scene):
    """Yield every pointer target in a scene's stack and heap."""
    def cells(v):
        if isinstance(v, dict):
            yield v
            for c in v.get('cells') or []:
                if isinstance(c, dict):
                    yield c
    for f in scene.get('stack') or []:
        for v in f.get('vars') or []:
            yield from cells(v)
    for o in scene.get('heap') or []:
        for c in (o.get('cells') or []) + (o.get('fields') or []):
            if isinstance(c, dict):
                yield c
    arr = scene.get('array')
    for c in (arr.get('cells') if isinstance(arr, dict) else arr) or []:
        if isinstance(c, dict):
            yield c


def resolves(scene, ids, to):
    """Whether a "ptr" names a heap object or a stack variable (the rules of resolveTarget in the script)."""
    to = str(to)
    if re.split(r'[#.]', to)[0] in {str(i) for i in ids}:
        return True
    base, cell = re.match(r'(.*?)(?:#(\d+))?\Z', to, re.S).groups()
    frames = [f for f in scene.get('stack') or [] if isinstance(f, dict)]
    for qualified in (False, True):
        for f in reversed(frames):
            for v in f.get('vars') or []:
                if qualified:
                    hit = any(n is not None and f'{n}.{v.get("name")}' == base for n in (f.get('id'), f.get('name')))
                else:
                    hit = v.get('id') is not None and str(v['id']) == base
                if hit:
                    return cell is None or int(cell) < len(v.get('cells') or [])
    return False


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def block_problems(scene):
    """Problems with the "blocks", cell "size" and "braces" of a scene's heap objects."""
    out = []
    for o in scene.get('heap') or []:
        if not isinstance(o, dict):
            continue
        cells = o.get('cells') or o.get('fields') or []
        count = len(cells)
        if 'blocks' in o:
            count = 0
            for b in o['blocks']:
                size = b.get('size') if isinstance(b, dict) else None
                parts = [b.get('header', 0), b.get('footer', 0)] if isinstance(b, dict) else []
                if not _number(size) or size <= 0 or not all(_number(x) and x >= 0 for x in parts) or sum(parts) > size:
                    out.append(f'a block of {o.get("id")!r} needs a positive "size" no smaller than header + footer')
                    continue
                count += (parts[0] > 0) + (size > sum(parts)) + (parts[1] > 0)
        for c in cells:
            if isinstance(c, dict) and 'size' in c and not (_number(c['size']) and c['size'] > 0):
                out.append(f'cell "size" in {o.get("id")!r} must be a positive number')
        for b in o.get('braces') or []:
            lo, hi = (b.get('from'), b.get('to')) if isinstance(b, dict) else (None, None)
            if not (isinstance(lo, int) and isinstance(hi, int) and 0 <= lo <= hi < count):
                out.append(f'a brace of {o.get("id")!r} needs "from" and "to" cell numbers within its {count} cells')
    return out


def check(ctx, opts, outputs):
    rx = re.compile(_SPEC.replace('{p}', re.escape(opts['classPrefix'])), re.S)
    problems = []
    for rel, html in sorted(outputs.items()):
        if not rel.endswith('.html'):
            continue
        for m in rx.finditer(html):
            line = html.count('\n', 0, m.start()) + 1
            where = f'{rel}: line {line}: memory-diagram spec'
            try:
                cfg = json.loads(m.group(1))
            except ValueError as e:
                problems.append(f'{where} is not valid JSON ({e})')
                continue
            scenes, heap = [], None
            if 'steps' in cfg:
                if not cfg['steps']:
                    problems.append(f'{where}: "steps" is empty')
                parts = ('stack', 'heap', 'tree', 'array', 'grid', 'layout')
                base = {k: cfg[k] for k in parts if k in cfg}
                for s in cfg['steps']:
                    base = dict(base, **{k: s[k] for k in parts if k in s})
                    scenes.append(dict(base))
            else:
                scenes = [cfg]
            for k, sc in enumerate(scenes):
                ids = {o.get('id') for o in sc.get('heap') or [] if isinstance(o, dict)}
                if None in ids:
                    problems.append(f'{where}: a heap object has no "id"')
                for c in _pointers(sc):
                    to = c.get('ptr')
                    if to and not resolves(sc, ids, to):
                        problems.append(f'{where}' + (f' (step {k + 1})' if len(scenes) > 1 else '') + f': pointer to unknown heap object or stack variable {to!r}')
                problems += [f'{where}' + (f' (step {k + 1})' if len(scenes) > 1 else '') + f': {m}' for m in block_problems(sc)]
                if sc.get('layout') != 'memory' and not any(sc.get(p) for p in ('stack', 'heap', 'tree', 'array', 'grid')):
                    problems.append(f'{where}' + (f' (step {k + 1})' if len(scenes) > 1 else '') + ': nothing to draw (no stack, heap, tree, array or grid)')
    return problems
