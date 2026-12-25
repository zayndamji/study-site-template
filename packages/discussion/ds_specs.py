"""Dates, timeline and argument-map specs: validation and the static HTML (so both read without
JavaScript). discussion.js renders the same structure for content added later."""
import html as _html
import re

from ds_cite import KEY_RX, fill

DATE_RX = re.compile(r'^\s*(?P<circa>c\.|ca\.|circa|~)?\s*(?P<sign>-)?(?P<y>\d{1,7})'
                     r'(?:-(?P<m>\d\d)(?:-(?P<d>\d\d))?)?\s*(?P<era>BCE|BC|CE|AD)?\s*$', re.I)


def parse_date(value):
    """{"y": signed year, "m", "d", "circa"} or None. -500, "-500" and "500 BCE" are the same year;
    there is no year 0."""
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        return None
    m = DATE_RX.match(str(value))
    if not m:
        return None
    era = (m.group('era') or '').upper()
    if m.group('sign') and era:
        return None
    y, month, day = int(m.group('y')), int(m.group('m') or 0), int(m.group('d') or 0)
    if y == 0 or (m.group('m') and not 1 <= month <= 12):
        return None
    if m.group('d') and not 1 <= day <= (31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[month - 1]:
        return None
    if m.group('sign') or era in ('BCE', 'BC'):
        y = -y
    return {'y': y, 'm': month, 'd': day, 'circa': bool(m.group('circa'))}


def date_value(d):
    """A number that sorts dates (a year alone sorts before any month of it)."""
    return d['y'] + (d['m'] / 13 if d['m'] else 0) + (d['d'] / 13 / 32 if d['d'] else 0)


def years_between(a, b):
    """Whole years from a to b, by year number; there is no year 0 between 1 BCE and 1 CE."""
    n = b['y'] - a['y']
    return n - 1 if a['y'] < 0 < b['y'] else n


# Inline markup allowed in timeline and argument-map text (same patterns in discussion.js):
# [@key] [@key, 12] [@key; ch. 3] [@one @two] cite, [@@key] cites in the running text,
# [words](url) links, *words* emphasis. A backslash keeps the next of these characters as it is.
INLINE_RX = re.compile(r'\\(?P<lit>[\\*\[\]])'
                       r'|\[(?P<at>@@?)(?P<cite>[^\[\]]+)\]'
                       r'|\[(?P<label>[^\[\]]+)\]\((?P<url>[^()\s]+)\)'
                       r'|(?<![\w*])\*(?=[^\s*])(?P<em>[^*]+?)(?<=[^\s*])\*(?![\w*])')


def safe_url(url):
    """http(s), mailto, #fragment or a relative path; no other scheme."""
    scheme = re.match(r'[A-Za-z][\w+.-]*:', url)
    if scheme:
        return scheme.group(0).lower() in ('http:', 'https:', 'mailto:')
    return not url.startswith(('//', '\\'))


def _cite_tag(at, body):
    body, _, loc = body.partition(';')
    keys, _, page = body.partition(',')
    keys = [k.lstrip('@') for k in keys.split()]
    if not keys or not all(KEY_RX.match(k) for k in keys):
        return None
    attrs = [('data-ref', ' '.join(keys)), ('data-page', page.strip()), ('data-loc', loc.strip()),
             ('data-mode', 'narrative' if at == '@@' else '')]
    return '<a class="ds-cite"' + ''.join(f' {k}="{_html.escape(v)}"' for k, v in attrs if v) + '></a>'


def inline(text, esc):
    """Escaped HTML for one text field of a spec. Citations become empty .ds-cite links that the
    citation pass fills."""
    text = str(text)
    out, at = [], 0
    for m in INLINE_RX.finditer(text):
        g = m.groupdict()
        if g['lit']:
            piece = esc(g['lit'])
        elif g['cite']:
            piece = _cite_tag(g['at'], g['cite'])
        elif g['label']:
            piece = f'<a href="{esc(g["url"])}">{inline(g["label"], esc)}</a>' if safe_url(g['url']) else None
        else:
            piece = f'<em>{inline(g["em"], esc)}</em>'
        if piece is None:
            continue
        out.append(esc(text[at:m.start()]) + piece)
        at = m.end()
    return ''.join(out) + esc(text[at:])


def format_date(d, o, show_ce, circa=False):
    year = str(abs(d['y']))
    if d['y'] < 0:
        year = fill(o.get('eraBce'), {'year': year})
    elif show_ce:
        year = fill(o.get('eraCe'), {'year': year})
    out = year
    if d['m']:
        months = o.get('months') or []
        month = months[d['m'] - 1] if len(months) == 12 else str(d['m'])
        out = fill(o.get('dayFormat' if d['d'] else 'monthFormat'), {'day': d['d'], 'month': month, 'year': year})
    return fill(o.get('circaFormat'), {'date': out}) if circa or d['circa'] else out


def _unknown(obj, known, where):
    return [f'{where}: unknown key "{k}"' for k in obj if k not in known]


def check_timeline(spec):
    if not isinstance(spec, dict):
        return ['the spec is not a JSON object']
    out = _unknown(spec, ('label', 'lanes', 'events', 'filter'), 'timeline')
    lanes = spec.get('lanes', [])
    ids = []
    if not isinstance(lanes, list):
        out.append('"lanes" must be a list')
        lanes = []
    for lane in lanes:
        if not isinstance(lane, dict) or not lane.get('id') or not lane.get('label'):
            out.append('every lane needs "id" and "label"')
        else:
            ids.append(lane['id'])
    events = spec.get('events')
    if not isinstance(events, list) or not events:
        return out + ['"events" must be a non-empty list']
    for i, e in enumerate(events):
        where = f'event {i + 1}'
        if not isinstance(e, dict):
            out.append(f'{where}: must be an object')
            continue
        out += _unknown(e, ('date', 'end', 'approx', 'endApprox', 'dateLabel', 'title', 'text', 'lane'), where)
        if not e.get('title'):
            out.append(f'{where}: no "title"')
        a = parse_date(e.get('date'))
        if not a:
            out.append(f'{where}: bad date {e.get("date")!r}')
        if 'end' in e:
            b = parse_date(e['end'])
            if not b:
                out.append(f'{where}: bad end date {e["end"]!r}')
            elif a and date_value(b) < date_value(a):
                out.append(f'{where}: ends before it starts')
        if ids and e.get('lane') not in ids:
            out.append(f'{where}: lane {e.get("lane")!r} is not one of {", ".join(ids)}')
        elif not ids and e.get('lane'):
            out.append(f'{where}: has a "lane" but the timeline defines no "lanes"')
    return out


def timeline_layout(spec, o):
    """The events in time order with their lane number and date text (same as timelineLayout in JS)."""
    lanes = spec.get('lanes') or []
    index = {lane['id']: i for i, lane in enumerate(lanes)}
    rows = []
    for e in spec['events']:
        a = parse_date(e['date'])
        b = parse_date(e['end']) if 'end' in e else None
        rows.append((date_value(a), e, a, b))
    rows.sort(key=lambda r: r[0])
    show_ce = o.get('showCE') is True or (o.get('showCE') != False and any(r[2]['y'] < 0 for r in rows))
    items = []
    for _, e, a, b in rows:
        label = e.get('dateLabel')
        if not label:
            label = format_date(a, o, show_ce, e.get('approx'))
            if b:
                label = fill(o.get('rangeFormat'), {'from': label, 'to': format_date(b, o, show_ce, e.get('endApprox'))})
        duration = ''
        if b and o.get('timelineDuration'):
            n = years_between(a, b)
            if n >= 1:
                duration = fill(o.get('durationOne' if n == 1 else 'durationMany'), {'n': n})
                # a length measured from an approximate date is approximate too
                if a['circa'] or b['circa'] or e.get('approx') or e.get('endApprox'):
                    duration = fill(o.get('circaFormat'), {'date': duration})
        lane = index.get(e.get('lane'), 0)
        items.append({'title': e['title'], 'text': e.get('text', ''), 'date': label, 'duration': duration,
                      'lane': lane, 'laneLabel': lanes[lane]['label'] if lanes else '', 'span': bool(b),
                      'approx': bool(e.get('approx') or a['circa'])})
    return {'lanes': [lane['label'] for lane in lanes], 'items': items,
            'filter': len(lanes) > 1 and spec.get('filter', o.get('timelineFilter')) is not False
            and bool(spec.get('filter', o.get('timelineFilter')))}


def timeline_html(spec, o, esc):
    t = timeline_layout(spec, o)
    n = max(1, len(t['lanes']))
    stack = ' ds-tl-stack' if n > 3 else ''
    head = ''
    if len(t['lanes']) > 1:
        head = '<div class="ds-tl-lanes" aria-hidden="true"><span></span>' + ''.join(
            f'<span>{esc(x)}</span>' for x in t['lanes']) + '</div>'
    items = []
    for it in t['items']:
        cls = 'ds-ev' + (' ds-span' if it['span'] else '') + (' ds-approx' if it['approx'] else '')
        dur = f'<span class="ds-ev-dur">{esc(it["duration"])}</span>' if it['duration'] else ''
        lane = f'<span class="ds-ev-lane">{esc(it["laneLabel"])}</span>' if it['laneLabel'] else ''
        text = f'<p class="ds-ev-text">{inline(it["text"], esc)}</p>' if it['text'] else ''
        items.append(f'<li class="{cls}" data-lane="{it["lane"]}" style="--lane:{it["lane"] + 2}">'
                     f'<p class="ds-ev-date">{esc(it["date"])}{dur}</p>'
                     f'<div class="ds-ev-card">{lane}<p class="ds-ev-title">{inline(it["title"], esc)}</p>{text}</div></li>')
    label = esc(spec.get('label') or o.get('timelineLabel'))
    return (f'<div class="ds-render ds-tl{stack}" style="--lanes:{n}" data-filter="{"1" if t["filter"] else ""}">{head}'
            f'<ol class="ds-tl-list" aria-label="{label}">{"".join(items)}</ol></div>')


def _roots(spec):
    if isinstance(spec.get('roots'), list):
        return spec['roots']
    return [spec['claim']] if isinstance(spec.get('claim'), dict) else []


def check_argmap(spec, types):
    if not isinstance(spec, dict):
        return ['the spec is not a JSON object']
    out = _unknown(spec, ('label', 'claim', 'roots'), 'argument map')
    roots = _roots(spec)
    if not roots:
        return out + ['needs "claim" (one node) or "roots" (a list of nodes)']

    def visit(node, where):
        if not isinstance(node, dict):
            out.append(f'{where}: must be an object')
            return
        out.extend(_unknown(node, ('type', 'text', 'note', 'source', 'children'), where))
        if node.get('type', 'claim') not in types:
            out.append(f'{where}: unknown type {node.get("type")!r} (known: {", ".join(types)})')
        if not node.get('text'):
            out.append(f'{where}: no "text"')
        kids = node.get('children', [])
        if not isinstance(kids, list):
            out.append(f'{where}: "children" must be a list')
            return
        for i, c in enumerate(kids):
            visit(c, f'{where}.{i + 1}')

    for i, r in enumerate(roots):
        visit(r, f'node {i + 1}')
    return out


def argmap_html(spec, o, esc):
    types = o.get('argumentTypes') or {}

    def node(n):
        kind = n.get('type', 'claim')
        t = types.get(kind) or {}
        kind_cls = re.sub(r'[^\w-]', '', kind)
        line = t.get('line') if t.get('line') in ('solid', 'dashed', 'dotted', 'double') else 'solid'
        mark = f'<span class="ds-am-mark" aria-hidden="true">{esc(t.get("mark"))}</span> ' if t.get('mark') else ''
        rel = f' <span class="ds-am-rel">· {esc(t.get("relation"))}</span>' if t.get('relation') else ''
        out = (f'<li class="ds-am-node ds-am-{kind_cls} ds-line-{line}"><div class="ds-am-card">'
               f'<p class="ds-am-type">{mark}{esc(t.get("label") or kind)}{rel}</p><p class="ds-am-text">{inline(n["text"], esc)}</p>')
        if n.get('note'):
            out += f'<p class="ds-am-note">{inline(n["note"], esc)}</p>'
        if n.get('source'):
            out += f'<p class="ds-am-source">{inline(n["source"], esc)}</p>'
        out += '</div>'
        kids = n.get('children') or []
        if kids:
            summary = fill(o.get('branchOne' if len(kids) == 1 else 'branchMany'), {'n': len(kids)})
            out += f'<details open><summary>{esc(summary)}</summary><ul>{"".join(node(c) for c in kids)}</ul></details>'
        return out + '</li>'

    label = esc(spec.get('label') or o.get('argmapLabel'))
    return f'<div class="ds-render"><ul class="ds-am-tree" aria-label="{label}">{"".join(node(r) for r in _roots(spec))}</ul></div>'
