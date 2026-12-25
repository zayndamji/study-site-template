"""Roman numerals for the check, spelled as theory.js spells them (tests/cases.json keeps the two in step)."""
import re

SEMI = (0, 2, 4, 5, 7, 9, 11)
NUMERALS = ('i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii')
# figures → (a seventh chord, inversion)
INVERSIONS = {'': (False, 0), '5': (False, 0), '53': (False, 0), '6': (False, 1), '63': (False, 1), '64': (False, 2),
              '7': (True, 0), '65': (True, 1), '43': (True, 2), '42': (True, 3), '2': (True, 3)}
# chord quality → (letter steps, semitones) above the root
CHORDS = {
    'major': ((0, 0), (2, 4), (4, 7)), 'minor': ((0, 0), (2, 3), (4, 7)), 'diminished': ((0, 0), (2, 3), (4, 6)),
    'augmented': ((0, 0), (2, 4), (4, 8)), 'major7': ((0, 0), (2, 4), (4, 7), (6, 11)),
    'dominant7': ((0, 0), (2, 4), (4, 7), (6, 10)), 'minor7': ((0, 0), (2, 3), (4, 7), (6, 10)),
    'half-diminished7': ((0, 0), (2, 3), (4, 6), (6, 10)), 'diminished7': ((0, 0), (2, 3), (4, 6), (6, 9)),
    'minor-major7': ((0, 0), (2, 3), (4, 7), (6, 11)),
}
# semitones of each degree above the tonic
MODES = {'major': (0, 2, 4, 5, 7, 9, 11), 'ionian': (0, 2, 4, 5, 7, 9, 11), 'minor': (0, 2, 3, 5, 7, 8, 10),
         'aeolian': (0, 2, 3, 5, 7, 8, 10), 'dorian': (0, 2, 3, 5, 7, 9, 10), 'phrygian': (0, 1, 3, 5, 7, 8, 10),
         'lydian': (0, 2, 4, 6, 7, 9, 11), 'mixolydian': (0, 2, 4, 5, 7, 9, 10), 'locrian': (0, 1, 3, 5, 6, 8, 10)}
CADENCE_KEYS = ('C', 'G', 'F', 'D', 'Bb', 'Eb', 'A', 'Am', 'Em', 'Dm', 'Bm', 'Gm', 'Cm', 'F#m')

_PREFIX = re.compile(r'([A-G](?:#|b|♯|♭)?m?(?:\s+(?:major|minor))?)\s*:\s*')
_NUMERAL = re.compile(r'([b#♭♯]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i|N|Ger|It|Fr|Cad)(°|o|ø|\+)?(maj|M|Δ)?')
_APPLIED = re.compile(r'/(?=[b#♭♯]?[IViv])([^/]+(?:/[b#♭♯]?[IViv][^/]*)*)$')
_FIGURE = re.compile(r'([#b♭♯n♮]?)(1[0-3]|[2-9]+)([#b♭♯n♮]?)|([#b♭♯n♮])')


def figure_columns(text):
    """"6/4-5/3" → [['6', '4'], ['5', '3']] or None."""
    columns, s = [[]], str(text).strip()
    while s:
        m = re.match(r'\s*[-–—]\s*|\s+to\s+', s)
        if m:
            if not columns[-1]:
                return None
            columns.append([])
            s = s[m.end():]
            continue
        m = re.match(r'[\s/]+', s)
        if m:
            s = s[m.end():]
            continue
        m = _FIGURE.match(s)
        if not m:
            return None
        if m.group(4):
            columns[-1].append(m.group(4))
        else:
            digits = [m.group(2)] if re.match(r'1[0-3]$', m.group(2)) else list(m.group(2))
            for i, d in enumerate(digits):
                columns[-1].append(('' if i else m.group(1)) + d + (m.group(3) if i == len(digits) - 1 else ''))
        s = s[m.end():]
    return columns if all(columns) else None


def label(text):
    """A $"…" label → {key, accidental, numeral, mark, major7, columns, applied}, or None for plain text."""
    s = str(text).strip()
    key = applied = None
    k = _PREFIX.match(s)
    if k:
        key, s = k.group(1).replace('♯', '#').replace('♭', 'b').replace(' major', '').replace(' minor', 'm'), s[k.end():]
    a = _APPLIED.search(s)
    m = _NUMERAL.match(s)
    if m and a:
        applied, s = a.group(1), s[:a.start()]
    rest = s[m.end():] if m else s
    columns = figure_columns(rest) if rest else []
    if columns is None or (not m and not columns):
        return None
    return {'key': key, 'accidental': m.group(1) if m else '', 'numeral': m.group(2) if m else '',
            'mark': ('°' if m.group(3) == 'o' else m.group(3) or '') if m else '', 'major7': bool(m and m.group(4)),
            'columns': columns, 'applied': applied}


def _key(name):
    m = re.match(r'^([A-G])([#b]?)\s*(\S*)$', name.strip())
    mode = {'': 'major', 'm': 'minor'}.get(m.group(3), m.group(3))
    return 'CDEFGAB'.index(m.group(1)), {'': 0, '#': 1, 'b': -1}[m.group(2)], mode


def _shift(root, steps, semis):
    """The (step, alter) a number of letters and semitones above root."""
    step = (root[0] + steps) % 7
    have = (SEMI[step] - SEMI[root[0]]) % 12 + 12 * (steps // 7)
    return step, (root[1] + semis - have + 6) % 12 - 6


def _degree(key, degree, accidental, upper):
    tonic, mode = key[:2], key[2]
    step, alter = _shift(tonic, degree - 1, MODES[mode][degree - 1])
    # in minor keys a lower-case vi or vii stands on the raised degree
    raised = 1 if mode in ('minor', 'aeolian') and not upper and not accidental and degree >= 6 else 0
    return step, alter + accidental + raised


def spell(info, key):
    """The chord a label names in a key: (root, quality, [(step, alter)] from the bass up), or None."""
    numeral = info['numeral']
    if not numeral or numeral in ('Ger', 'It', 'Fr', 'Cad') or len(info['columns']) > 1:
        return None
    figures = ''.join(info['columns'][0]) if info['columns'] else ''
    if figures not in INVERSIONS:
        return None
    if info['applied']:
        target = label(info['applied'])
        if not target:
            return None
        chord = spell(dict(target, columns=[]), key)
        if not chord:
            return None
        key = chord[0] + ('major' if target['numeral'] == target['numeral'].upper() else 'minor',)
    seventh, inversion = INVERSIONS[figures]
    neapolitan = numeral == 'N'
    accidental = -1 if neapolitan else {'b': -1, '♭': -1, '#': 1, '♯': 1}.get(info['accidental'], 0)
    degree = 2 if neapolitan else NUMERALS.index(numeral.lower()) + 1
    upper = numeral == numeral.upper()
    root = _degree(key, degree, accidental, upper)
    mark = info['mark']
    quality = {'°': 'diminished', '+': 'augmented', 'ø': 'half-diminished7'}.get(mark, 'major' if upper else 'minor')
    if seventh:
        if mark == 'ø':
            quality = 'half-diminished7'
        elif mark == '°':
            quality = 'diminished7'
        elif info['major7']:
            quality = 'major7' if upper else 'minor-major7'
        else:
            # an unmarked seventh follows the key; on chromatic roots it is a minor seventh
            size = 10
            if not accidental:
                above = _degree(key, (degree + 5) % 7 + 1, 0, True)
                size = (SEMI[above[0]] + above[1] - SEMI[root[0]] - root[1]) % 12
            quality = ('major7' if size == 11 else 'dominant7') if upper else 'minor7'
    tones = [_shift(root, steps, semis) for steps, semis in CHORDS[quality]]
    return root, quality, tones[inversion:] + tones[:inversion]


def spellable(text):
    info = label(text)
    return bool(info and not info['key'] and spell(info, (0, 0, 'major')))


def names(tones):
    return ' '.join('CDEFGAB'[s] + {-2: 'bb', -1: 'b', 0: '', 1: '#', 2: '##'}[a] for s, a in tones)


def mismatch(info, key_name, notes):
    """Why the notes [(step, alter, octave)] are not the chord a label names, or None (also when unsure)."""
    pcs = {p[:2] for p in notes}
    if len(pcs) < 2:
        return None
    chord = spell(info, _key(key_name))
    if not chord:
        return None
    root, _, tones = chord
    bass = min(notes, key=lambda p: p[2] * 12 + SEMI[p[0]] + p[1])[:2]
    # two voices often leave the root out; three or more different notes without it are another chord
    wrong = not pcs <= set(tones) or bass != tones[0] or (len(pcs) > 2 and root not in pcs)
    return 'in %s is %s from the bass up, but the notes sounding here are %s' % (
        key_name, names(tones), names([bass] + sorted(pcs - {bass}))) if wrong else None
