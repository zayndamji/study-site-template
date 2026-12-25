"""music-notation build hooks: check every widget's spec and report bars that do not add up.

The compact note syntax is parsed here the same way as in parse.js; keep the two in step.
"""
import json
import re
from html.parser import HTMLParser

WHOLE = 40320
BASE = {'w': WHOLE, 'h': WHOLE // 2, 'q': WHOLE // 4, 'e': WHOLE // 8, 's': WHOLE // 16}
ALIAS = {'1': 'w', '2': 'h', '4': 'q', '8': 'e', '16': 's'}
TUPLET = {2: 3, 3: 2, 4: 3, 5: 4, 6: 4, 7: 4, 9: 8}
CLEFS = ('treble', 'bass', 'alto', 'tenor', 'treble-8', 'none')
BY_FIFTHS = 'Fb Cb Gb Db Ab Eb Bb F C G D A E B F# C# G# D# A# E# B#'.split()
MODE_SHIFT = {'major': 0, 'ionian': 0, 'dorian': -2, 'phrygian': -4, 'lydian': 1, 'mixolydian': -1,
              'minor': -3, 'aeolian': -3, 'locrian': -5}
CHORDS = ('major', 'minor', 'diminished', 'augmented', 'major7', 'dominant7', 'minor7',
          'half-diminished7', 'diminished7', 'minor-major7')
SCALES = ('major', 'natural-minor', 'harmonic-minor', 'melodic-minor', 'ionian', 'dorian', 'phrygian', 'lydian',
          'mixolydian', 'aeolian', 'locrian', 'major-pentatonic', 'minor-pentatonic', 'blues', 'whole-tone', 'chromatic')

PITCH = re.compile(r'([A-G])(##|bb|#|b|x|n)?(\d)?([!?])?')
DUR = re.compile(r'/(16|w|h|q|e|s|1|2|4|8)(\.{0,2})')
INTERVAL = re.compile(r'(P|M|m|A{1,2}|d{1,2})([1-9]|1[0-3])$')


class SpecError(Exception):
    pass


def parse_key(s):
    if s in (None, '', 'none'):
        return
    m = re.match(r'^([A-G][#b]?)\s*(m|major|ionian|dorian|phrygian|lydian|mixolydian|minor|aeolian|locrian)?$', str(s).strip())
    if not m:
        raise SpecError('unknown key: %s' % s)
    mode = {None: 'major', 'm': 'minor'}.get(m.group(2), m.group(2))
    if m.group(1) not in BY_FIFTHS or not -7 <= BY_FIFTHS.index(m.group(1)) - 8 + MODE_SHIFT[mode] <= 7:
        raise SpecError('key needs more than seven sharps or flats: %s' % s)


def time_length(s):
    """Length of a bar in ticks, or None for no metre."""
    if s in (None, '', 'none'):
        return None
    text = str(s).strip()
    text = {'C': '4/4', 'common': '4/4', 'cut': '2/2', 'C|': '2/2'}.get(text, text)
    m = re.match(r'^(\d+(?:\+\d+)*)/(1|2|4|8|16)$', text)
    num = sum(int(p) for p in m.group(1).split('+')) if m else 0
    if not num or num > 32:
        raise SpecError('unknown time signature: %s' % s)
    return num * WHOLE // int(m.group(2))


def parse_voice(src, time=None):
    """One voice → list of bars {'ticks', 'bar', 'start', 'time'(length, only when changed), 'full'}."""
    s = str(src)
    pos = [0]
    dur = 'q'
    tuplet = None
    slur = 0
    bars = []

    def new_bar():
        return {'events': [], 'bar': '|', 'start': False}

    cur = new_bar()

    def fail(msg):
        raise SpecError('%s near "%s"' % (msg, s[pos[0]:pos[0] + 16]))

    def eat(pattern):
        m = re.compile(pattern).match(s, pos[0])
        if m:
            pos[0] = m.end()
        return m

    def peek():
        return s[pos[0]] if pos[0] < len(s) else ''

    def read_pitch():
        if peek() == 'x' and not re.match(r'x\d', s[pos[0]:]):
            pos[0] += 1
            return
        if not eat(PITCH):
            fail('expected a note')

    while pos[0] < len(s):
        if eat(r'\s+'):
            continue
        m = eat(r':\|:|:\||\|:|\|\||\|\]|\|')
        if m:
            if tuplet:
                fail('a tuplet cannot cross a barline')
            k = m.group(0)
            if k == '|:':
                if cur['events']:
                    bars.append(cur)
                    cur = new_bar()
                cur['start'] = True
                continue
            if not cur['events']:
                if bars:
                    if k != '|':
                        bars[-1]['bar'] = ':|' if k == ':|:' else k
                    if k == ':|:':
                        cur['start'] = True
                continue
            cur['bar'] = ':|' if k == ':|:' else k
            bars.append(cur)
            cur = new_bar()
            if k == ':|:':
                cur['start'] = True
            continue
        m = eat(r'K:([A-G][#b]?(?:m(?![a-z])|[a-z]+)?|none)')
        if m:
            parse_key(m.group(1))
            continue
        m = eat(r'M:(\S+)')
        if m:
            time = time_length(m.group(1))
            cur['time'] = time
            continue
        m = eat(r'\{(\d)(?::(\d))?')
        if m:
            if tuplet:
                fail('tuplets cannot be nested')
            num = int(m.group(1))
            den = int(m.group(2)) if m.group(2) else TUPLET.get(num)
            if not den or num < 2:
                fail('unknown tuplet')
            tuplet = (num, den)
            continue
        if peek() == '}':
            if not tuplet:
                fail('unexpected "}"')
            tuplet = None
            pos[0] += 1
            continue
        if peek() == ';':
            pos[0] += 1
            continue
        full = False
        while peek() == '(':
            slur += 1
            pos[0] += 1
        if peek() == 'r':
            pos[0] += 1
        elif peek() == 'R':
            full = True
            pos[0] += 1
        elif peek() == '[':
            pos[0] += 1
            count = 0
            while True:
                eat(r'\s+')
                if peek() == ']':
                    pos[0] += 1
                    break
                if pos[0] >= len(s):
                    fail('unclosed chord')
                read_pitch()
                count += 1
            if not count:
                fail('empty chord')
        else:
            read_pitch()
        m = eat(DUR)
        if m:
            dur = m.group(1) + m.group(2)
        elif peek() == '/':
            fail('unknown duration')
        while True:
            c = peek()
            if c in ('~', '*'):
                pos[0] += 1
            elif c == '(':
                slur += 1
                pos[0] += 1
            elif c == ')':
                if not slur:
                    fail('unexpected ")"')
                slur -= 1
                pos[0] += 1
            elif c in ('@', '_', '$', '^') and s[pos[0] + 1:pos[0] + 2] == '"':
                end = s.find('"', pos[0] + 2)
                if end < 0:
                    fail('unclosed text')
                pos[0] = end + 1
            else:
                break
        if peek() and not re.match(r'[\s|:}{;]', peek()):
            fail('unexpected "%s"' % peek())
        base = dur.rstrip('.')
        dots = len(dur) - len(base)
        ticks = BASE[ALIAS.get(base, base)]
        if dots:
            ticks = ticks * (3 if dots == 1 else 7) // (2 if dots == 1 else 4)
        if tuplet:
            ticks = ticks * tuplet[1] / tuplet[0]
        if full:
            ticks = time or WHOLE
        cur['events'].append({'ticks': ticks, 'full': full})
    if tuplet:
        fail('unclosed tuplet')
    if slur:
        fail('unclosed slur')
    if cur['events']:
        bars.append(cur)
    return bars


def rhythm_to_music(src):
    """"q e e" → "x/q x/e x/e" (as parse.js rhythm())."""
    pattern = r'("[^"]*"|[KM]:\S+|\{\d(?::\d)?)|(^|[\s|;}(])(16|w|h|q|e|s|8|4|2|1)(?![^.~*)(@_$^\s|;}])'
    return re.sub(pattern, lambda m: m.group(1) if m.group(1) else m.group(2) + 'x/' + m.group(3), str(src))


def parse_text(src):
    """The plain-text form ("key: G" header lines, then note lines) → a spec."""
    spec, staves, staff, clef = {}, [], None, None
    for line in src.split('\n'):
        m = re.match(r'^\s*([a-z]+)\s*:(?![|\S])\s*(.*)$', line)
        if m and m.group(1) in ('clef', 'key', 'time', 'tempo', 'pickup', 'title', 'bars', 'description'):
            key, value = m.group(1), m.group(2).strip()
            if key == 'clef':
                clef, staff = value, None
                continue
            if key == 'tempo':
                try:
                    value = float(value)
                except ValueError:
                    raise SpecError('tempo must be a number')
            elif key == 'pickup':
                value = value == 'true'
            spec[key] = value
            continue
        if not line.strip():
            continue
        if staff is None:
            staff = {'clef': clef or 'treble', 'music': ''}
            staves.append(staff)
        staff['music'] += line.strip() + ' '
    if len(staves) == 1:
        spec.update(music=staves[0]['music'].strip(), clef=staves[0]['clef'])
    else:
        spec['staves'] = staves
    return spec


def quarters(ticks):
    return ('%.3f' % (ticks / (WHOLE / 4))).rstrip('0').rstrip('.')


def check_score(spec):
    """Problems of a score spec (bars that do not add up); raises SpecError if it cannot be read."""
    if 'rhythm' in spec:
        if not isinstance(spec['rhythm'], str):
            raise SpecError('"rhythm" must be a string')
        spec = dict(spec, music=rhythm_to_music(spec['rhythm']), clef=spec.get('clef', 'none'))
    raw = spec.get('staves', [spec])
    if not isinstance(raw, list) or not raw or not all(isinstance(x, dict) for x in raw):
        raise SpecError('"staves" must be a non-empty list')
    parse_key(spec.get('key'))
    start = time_length(spec.get('time'))
    staves = []
    for n, st in enumerate(raw, 1):
        if 'staves' in spec:
            unknown(st, ('clef', 'music', 'voices'), 'staff %d' % n)
        if st.get('clef', 'treble') not in CLEFS:
            raise SpecError('unknown clef: %s' % st.get('clef'))
        voices = st.get('voices', [st.get('music')])
        if not isinstance(voices, list) or not 1 <= len(voices) <= 2:
            raise SpecError('"voices" must hold one or two strings')
        parsed = []
        for k, v in enumerate(voices, 1):
            if not isinstance(v, str):
                raise SpecError('staff %d needs a "music" string' % n)
            try:
                parsed.append(parse_voice(v, start))
            except SpecError as e:
                raise SpecError('staff %d voice %d: %s' % (n, k, e))
        staves.append(parsed)
    count = max(len(v) for s in staves for v in s)
    if not count:
        raise SpecError('there are no notes')
    times, t = [], start
    for i in range(count):
        lead = staves[0][0]
        if i < len(lead) and 'time' in lead[i]:
            t = lead[i]['time']
        times.append(t)
    problems = []
    if spec.get('bars') == 'free':
        return problems
    for si, s in enumerate(staves, 1):
        for vi, v in enumerate(s, 1):
            where = 'staff %d voice %d' % (si, vi)
            if len(v) != count:
                problems.append('%s has %d bars, another voice has %d' % (where, len(v), count))
            for i, bar in enumerate(v):
                want = times[i]
                if not want:
                    continue
                got = sum(want if e['full'] else e['ticks'] for e in bar['events'])
                short = got < want and spec.get('pickup') and i in (0, len(v) - 1)
                if abs(got - want) > 1e-6 and not short:
                    problems.append('bar %d of %s has %s quarter notes, %s expected' % (i + 1, where, quarters(got), quarters(want)))
    return problems


SCORE_KEYS = ('clef', 'key', 'time', 'tempo', 'music', 'voices', 'staves', 'title', 'caption', 'description', 'names',
              'noteNames', 'counts', 'pickup', 'bars', 'play', 'controls', 'metronome', 'perSystem', 'barNumbers',
              'finalBar', 'a4', 'temperament', 'tonic', 'rhythm', 'syllables')
KEYS = {
    'mn-score': SCORE_KEYS, 'mn-rhythm': SCORE_KEYS,
    'mn-keyboard': ('from', 'to', 'labels', 'staff', 'clef', 'readout', 'temperament', 'temperaments', 'tonic', 'a4',
                    'speed', 'sound', 'marked', 'noteNames'),
    'mn-explore': ('kind', 'root', 'type', 'types', 'inversion', 'clef', 'keyboard', 'labels', 'tempo', 'a4', 'noteNames'),
    'mn-fifths': ('key', 'noteNames'),
    'mn-quiz': ('type', 'mode', 'count', 'seed', 'clef', 'clefs', 'range', 'accidentals', 'types', 'inversions',
                'choices', 'answer', 'input', 'time', 'cells', 'tempo', 'noteNames', 'countWords'),
}
CHOICES = {'noteNames': ('letter', 'german', 'solfege'), 'temperament': ('equal', 'just', 'pythagorean'),
           'labels': ('none', 'c', 'all'), 'mode': ('see', 'hear'), 'answer': ('choices', 'write'), 'input': ('staff', 'keys')}


def unknown(spec, allowed, where):
    extra = sorted(set(spec) - set(allowed))
    if extra:
        raise SpecError('%s: unknown key(s) %s' % (where, ', '.join('"%s"' % k for k in extra)))


def pitch_value(text):
    m = PITCH.fullmatch(str(text))
    if not m or m.group(4):
        raise SpecError('not a pitch: %s' % text)
    return int(m.group(3) or 4) * 7 + 'CDEFGAB'.index(m.group(1))


def check_type(kind, value):
    if kind == 'interval':
        ok = bool(INTERVAL.match(str(value)))
        if ok:
            q, n = INTERVAL.match(str(value)).groups()
            perfect = (int(n) - 1) % 7 in (0, 3, 4)
            ok = not (q == 'P' and not perfect or q in 'Mm' and perfect)
    elif kind in ('triad', 'chord'):
        ok = value in CHORDS
    else:
        ok = value in SCALES
    if not ok:
        raise SpecError('unknown %s: %s' % (kind, value))


def check_widget(cls, spec):
    """Problems for one widget spec; raises SpecError when it cannot be used."""
    unknown(spec, KEYS[cls], cls)
    for k, allowed in CHOICES.items():
        if k in spec and spec[k] not in allowed:
            raise SpecError('"%s" must be one of %s' % (k, ', '.join(allowed)))
    for k in ('clef',):
        if k in spec and spec[k] not in CLEFS + (('auto',) if cls == 'mn-keyboard' else ()):
            raise SpecError('unknown clef: %s' % spec[k])
    if cls in ('mn-score', 'mn-rhythm'):
        if cls == 'mn-rhythm':
            spec = dict(spec, time=spec.get('time', '4/4'))
        return check_score(spec)
    if cls == 'mn-keyboard':
        lo, hi = pitch_value(spec.get('from', 'C4')), pitch_value(spec.get('to', 'B5'))
        if hi <= lo:
            raise SpecError('"to" must be above "from"')
        for p in spec.get('marked', []):
            pitch_value(p)
        for r in spec.get('readout', []):
            if r not in ('note', 'frequency', 'wavelength'):
                raise SpecError('unknown readout: %s' % r)
    elif cls == 'mn-explore':
        kind = spec.get('kind', 'interval')
        if kind not in ('interval', 'chord', 'scale'):
            raise SpecError('"kind" must be interval, chord or scale')
        pitch_value(spec.get('root', 'C4'))
        for t in spec.get('types', []) + ([spec['type']] if 'type' in spec else []):
            check_type(kind, t)
    elif cls == 'mn-fifths':
        parse_key(spec.get('key'))
    else:
        check_quiz(spec)
    return []


def check_quiz(spec):
    kind = spec.get('type')
    if kind not in ('note', 'interval', 'triad', 'scale', 'key', 'rhythm'):
        raise SpecError('"type" must be note, interval, triad, scale, key or rhythm')
    if spec.get('answer') == 'write' and (kind not in ('note', 'interval') or spec.get('mode') == 'hear'):
        raise SpecError('"answer": "write" works for "note" and "interval" questions in "see" mode')
    for c in spec.get('clefs', []):
        if c not in CLEFS[:-1]:
            raise SpecError('unknown clef: %s' % c)
    for k in ('count', 'seed', 'choices'):
        if k in spec and (not isinstance(spec[k], int) or spec[k] < 1):
            raise SpecError('"%s" must be a positive whole number' % k)
    if 'range' in spec:
        r = spec['range']
        if not isinstance(r, list) or len(r) != 2 or pitch_value(r[0]) > pitch_value(r[1]):
            raise SpecError('"range" must be two pitches, low then high')
    if 'types' in spec:
        if not isinstance(spec['types'], list) or len(set(map(str, spec['types']))) < 2:
            raise SpecError('"types" needs at least two entries')
        for t in spec['types']:
            if kind == 'key':
                parse_key(t)
            else:
                check_type(kind, t)
    if kind == 'rhythm':
        length = time_length(spec.get('time', '4/4'))
        if not length:
            raise SpecError('a rhythm exercise needs a time signature')
        for cell in spec.get('cells', []):
            bars = parse_voice(rhythm_to_music(cell))
            if len(bars) != 1 or sum(e['ticks'] for e in bars[0]['events']) > length:
                raise SpecError('rhythm cell "%s" is longer than a bar' % cell)


class _Scan(HTMLParser):
    """Collect the music widgets (class, id, line, script type and text) and core quiz ids."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.widgets = []
        self.quiz_ids = []
        self._stack = []        # [widget, div depth inside it]
        self._template = 0
        self._script = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = (a.get('class') or '').split()
        if tag == 'template':
            self._template += 1
        if self._template:
            return
        if tag == 'div':
            if 'quiz' in cls and 'widget' in cls and a.get('data-id'):
                self.quiz_ids.append(a['data-id'])
            mine = [c for c in cls if c in KEYS]
            if mine:
                w = {'cls': mine[0], 'id': a.get('data-id'), 'line': self.getpos()[0], 'type': None, 'text': ''}
                self.widgets.append(w)
                self._stack.append([w, 0])
            elif self._stack:
                self._stack[-1][1] += 1
        elif tag == 'script' and self._stack and a.get('type') in ('application/json', 'text/plain'):
            w = self._stack[-1][0]
            if w['type'] is None:
                w['type'] = a['type']
                self._script = w

    def handle_endtag(self, tag):
        if tag == 'template':
            self._template = max(0, self._template - 1)
        if self._template:
            return
        if tag == 'script':
            self._script = None
        if tag == 'div' and self._stack:
            if self._stack[-1][1] == 0:
                self._stack.pop()
            else:
                self._stack[-1][1] -= 1

    def handle_data(self, data):
        if self._script is not None:
            self._script['text'] += data


def check(ctx, opts, outputs):
    problems = []
    seen, quiz_ids, scans = {}, {}, {}
    for rel, html in sorted(outputs.items()):
        if rel.endswith('.html') and ('mn-' in html or 'quiz' in html):
            p = _Scan()
            p.feed(html)
            p.close()
            scans[rel] = p
            for q in p.quiz_ids:
                quiz_ids.setdefault(q, rel)
    for rel, p in scans.items():
        for w in p.widgets:
            where = '%s: line %d: %s' % (rel, w['line'], w['cls'])
            if w['cls'] == 'mn-quiz':
                if not w['id']:
                    problems.append(where + ' without data-id (answers cannot be saved)')
                elif w['id'] in seen:
                    problems.append('%s id "%s" also used in %s' % (where, w['id'], seen[w['id']]))
                else:
                    seen[w['id']] = rel
                    if w['id'] in quiz_ids:
                        problems.append('%s id "%s" is also a quiz id in %s (both report quiz:answer)' % (where, w['id'], quiz_ids[w['id']]))
            try:
                if w['type'] is None:
                    if w['cls'] in ('mn-score', 'mn-rhythm', 'mn-quiz'):
                        raise SpecError('no spec (<script type="application/json"> directly inside)')
                    spec = {}
                elif w['type'] == 'text/plain':
                    spec = parse_text(w['text'])
                else:
                    try:
                        spec = json.loads(w['text'])
                    except ValueError as e:
                        raise SpecError('invalid JSON (%s)' % e)
                    if not isinstance(spec, dict):
                        raise SpecError('the spec must be a JSON object')
                problems += ['%s: %s' % (where, x) for x in check_widget(w['cls'], spec)]
            except SpecError as e:
                problems.append('%s: %s' % (where, e))
            except (TypeError, AttributeError) as e:
                problems.append('%s: a value in the spec has the wrong type (%s)' % (where, e))
    return problems
