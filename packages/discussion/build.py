"""discussion build hooks: render citations, footnotes and reference lists, number passage lines and
place their notes, pre-render timelines and argument maps, and check all of it."""
import json
import re

from ds_cite import (Citer, footnotes, load_references, reference_list, rewrite_cites, sort_key,
                     entry_html, fill, year_suffixes)
from ds_html import apply, parse, start_tag, text_of
from ds_specs import argmap_html, check_argmap, check_timeline, timeline_html

MARK_REFS = 'references'
MARK_NOTES = 'footnotes'
_WIDGETS = (('ds-timeline', 'timeline'), ('ds-argmap', 'argument map'))


def configure(ctx, opts):
    ctx._ds = {'problems': [], 'cited': {}, 'used': set()}
    refs, problems = {}, []
    path = ctx.site_dir / ctx.config['build']['contentDir'] / opts['referencesFile'] if opts['referencesFile'] else None
    if path and path.exists():
        refs, problems = load_references(path.read_text(encoding='utf-8'))
    ctx._ds['refs'] = refs
    ctx._ds['file'] = opts['referencesFile']
    ctx._ds['problems'] += [f'{opts["referencesFile"]}: {p}' for p in problems]
    presets = opts.get('stylePresets') or {}
    preset = presets.get(opts['citationStyle'])
    if not isinstance(preset, dict):
        ctx._ds['problems'].append(f'site.json: discussion citationStyle "{opts["citationStyle"]}" is not one of '
                                   f'{", ".join(presets)}')
        preset = presets.get('numbered') or {}
    ctx._ds['preset'] = preset


def _problem(ctx, where, msg):
    ctx._ds['problems'].append(f'{where}: discussion: {msg}')
    ctx.warn(f'{where}: discussion: {msg}')


# --------------------------------------------------------------------------- passages
def passage_edits(src, node, index, opts, esc, problems):
    """Edits that number the units of one .ds-passage and move each note after the unit it is about."""
    cols = [c for c in node.children if c.has('ds-col')]
    if not cols:
        problems.append('.ds-passage without a .ds-col')
        return []
    edits = []
    notes = {}           # key -> note node
    by_line = []         # notes addressed to a line number
    for n in node.walk():
        if n.has('ds-note'):
            key = n.attrs.get('data-note')
            if key:
                if key in notes:
                    problems.append(f'two notes with data-note="{key}" in one passage')
                notes[key] = n
            elif n.attrs.get('data-line'):
                by_line.append(n)
            else:
                problems.append('.ds-note without data-note or data-line')
    verse = node.attrs.get('data-kind') == 'verse'
    try:
        every = int(node.attrs.get('data-every') or opts['verseEvery' if verse else 'proseEvery'])
        first = int(node.attrs.get('data-start') or 1)
    except ValueError:
        problems.append('data-every and data-start must be whole numbers')
        every, first = 0, 1
    units = []           # per column: [(number, node, [targets])]
    for ci, col in enumerate(cols):
        rows = [u for u in col.children if not (u.has('ds-nonum') or u.has('ds-note') or u.tag == 'script')]
        units.append([(first + i, u, []) for i, u in enumerate(rows)])
    used = set()
    for ci, col in enumerate(units):
        for num, unit, targets in col:
            for a in unit.walk():
                if a.has('ds-anchor'):
                    key = a.attrs.get('data-note') or ''
                    if key not in notes:
                        problems.append(f'annotation target missing: no .ds-note with data-note="{key}"')
                    elif key in used:
                        problems.append(f'two anchors for the note "{key}"')
                    else:
                        used.add(key)
                        targets.append((a, notes[key]))
    for key in notes:
        if key not in used:
            problems.append(f'note "{key}" has no .ds-anchor with that data-note')
    for n in by_line:
        line, col = n.attrs.get('data-line', ''), n.attrs.get('data-col', '1')
        found = None
        if col.isdigit() and 1 <= int(col) <= len(units):
            found = next((t for num, _, t in units[int(col) - 1] if str(num) == line), None)
        if found is None:
            problems.append(f'annotation target missing: note for line {line} (column {col}) has no such line')
        else:
            found.append((None, n))
    count = 0
    unit_label = opts['lineLabel' if verse else 'paragraphLabel']
    for row in range(max((len(c) for c in units), default=0)):
        for ci, col in enumerate(units):
            if row >= len(col):
                continue
            num, unit, targets = col[row]
            attrs = dict(unit.attrs)
            attrs['class'] = ' '.join(unit.classes + ['ds-unit'])
            attrs['data-n'] = num
            if every > 0 and num % every == 0:
                attrs['data-show'] = ''
            attrs['style'] = f'--r:{2 * row + 1};--c:{ci + 1};' + unit.attrs.get('style', '')
            edits.append((unit.start, unit.open_end, start_tag(unit.tag, attrs)))
            boxes = []
            for anchor, note in targets:
                count += 1
                nid = f'dsn-{index}-{count}'
                if anchor is not None:
                    a = dict(anchor.attrs)
                    a.update({'href': '#' + nid})
                    edits.append((anchor.start, anchor.open_end, start_tag('a', a)))
                    edits.append((anchor.close_start, anchor.end, f'<sup class="ds-mk">{count}</sup></a>'))
                else:
                    label = esc(fill(opts['lineNoteLabel'], {'n': count, 'line': fill(unit_label, {'n': num})}))
                    mark = f'<a class="ds-anchor ds-anchor-line" href="#{nid}" aria-label="{label}"><sup class="ds-mk">{count}</sup></a>'
                    edits.append((unit.close_start, unit.close_start, mark))
                head = f'<span class="ds-note-n">{count}</span> <span class="ds-note-where">{esc(fill(unit_label, {"n": num}))}</span>'
                # "auto": a note in another language than its column must not inherit the column's direction
                lang = f' dir="{esc(note.attrs.get("dir") or "auto")}"'
                if 'lang' in note.attrs:
                    lang += f' lang="{esc(note.attrs["lang"])}"'
                boxes.append(f'<div class="ds-note" id="{nid}" role="note"{lang}><p class="ds-note-head">{head}</p>{note.inner(src).strip()}</div>')
            if boxes:
                edits.append((unit.end, unit.end, f'<div class="ds-notewrap" style="--r:{2 * row + 2};--c:{ci + 1}">{"".join(boxes)}</div>'))
    # remove the notes from where the author wrote them
    holders = [c for c in node.children if c.has('ds-notes')]
    for h in holders:
        edits.append((h.start, h.end, ''))
    for n in list(notes.values()) + by_line:
        if not n.inside('ds-notes'):
            edits.append((n.start, n.end, ''))
    attrs = dict(node.attrs)
    classes = node.classes + ['ds-numbered-done', 'ds-cols-' + str(len(cols))]
    if opts['notePlacement'] == 'margin' and len(cols) == 1:
        classes.append('ds-margin')
    attrs['class'] = ' '.join(classes)
    edits.append((node.start, node.open_end, start_tag(node.tag, attrs)))
    return edits


# --------------------------------------------------------------------------- timelines, maps, tables
def _spec_of(src, node):
    script = next((c for c in node.children if c.tag == 'script' and c.attrs.get('type') == 'application/json'), None)
    if script is None:
        return None, None, 'no <script type="application/json"> spec'
    try:
        return script, json.loads(script.inner(src)), None
    except ValueError as e:
        return script, None, f'spec is not valid JSON ({e})'


def layout_page(src, opts, esc):
    """Passages, timelines, argument maps and positions tables. -> (html, problems)"""
    root, _ = parse(src)
    edits, problems = [], []
    passages = 0
    for n in root.walk():
        if n.has('ds-passage') and not n.has('ds-numbered-done'):
            passages += 1
            edits += passage_edits(src, n, passages, opts, esc, problems)
        for cls, name in _WIDGETS:
            if not n.has(cls) or any(c.has('ds-render') for c in n.children):
                continue
            script, spec, err = _spec_of(src, n)
            errs = [err] if err else (check_timeline(spec) if cls == 'ds-timeline'
                                      else check_argmap(spec, list(opts['argumentTypes'])))
            problems += [f'{name}: {e}' for e in errs]
            # unknown keys are reported but do not stop the drawing
            if not [e for e in errs if 'unknown key' not in e]:
                html = timeline_html(spec, opts, esc) if cls == 'ds-timeline' else argmap_html(spec, opts, esc)
                edits.append((script.end, script.end, html))
        if n.has('ds-positions'):
            caption = next((c for c in n.walk() if c.tag == 'caption'), None)
            attrs = dict(n.attrs)
            attrs.setdefault('tabindex', '0')
            attrs.setdefault('role', 'region')
            attrs.setdefault('aria-label', (text_of(caption.inner(src)) if caption else '') or opts['tableLabel'])
            edits.append((n.start, n.open_end, start_tag(n.tag, attrs)))
    return apply(src, edits), problems


# --------------------------------------------------------------------------- page hook
def _marker(src, name):
    _, comments = parse(src)
    return [(a, b) for a, b, text in comments if text.strip() == name]


def content(ctx, opts, page, html):
    ds = ctx._ds
    where = page.get('source') or page.get('file')
    preset, refs = ds['preset'], ds['refs']
    has_list = opts['appendReferences'] or bool(_marker(html, MARK_REFS))
    href = '' if has_list else (opts['bibliographyPage'] or None)
    citer = Citer(refs, preset, opts, ctx.esc)
    html, problems = rewrite_cites(html, citer, href)
    html, notes, more = footnotes(html, opts, ctx.esc)
    problems += more
    link = ''
    if opts['bibliographyPage'] and opts['bibliographyLink']:
        link = f'<p class="ds-allrefs"><a href="{ctx.esc(opts["bibliographyPage"])}">{ctx.esc(opts["bibliographyLink"])}</a></p>'
    listing = reference_list(refs, citer.order, preset, opts, ctx.esc, citer.suffix, opts['referencesHeading'], link)
    for name, block, append in ((MARK_NOTES, notes, True), (MARK_REFS, listing, opts['appendReferences'])):
        spots = _marker(html, name)
        if spots:
            html = html[:spots[0][0]] + block + html[spots[0][1]:]
        elif block and append:
            html += f'<section class="ds-end">{block}</section>\n'
    ds['used'].update(citer.order)
    for k in citer.order:
        ds['cited'].setdefault(k, []).append(page)
    html, more = layout_page(html, opts, ctx.esc)
    problems += more
    if opts['exportAll'] and re.search(r'class="[^"]*(?<![\w-])ds-prompt(?![\w-])', html) and 'ds-export' not in html:
        html += '<div class="ds-export"></div>\n'
    for p in problems:
        _problem(ctx, where, p)
    return html


def extra_pages(ctx, opts):
    name = opts['bibliographyPage']
    ds = ctx._ds
    if not name or not ds['refs']:
        return []
    refs, preset, esc = ds['refs'], ds['preset'], ctx.esc
    suffix = year_suffixes(refs, opts) if preset.get('yearSuffix') else {}
    items = []
    for k in sorted(refs, key=lambda k: sort_key(refs[k])):
        cited = ''
        pages = ds['cited'].get(k)
        if pages and opts['citedOnLabel']:
            links = ', '.join(f'<a href="{esc(p["href"])}">{esc(p["label"])}</a>' for p in pages)
            cited = f' <span class="ds-citedon">{esc(opts["citedOnLabel"])} {links}</span>'
        items.append(f'<li id="dsref-{esc(k)}">{entry_html(k, refs[k], preset, opts, esc, suffix.get(k, ""))}{cited}</li>')
    main = (f'<header class="page-head"><h1>{esc(opts["bibliographyTitle"])}</h1></header>\n'
            f'<div class="ds-references"><ul class="ds-reflist">{"".join(items)}</ul></div>')
    title = f'{opts["bibliographyTitle"]} · {ctx.config["site"]["title"]}'
    return [(name, ctx.render_document(title=title, main=main, kind='bibliography', page_id='bibliography', rail=False))]


def check(ctx, opts, outputs):
    problems = list(ctx._ds['problems'])
    seen = {}
    for rel, html in sorted(outputs.items()):
        if not rel.endswith('.html') or 'ds-prompt' not in html:
            continue
        root, _ = parse(html)
        for n in root.walk():
            if not n.has('ds-prompt'):
                continue
            did = n.attrs.get('data-id')
            if not did:
                problems.append(f'{rel}: discussion: .ds-prompt without data-id (the response cannot be saved)')
            elif did in seen:
                problems.append(f'{rel}: discussion: prompt data-id "{did}" also used in {seen[did]}')
            else:
                seen[did] = rel
    if opts['reportUnused']:
        problems += [f'{ctx._ds["file"]}: discussion: reference "{k}" is never cited'
                     for k in ctx._ds['refs'] if k not in ctx._ds['used']]
    return problems
