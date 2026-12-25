"""music-notation build hooks: check every widget's spec and report bars that do not add up.

The compact note syntax is parsed here the same way as in parse.js; keep the two in step
(tests/cases.json is read by both test suites). harmony.py spells roman numerals as theory.js does.
"""
import importlib.util
import json
import pathlib
import re
from html.parser import HTMLParser

_spec = importlib.util.spec_from_file_location('mn_harmony', pathlib.Path(__file__).resolve().parent / 'harmony.py')
harmony = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(harmony)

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

# "!" or "?" after a pitch is an accidental sign, unless a word follows ("!f", "!fermata")
PITCH = re.compile(r'([A-G])(##|bb|#|b|x|n)?(\d)?([!?](?![A-Za-z<>]))?')
ALTER = {None: 0, 'bb': -2, 'b': -1, 'n': 0, '#': 1, '##': 2, 'x': 2}
WORD = re.compile(r'!(fermata|staccato|accent|ppp|pp|mp|mf|fff|ff|fp|sfz|p|f|end|<|>)(?![a-z])')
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
    """One voice → list of bars {'events', 'bar', 'start', and when written 'time' (length), 'key', 'ending'}.

    An event is {'ticks', 'full', 'pitches' [(step, alter, octave)] (empty for a rest), 'tie', 'roman', 'roman2'}.
    """
    s = str(src)
    pos = [0]
    dur = 'q'
    tuplet = None
    slur = 0
    spans = 0
    new_clef = False
    octave = [4]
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
            return None
        m = eat(PITCH)
        if not m:
            fail('expected a note')
        if m.group(3):
            octave[0] = int(m.group(3))
        return ('CDEFGAB'.index(m.group(1)), ALTER[m.group(2)], octave[0])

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
            cur['key'] = m.group(1)
            continue
        m = eat(r'M:(\S+)')
        if m:
            time = time_length(m.group(1))
            cur['time'] = time
            continue
        if eat(r'C:(treble-8|treble|bass|alto|tenor)(?![a-z0-9-])'):
            new_clef = True
            continue
        m = eat(r'\[(\d(?:[,.]\d)*)\.?(?=\s|$)')
        if m:
            if cur['events']:
                fail('an ending starts at the beginning of a bar')
            cur['ending'] = [int(x) for x in re.split('[,.]', m.group(1))]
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
        event = {'pitches': [], 'tie': False, 'roman': None, 'roman2': None}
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
                event['pitches'].append(read_pitch())
                count += 1
            if not count:
                fail('empty chord')
        else:
            event['pitches'].append(read_pitch())
        m = eat(DUR)
        if m:
            dur = m.group(1) + m.group(2)
        elif peek() == '/':
            fail('unknown duration')
        while True:
            c = peek()
            if c in ('~', '*'):
                event['tie'] = event['tie'] or c == '~'
                pos[0] += 1
            elif c == '(':
                slur += 1
                pos[0] += 1
            elif c == ')':
                if not slur:
                    fail('unexpected ")"')
                slur -= 1
                pos[0] += 1
            elif c == '!':
                if not eat(WORD):
                    fail('unknown mark')
            elif s.startswith('&end', pos[0]):
                if not spans:
                    fail('"&end" without a bracket to close')
                spans -= 1
                pos[0] += 4
            else:
                second = s.startswith('$$"', pos[0])
                if not second and not (c and c in '@_$^+&' and s[pos[0] + 1:pos[0] + 2] == '"'):
                    break
                start = pos[0] + (3 if second else 2)
                end = s.find('"', start)
                if end < 0:
                    fail('unclosed text')
                if second:
                    event['roman2'] = s[start:end]
                elif c == '$':
                    event['roman'] = s[start:end]
                elif c == '&':
                    spans += 1
                pos[0] = end + 1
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
        event.update(ticks=ticks, full=full, pitches=[p for p in event['pitches'] if p])
        event['unpitched'] = not event['pitches']
        cur['events'].append(event)
        new_clef = False
    if tuplet:
        fail('unclosed tuplet')
    if slur:
        fail('unclosed slur')
    if spans:
        fail('unclosed bracket (end it with "&end")')
    if new_clef:
        fail('a clef change needs a note after it')
    if cur['events']:
        bars.append(cur)
    return bars


def rhythm_to_music(src):
    """"q e e" → "x/q x/e x/e" (as parse.js rhythm())."""
    pattern = r'("[^"]*"|[KMC]:\S+|\[\d(?:[,.]\d)*\.?|\{\d(?::\d)?)|(^|[\s|;}(])(16|w|h|q|e|s|8|4|2|1)(?![^.~*)(@_$^!+&\s|;}])'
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


def read_score(spec):
    """(spec with rhythm expanded, [[bars of each voice] of each staff], bar lengths or None per bar)."""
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
    lead = staves[0][0]
    for i in range(count):
        if i < len(lead) and 'time' in lead[i]:
            t = lead[i]['time']
        times.append(t)
    return spec, staves, times


def bar_ticks(bar, want):
    return sum(want if e['full'] and want else e['ticks'] for e in bar['events'])


def closes(lead, i):
    """Whether a repeat sign or double barline stands after bar i."""
    if i < 0 or i >= len(lead):
        return False
    return lead[i]['bar'] in (':|', '||', '|]') or bool(i + 1 < len(lead) and lead[i + 1]['start'])


def short_allowed(ticks, i, lead, want):
    """A short bar "pickup": true allows: the first, the last, or half of a bar split at a repeat."""
    if i in (0, len(ticks) - 1):
        return True
    if closes(lead, i) and want in (ticks[i] + ticks[i + 1], ticks[i] + ticks[0]):
        return True
    return closes(lead, i - 1) and ticks[i - 1] + ticks[i] == want


def bar_numbers(spec, lead, times):
    """The printed number of each bar (0 = the pickup), as parse.js barNumbers."""
    numbers, count = [], 0
    for i, want in enumerate(times):
        length = bar_ticks(lead[i], want) if i < len(lead) else 0
        short = bool(spec.get('pickup') and want and length < want)
        half = short and i > 0 and closes(lead, i - 1) and bar_ticks(lead[i - 1], times[i - 1]) + length == want
        if short and i == 0:
            numbers.append(0)
            continue
        if not half:
            count += 1
        numbers.append(count)
    return numbers


def length_problems(spec, staves, times):
    problems = []
    if spec.get('bars') == 'free':
        return problems
    count, lead = len(times), staves[0][0]
    for si, s in enumerate(staves, 1):
        for vi, v in enumerate(s, 1):
            where = 'staff %d voice %d' % (si, vi)
            if len(v) != count:
                problems.append('%s has %d bars, another voice has %d' % (where, len(v), count))
            ticks = [bar_ticks(bar, times[i]) for i, bar in enumerate(v)]
            for i, got in enumerate(ticks):
                want = times[i]
                if not want:
                    continue
                short = got < want and spec.get('pickup') and short_allowed(ticks, i, lead, want)
                if abs(got - want) > 1e-6 and not short:
                    problems.append('bar %d of %s has %s quarter notes, %s expected' % (i + 1, where, quarters(got), quarters(want)))
    return problems


def pitch_name(p):
    return 'CDEFGAB'[p[0]] + {-2: 'bb', -1: 'b', 0: '', 1: '#', 2: '##'}[p[1]] + str(p[2])


def voltas(lead):
    """{bar index: (ending numbers, first bar of it, last bar of it)} as parse.js voltas."""
    out = {}
    for i, bar in enumerate(lead):
        if 'ending' not in bar:
            continue
        end = i
        for j in range(i, len(lead)):
            nxt = lead[j + 1] if j + 1 < len(lead) else None
            if lead[j]['bar'] in (':|', '||', '|]') or (nxt and ('ending' in nxt or nxt['start'])):
                end = j
                break
        for j in range(i, end + 1):
            out[j] = (bar['ending'], j == i, j == end)
    return out


def tie_problems(staves):
    """Ties that do not lead to the same pitch."""
    problems = []
    lead = staves[0][0]
    ends = voltas(lead)
    for si, s in enumerate(staves, 1):
        for vi, v in enumerate(s, 1):
            events = [(e, i) for i, bar in enumerate(v) for e in bar['events']]
            for k, (e, i) in enumerate(events):
                if not e['tie'] or not e['pitches']:
                    continue
                nxt = events[k + 1] if k + 1 < len(events) else None
                if nxt and set(e['pitches']) & set(nxt[0]['pitches']):
                    continue
                if nxt and i in ends and nxt[1] in ends and ends[nxt[1]][1]:
                    continue
                if not nxt and i < len(lead) and lead[i]['bar'] == ':|':
                    continue
                to = ' '.join(pitch_name(p) for p in nxt[0]['pitches']) or 'a rest' if nxt else 'nothing'
                problems.append('staff %d voice %d: the tie on %s in bar %d leads to %s, not the same pitch (pitches are written as they sound: '
                                'repeat the sharp or flat)' % (si, vi, ' '.join(pitch_name(p) for p in e['pitches']), i + 1, to))
    return problems


def ending_problems(lead):
    ends = voltas(lead)
    return ['the ending %s in bar %d has no repeat sign at its end' % (', '.join(map(str, nums)), i + 1)
            for i, (nums, _, last) in sorted(ends.items()) if last and lead[i]['bar'] != ':|' and i + 1 in ends]


def check_score(spec):
    """Problems of a score spec (bars that do not add up, ties and endings that lead nowhere);
    raises SpecError if it cannot be read."""
    spec, staves, times = read_score(spec)
    return length_problems(spec, staves, times) + tie_problems(staves) + ending_problems(staves[0][0])


def roman_problems(spec):
    """Roman numerals that do not fit the notes sounding under them (a warning, not an error)."""
    spec, staves, times = read_score(spec)
    if spec.get('checkRoman') is False:
        return []
    lead = staves[0][0]
    numbers = bar_numbers(spec, lead, times)
    key = spec.get('key') if spec.get('key') not in (None, '', 'none') else None
    out = []
    for i, want in enumerate(times):
        if i < len(lead) and 'key' in lead[i]:
            key = lead[i]['key'] if lead[i]['key'] != 'none' else None
        sounding, labels = [], []
        for s in staves:
            for v in s:
                t = 0
                for e in v[i]['events'] if i < len(v) else []:
                    length = want if e['full'] and want else e['ticks']
                    sounding.append((t, t + length, e['pitches']))
                    for k, field in enumerate(('roman', 'roman2')):
                        if e[field]:
                            labels.append((t, k, e[field]))
                    t += length
        for t, _, text in sorted(labels):
            label = harmony.label(text)
            if not label:
                continue
            key = label['key'] or key
            notes = [p for a, b, ps in sounding if a - 1e-6 <= t < b - 1e-6 for p in ps]
            problem = harmony.mismatch(label, key, notes) if key else None
            if problem:
                where = 'the pickup' if numbers[i] == 0 else 'bar %d' % numbers[i]
                out.append('%s: "%s" %s ("checkRoman": false on the score if this is meant)' % (where, text, problem))
    return out


SCORE_KEYS = ('clef', 'key', 'time', 'tempo', 'music', 'voices', 'staves', 'title', 'caption', 'description', 'names',
              'noteNames', 'counts', 'pickup', 'bars', 'play', 'controls', 'metronome', 'perSystem', 'barNumbers',
              'finalBar', 'a4', 'temperament', 'tonic', 'rhythm', 'syllables', 'checkRoman')
KEYS = {
    'mn-score': SCORE_KEYS, 'mn-rhythm': SCORE_KEYS,
    'mn-keyboard': ('from', 'to', 'labels', 'staff', 'clef', 'readout', 'temperament', 'temperaments', 'tonic', 'a4',
                    'speed', 'sound', 'marked', 'noteNames'),
    'mn-explore': ('kind', 'root', 'type', 'types', 'inversion', 'clef', 'keyboard', 'labels', 'tempo', 'a4', 'noteNames'),
    'mn-fifths': ('key', 'noteNames'),
    'mn-quiz': ('type', 'mode', 'count', 'seed', 'clef', 'clefs', 'range', 'accidentals', 'types', 'inversions',
                'choices', 'answer', 'input', 'time', 'cells', 'tempo', 'noteNames', 'countWords', 'keys'),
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
    kinds = ('note', 'interval', 'triad', 'scale', 'key', 'rhythm', 'roman', 'inversion', 'cadence')
    if kind not in kinds:
        raise SpecError('"type" must be one of %s' % ', '.join(kinds))
    hear = spec.get('mode') == 'hear'
    if spec.get('answer') == 'write' and (kind not in ('note', 'interval', 'triad', 'scale', 'key', 'roman') or hear):
        raise SpecError('"answer": "write" works for note, interval, triad, scale, key and roman questions in "see" mode')
    if spec.get('input') == 'keys' and kind not in ('note', 'interval'):
        raise SpecError('"input": "keys" works for note and interval questions')
    if 'keys' in spec:
        if kind not in ('roman', 'cadence') or not isinstance(spec['keys'], list) or not spec['keys']:
            raise SpecError('"keys" is a non-empty list, for roman and cadence questions')
        for k in spec['keys']:
            parse_key(k)
            if kind == 'cadence' and k not in harmony.CADENCE_KEYS:
                raise SpecError('cadences are written in %s, not in %s' % (', '.join(harmony.CADENCE_KEYS), k))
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
            elif kind == 'roman':
                if not harmony.spellable(t):
                    raise SpecError('unknown roman numeral: %s' % t)
            elif kind == 'cadence':
                if t not in ('authentic', 'half', 'plagal', 'deceptive'):
                    raise SpecError('unknown cadence: %s' % t)
            elif kind == 'inversion':
                check_type('triad', t)
                if hear and t in ('augmented', 'diminished7'):
                    raise SpecError('the positions of a %s chord sound alike: leave it out of an ear exercise' % t)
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
        self._script = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = (a.get('class') or '').split()
        # <template> content is read too: core puts it on the page when a reader answers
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


class _Sources:
    """Finds a widget's spec in the content files, to report the file and line the author wrote."""

    def __init__(self, ctx):
        self.files = {}
        self.sources = {}
        content = getattr(ctx, 'content_dir', None)
        if not content:
            return
        content = pathlib.Path(content)
        for path in sorted(content.rglob('*.html')):
            self.files[path.relative_to(content).as_posix()] = path.read_text(encoding='utf-8', errors='replace')
        for page in getattr(ctx, 'pages', None) or []:
            self.sources[page.get('file')] = page.get('source')

    def locate(self, rel, text, nth):
        """"content/units/01.html: line 12" for the nth occurrence of a spec on built page rel, or None."""
        if not text.strip():
            return None
        own = self.sources.get(rel)
        for name in sorted(self.files, key=lambda f: f != own):
            source, at = self.files[name], -1
            found = []
            while True:
                at = source.find('>' + text + '</script', at + 1)
                if at < 0:
                    break
                found.append(at)
            if found:
                return 'content/%s: line %d' % (name, source.count('\n', 0, found[min(nth, len(found) - 1)]) + 1)
        return None


def check(ctx, opts, outputs):
    problems = []
    sources = _Sources(ctx)
    seen, quiz_ids, scans = {}, {}, {}
    for rel, html in sorted(outputs.items()):
        if rel.endswith('.html') and ('mn-' in html or 'quiz' in html):
            p = _Scan()
            p.feed(html)
            p.close()
            scans[rel] = p
            for q in p.quiz_ids:
                quiz_ids.setdefault(q, rel)
    reported = set()
    for rel, p in scans.items():
        texts = {}
        for w in p.widgets:
            nth = texts.get(w['text'], 0)
            texts[w['text']] = nth + 1
            place = sources.locate(rel, w['text'], nth)
            if place:
                where = '%s: %s' % (place, w['cls'])
            else:
                # not written in a content file: name the built page and quote the spec
                quote = ' '.join(w['text'].split())[:50]
                where = '%s: %s%s' % (rel, w['cls'], ' (%s)' % quote if quote else '')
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
                found = ['%s: %s' % (where, x) for x in check_widget(w['cls'], spec)]
                if w['cls'] in ('mn-score', 'mn-rhythm') and opts.get('checkRoman', True) and ctx is not None:
                    for x in roman_problems(spec):
                        if (where, x) not in reported:
                            reported.add((where, x))
                            ctx.warn('music-notation: %s: %s' % (where, x))
                problems += found
            except SpecError as e:
                problems.append('%s: %s' % (where, e))
            except (TypeError, AttributeError) as e:
                problems.append('%s: a value in the spec has the wrong type (%s)' % (where, e))
    # a summary sheet appears twice (its page and the all-sheets page): report each problem once
    return list(dict.fromkeys(problems))
