/* ==========================================================================
   music-notation / theory — pitches, intervals, scales, chords, keys, roman
   numerals, tuning and rhythm arithmetic. No DOM.
   A pitch is { step: 0..6 (C D E F G A B), alter: -2..2, octave } and always
   means the sounding pitch (middle C is octave 4).
   API: Study.music.theory (see README.md).
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});

  const LETTERS = 'CDEFGAB';
  const STEP_SEMI = [0, 2, 4, 5, 7, 9, 11];
  const SIGN = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
  const ALTER = { bb: -2, b: -1, n: 0, '': 0, '#': 1, '##': 2, x: 2, '𝄫': -2, '♭': -1, '♮': 0, '♯': 1, '𝄪': 2 };

  const pitch = (step, alter, octave) => ({ step, alter: alter || 0, octave });
  /** "F#4", "Bbb2", "Cn" → pitch (octave defaults to `octave`, or 4). Throws on anything else. */
  function parsePitch(s, octave) {
    if (s && typeof s === 'object') return pitch(s.step, s.alter, s.octave);
    const m = /^([A-G])(##|bb|#|b|x|n|♯|♭|♮|𝄪|𝄫)?(-?\d)?$/.exec(String(s).trim());
    if (!m) throw new Error('not a pitch: ' + s);
    return pitch(LETTERS.indexOf(m[1]), ALTER[m[2] || ''], m[3] === undefined ? (octave === undefined ? 4 : octave) : +m[3]);
  }
  const P = (p) => (typeof p === 'string' ? parsePitch(p) : p);
  /** ASCII spelling: "F#4" (octave: false leaves the number off). */
  function spell(p, withOctave) {
    p = P(p);
    return LETTERS[p.step] + ({ '-2': 'bb', '-1': 'b', 0: '', 1: '#', 2: '##' })[p.alter] + (withOctave === false ? '' : p.octave);
  }
  /** Position on the diatonic ladder: C4 = 28, D4 = 29 … */
  const diatonic = (p) => p.octave * 7 + p.step;
  const semitone = (p) => p.octave * 12 + STEP_SEMI[p.step] + p.alter;
  const midi = (p) => semitone(P(p)) + 12;
  const pc = (p) => ((semitone(P(p)) % 12) + 12) % 12;
  /** The pitch `steps` letter names and `semis` semitones above p. */
  function shift(p, steps, semis) {
    const d = diatonic(p) + steps;
    const step = ((d % 7) + 7) % 7, octave = Math.floor(d / 7);
    return pitch(step, semitone(p) + semis - (octave * 12 + STEP_SEMI[step]), octave);
  }
  /** A pitch for a MIDI number, spelled with sharps (or flats). */
  function fromMidi(n, flats) {
    const o = Math.floor(n / 12) - 1, k = ((n % 12) + 12) % 12;
    let step = STEP_SEMI.indexOf(k), alter = 0;
    if (step < 0) { alter = flats ? -1 : 1; step = STEP_SEMI.indexOf(k - alter); }
    return pitch(step, alter, o);
  }
  /** Other spellings of the same sounding pitch (at most one accidental unless double: true). */
  function enharmonics(p, double) {
    p = P(p);
    const out = [];
    for (let d = -2; d <= 2; d++) {
      const q = shift(p, d, 0);
      if (d !== 0 && Math.abs(q.alter) <= (double ? 2 : 1)) out.push(q);
    }
    return out;
  }

  // ---------- note names ----------
  const DEFAULT_NAMES = {
    letter: ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
    german: ['C', 'D', 'E', 'F', 'G', 'A', 'H'],
    solfege: ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'],
  };
  /** Display name under a naming system: 'letter' | 'german' (H/B) | 'solfege' (fixed do). */
  function noteName(p, system, o) {
    p = P(p); o = o || {};
    const names = o.names || DEFAULT_NAMES[system] || DEFAULT_NAMES.letter;
    let base = names[p.step], alter = p.alter;
    if (system === 'german' && p.step === 6 && alter === -1) { base = o.germanFlat || 'B'; alter = 0; }
    return base + SIGN[alter] + (o.octave ? p.octave : '');
  }

  // ---------- intervals ----------
  const PERFECT = { 1: 1, 4: 1, 5: 1 };
  /** Interval between two pitches: { number, quality: P M m A d AA dd, semitones, simple, short, down }. */
  function interval(a, b) {
    a = P(a); b = P(b);
    let steps = diatonic(b) - diatonic(a), semis = semitone(b) - semitone(a), down = false;
    if (steps < 0 || (steps === 0 && semis < 0)) { steps = -steps; semis = -semis; down = true; }
    const number = steps + 1, simple = steps % 7 + 1;
    const ref = STEP_SEMI[steps % 7] + 12 * Math.floor(steps / 7);
    const diff = semis - ref;
    let quality;
    if (PERFECT[simple]) quality = diff === 0 ? 'P' : diff > 0 ? 'A'.repeat(diff) : 'd'.repeat(-diff);
    else quality = diff === 0 ? 'M' : diff === -1 ? 'm' : diff > 0 ? 'A'.repeat(diff) : 'd'.repeat(-diff - 1);
    return { number, simple, quality, semitones: Math.abs(semis), short: quality + number, down };
  }
  /** "m3" → { steps: 2, semis: 3 } */
  function intervalSize(name) {
    const m = /^(P|M|m|A{1,2}|d{1,2})(\d{1,2})$/.exec(name);
    if (!m) throw new Error('not an interval: ' + name);
    const steps = +m[2] - 1, perfect = !!PERFECT[steps % 7 + 1], q = m[1];
    const ref = STEP_SEMI[steps % 7] + 12 * Math.floor(steps / 7);
    let diff;
    if (q === 'P') { if (!perfect) throw new Error('not an interval: ' + name); diff = 0; }
    else if (q === 'M' || q === 'm') { if (perfect) throw new Error('not an interval: ' + name); diff = q === 'M' ? 0 : -1; }
    else if (q[0] === 'A') diff = q.length;
    else diff = perfect ? -q.length : -q.length - 1;
    return { steps, semis: ref + diff };
  }
  /** The pitch an interval above (or below) p. Throws where the spelling would need a triple sharp or flat. */
  function transpose(p, name, down) {
    const out = step(p, name, down);
    if (Math.abs(out.alter) > 2) throw new Error(name + ' from ' + spell(P(p)) + ' needs more than a double accidental');
    return out;
  }
  function step(p, name, down) {
    const s = intervalSize(name), k = down ? -1 : 1;
    return shift(P(p), k * s.steps, k * s.semis);
  }

  // ---------- scales ----------
  const SCALES = {
    major: 'P1 M2 M3 P4 P5 M6 M7', 'natural-minor': 'P1 M2 m3 P4 P5 m6 m7',
    'harmonic-minor': 'P1 M2 m3 P4 P5 m6 M7', 'melodic-minor': 'P1 M2 m3 P4 P5 M6 M7',
    ionian: 'P1 M2 M3 P4 P5 M6 M7', dorian: 'P1 M2 m3 P4 P5 M6 m7', phrygian: 'P1 m2 m3 P4 P5 m6 m7',
    lydian: 'P1 M2 M3 A4 P5 M6 M7', mixolydian: 'P1 M2 M3 P4 P5 M6 m7', aeolian: 'P1 M2 m3 P4 P5 m6 m7',
    locrian: 'P1 m2 m3 P4 d5 m6 m7', 'major-pentatonic': 'P1 M2 M3 P5 M6', 'minor-pentatonic': 'P1 m3 P4 P5 m7',
    blues: 'P1 m3 P4 A4 P5 m7', 'whole-tone': 'P1 M2 M3 A4 A5 m7', chromatic: 'P1 A1 M2 A2 M3 P4 A4 P5 A5 M6 A6 M7',
  };
  /** Correctly spelled pitches of a scale, one octave, including the upper tonic. */
  function scale(root, type) {
    const list = SCALES[type];
    if (!list) throw new Error('unknown scale: ' + type);
    root = P(root);
    return list.split(' ').map((i) => transpose(root, i)).concat([pitch(root.step, root.alter, root.octave + 1)]);
  }

  // ---------- chords ----------
  const CHORDS = {
    major: ['P1', 'M3', 'P5'], minor: ['P1', 'm3', 'P5'], diminished: ['P1', 'm3', 'd5'], augmented: ['P1', 'M3', 'A5'],
    'major7': ['P1', 'M3', 'P5', 'M7'], 'dominant7': ['P1', 'M3', 'P5', 'm7'], 'minor7': ['P1', 'm3', 'P5', 'm7'],
    'half-diminished7': ['P1', 'm3', 'd5', 'm7'], 'diminished7': ['P1', 'm3', 'd5', 'd7'], 'minor-major7': ['P1', 'm3', 'P5', 'M7'],
  };
  const invert = (notes, n) => {
    const out = notes.slice();
    for (let i = 0; i < n; i++) { const p = out.shift(); out.push(pitch(p.step, p.alter, p.octave + 1)); }
    return out;
  };
  function chord(root, quality, inversion) {
    if (!CHORDS[quality]) throw new Error('unknown chord: ' + quality);
    root = P(root);
    return invert(CHORDS[quality].map((i) => transpose(root, i)), inversion || 0);
  }
  /** Name a set of pitches as a tertian triad or seventh chord (spelling matters) → { root, quality, inversion } | null. */
  function identifyChord(pitches) {
    const ps = pitches.map(P).sort((a, b) => semitone(a) - semitone(b));
    const uniq = [];
    ps.forEach((p) => { if (!uniq.some((q) => q.step === p.step && q.alter === p.alter)) uniq.push(p); });
    for (const r of uniq) {
      for (const q in CHORDS) {
        const tones = CHORDS[q].map((i) => step(r, i));
        if (tones.length !== uniq.length) continue;
        if (tones.every((t) => uniq.some((u) => u.step === t.step && u.alter === t.alter))) {
          const inversion = tones.findIndex((t) => t.step === ps[0].step && t.alter === ps[0].alter);
          return { root: r, quality: q, inversion };
        }
      }
    }
    return null;
  }

  // ---------- keys ----------
  const FIFTHS_MAJOR = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7 };
  const MODE_SHIFT = { major: 0, ionian: 0, dorian: -2, phrygian: -4, lydian: 1, mixolydian: -1, minor: -3, aeolian: -3, locrian: -5 };
  const BY_FIFTHS = 'Fb Cb Gb Db Ab Eb Bb F C G D A E B F# C# G# D# A# E# B#'.split(' ');   // index = fifths + 8
  /** "G", "F#m", "Bb minor", "D dorian", "none" → { tonic, mode, fifths, name }. */
  function parseKey(s) {
    if (s === undefined || s === null || s === '' || s === 'none') return { tonic: pitch(0, 0, 4), mode: 'major', fifths: 0, name: 'C', none: true };
    const m = /^([A-G][#b]?)\s*(m|major|ionian|dorian|phrygian|lydian|mixolydian|minor|aeolian|locrian)?$/.exec(String(s).trim());
    if (!m) throw new Error('unknown key: ' + s);
    const mode = !m[2] ? 'major' : m[2] === 'm' ? 'minor' : m[2];
    const i = BY_FIFTHS.indexOf(m[1]);
    const fifths = i < 0 ? 99 : i - 8 + MODE_SHIFT[mode];
    if (fifths < -7 || fifths > 7) throw new Error('key needs more than seven sharps or flats: ' + s);
    return { tonic: parsePitch(m[1]), mode, fifths, name: m[1] + (mode === 'major' ? '' : mode === 'minor' ? 'm' : ' ' + mode) };
  }
  const keyFromFifths = (f, minor) => (minor ? BY_FIFTHS[f + 3 + 8] + 'm' : BY_FIFTHS[f + 8]);
  const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
  /** The altered letters of a key signature in writing order: [{step, alter}]. */
  function signature(fifths) {
    const order = fifths >= 0 ? SHARP_ORDER : SHARP_ORDER.slice().reverse();
    return order.slice(0, Math.abs(fifths)).map((step) => ({ step, alter: fifths > 0 ? 1 : -1 }));
  }
  const signatureAlter = (fifths, step) => (signature(fifths).find((s) => s.step === step) || { alter: 0 }).alter;
  /** The twelve positions of the circle of fifths, clockwise from C. */
  function circle() {
    return Array.from({ length: 12 }, (_, i) => {
      const f = i <= 6 ? i : i - 12;
      const e = { index: i, fifths: f, major: keyFromFifths(f), minor: keyFromFifths(f, true) };
      if (i >= 5 && i <= 7) {
        const g = f > 0 ? f - 12 : f + 12;
        e.alt = { fifths: g, major: keyFromFifths(g), minor: keyFromFifths(g, true) };
      }
      return e;
    });
  }

  // ---------- roman numerals ----------
  const NUMERALS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];
  const INVERSIONS = { '': [false, 0], 5: [false, 0], 53: [false, 0], 6: [false, 1], 63: [false, 1], 64: [false, 2], 7: [true, 0], 65: [true, 1], 43: [true, 2], 42: [true, 3], 2: [true, 3] };
  /** "vii°65/V" → { accidental, degree 1..7, upper, mark, major7, figures, applied } */
  function parseRoman(text) {
    // "6/4" stacks two figures; "/V" (a slash before a numeral) names the chord it applies to
    const parts = String(text).replace(/(\d)\s*\/\s*(?=\d)/g, '$1').split('/');
    const m = /^([b#♭♯]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i|N)(°|o|ø|\+)?(M|maj|Δ)?(\d{0,2})$/.exec(parts[0]);
    if (!m || !(m[5] in INVERSIONS)) throw new Error('unknown roman numeral: ' + text);
    const neapolitan = m[2] === 'N';
    return {
      accidental: neapolitan ? -1 : ({ b: -1, '♭': -1, '#': 1, '♯': 1 })[m[1]] || 0,
      numeral: m[2],
      degree: neapolitan ? 2 : NUMERALS.indexOf(m[2].toLowerCase()) + 1,
      upper: m[2] === m[2].toUpperCase(),
      mark: m[3] === 'o' ? '°' : m[3] || '', major7: !!m[4], figures: m[5],
      applied: parts.length > 1 ? parts.slice(1).join('/') : null,
    };
  }
  // ---------- labels under a note: roman numerals and figured bass ----------
  const KEY_PREFIX = /^([A-G](?:#|b|♯|♭)?m?(?:\s+(?:major|minor))?)\s*:\s*/;
  const NUMERAL = /^([b#♭♯]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i|N|Ger|It|Fr|Cad)(°|o|ø|\+)?(maj|M|Δ)?/;
  const FIGURE = /^([#b♭♯n♮]?)(1[0-3]|[2-9]+)([#b♭♯n♮]?)|^([#b♭♯n♮])/;
  const SHOWN = { '#': '♯', b: '♭', n: '♮' };
  const shown = (s) => SHOWN[s] || s;
  /** "6/4-5/3" → [['6','4'], ['5','3']] (columns of stacked figures) or null. */
  function figureColumns(text) {
    const columns = [[]];
    let s = String(text).trim();
    while (s) {
      let m = /^(?:\s*[-–—]\s*|\s+to\s+)/.exec(s);
      if (m) {
        if (!columns[columns.length - 1].length) return null;
        columns.push([]); s = s.slice(m[0].length); continue;
      }
      m = /^[\s/]+/.exec(s);
      if (m) { s = s.slice(m[0].length); continue; }
      m = FIGURE.exec(s);
      if (!m) return null;
      const col = columns[columns.length - 1];
      if (m[4]) col.push(shown(m[4]));
      else {
        const digits = /^1[0-3]$/.test(m[2]) ? [m[2]] : m[2].split('');
        digits.forEach((d, i) => col.push((i ? '' : shown(m[1])) + d + (i === digits.length - 1 ? shown(m[3]) : '')));
      }
      s = s.slice(m[0].length);
    }
    return columns.every((c) => c.length) ? columns : null;
  }
  /**
   * Read a label written with $"…": { key, numeral, mark, major7, columns, applied } for a roman
   * numeral or figured bass (numeral ''), or null when it is ordinary text.
   */
  function label(text) {
    let s = String(text).trim();
    let key = null;
    const k = KEY_PREFIX.exec(s);
    if (k) { key = k[1]; s = s.slice(k[0].length); }
    let applied = null;
    const a = /\/(?=[b#♭♯]?[IViv])([^/]+(?:\/[b#♭♯]?[IViv][^/]*)*)$/.exec(s);
    const m = NUMERAL.exec(s);
    if (m && a) { applied = a[1]; s = s.slice(0, a.index); }
    const rest = m ? s.slice(m[0].length) : s;
    const columns = rest ? figureColumns(rest) : [];
    if (!columns || (!m && !columns.length)) return null;
    return {
      key, numeral: m ? shown(m[1]) + m[2] : '', mark: m && m[3] ? (m[3] === 'o' ? '°' : m[3]) : '',
      major7: m && m[4] ? m[4] : '', columns, applied,
    };
  }

  function degreePitch(key, degree, accidental, upper, octave) {
    const minor = key.mode === 'minor' || key.mode === 'aeolian';
    const type = minor ? 'natural-minor' : key.mode === 'major' ? 'major' : key.mode;
    const tonic = pitch(key.tonic.step, key.tonic.alter, octave);
    const p = scale(tonic, type)[degree - 1];
    // in minor keys a lower-case vi or vii stands on the raised degree
    const raised = minor && !upper && !accidental && degree >= 6 ? 1 : 0;
    return pitch(p.step, p.alter + accidental + raised, p.octave);
  }
  /** Spell a roman numeral in a key → { pitches, root, quality, inversion }. Secondary chords as "V7/V". */
  function roman(text, keyName, octave) {
    const key = typeof keyName === 'string' ? parseKey(keyName) : keyName;
    const r = parseRoman(text);
    if (r.applied) {
      const t = parseRoman(r.applied.split('/')[0]);
      const tonicised = roman(r.applied, key, 4).root;
      const sub = { tonic: pitch(tonicised.step, tonicised.alter, 4), mode: t.upper ? 'major' : 'minor' };
      return roman(text.split('/')[0], sub, octave);
    }
    const [seventh, inversion] = INVERSIONS[r.figures];
    const oct = octave === undefined ? 4 : octave;
    const root = degreePitch(key, r.degree, r.accidental, r.upper, oct);
    let quality = r.mark === '°' ? 'diminished' : r.mark === '+' ? 'augmented' : r.mark === 'ø' ? 'half-diminished7' : r.upper ? 'major' : 'minor';
    if (seventh) {
      if (r.mark === 'ø') quality = 'half-diminished7';
      else if (r.mark === '°') quality = 'diminished7';
      else if (r.major7) quality = r.upper ? 'major7' : 'minor-major7';
      else {
        // an unmarked seventh follows the key; on chromatic roots it is a minor seventh
        let size = 10;
        if (!r.accidental) {
          const sev = degreePitch(key, (r.degree + 5) % 7 + 1, 0, true, oct);
          size = ((pc(sev) - pc(root)) % 12 + 12) % 12;
        }
        quality = r.upper ? (size === 11 ? 'major7' : 'dominant7') : 'minor7';
      }
    }
    return { pitches: chord(root, quality, inversion), root, quality, inversion };
  }
  /** Name pitches as a roman numeral in a key ("V65", "ii", "V7/V"), or null. */
  function analyze(pitches, keyName) {
    const key = typeof keyName === 'string' ? parseKey(keyName) : keyName;
    const c = identifyChord(pitches);
    if (!c) return null;
    const seventh = CHORDS[c.quality].length === 4;
    const figures = (seventh ? ['7', '65', '43', '42'] : ['', '6', '64'])[c.inversion];
    const upper = /^(major|augmented|dominant7|major7)/.test(c.quality);
    const mark = { diminished: '°', diminished7: '°', 'half-diminished7': 'ø', augmented: '+' }[c.quality] || '';
    const same = (numeral) => {
      try { const r = roman(numeral, key); return r.quality === c.quality && r.root.step === c.root.step && r.root.alter === c.root.alter; } catch (e) { return false; }
    };
    const build = (deg, acc) => acc + (upper ? NUMERALS[deg - 1].toUpperCase() : NUMERALS[deg - 1]) + mark + (c.quality === 'major7' || c.quality === 'minor-major7' ? 'M' : '') + figures;
    // 1. chords made of the key's own notes (harmonic minor's raised seventh included)
    const minor = key.mode === 'minor';
    const tones = scale(pitch(key.tonic.step, key.tonic.alter, 4), minor ? 'natural-minor' : key.mode === 'major' ? 'major' : key.mode);
    if (minor) tones.push(step(tones[0], 'M7'), step(tones[0], 'M6'));
    const diatonicChord = pitches.map(P).every((p) => tones.some((t) => t.step === p.step && t.alter === p.alter));
    const plainly = () => { for (let d = 1; d <= 7; d++) if (same(build(d, ''))) return build(d, ''); return null; };
    if (diatonicChord && plainly()) return plainly();
    // 2. secondary dominants and leading-tone chords
    const applied = c.quality === 'dominant7' || c.quality === 'major' ? 'V' : /diminished/.test(c.quality) ? 'vii' + mark : null;
    if (applied) {
      const targets = minor ? [null, null, 'III', 'iv', 'V', 'VI'] : [null, 'ii', 'iii', 'IV', 'V', 'vi'];
      for (const target of targets) {
        if (target && same(applied + figures + '/' + target)) return applied + figures + '/' + target;
      }
    }
    // 3. borrowed or altered chords
    if (plainly()) return plainly();
    const deg = ((c.root.step - key.tonic.step + 7) % 7) + 1;
    const plain = degreePitch(key, deg, 0, true, 4);
    const acc = c.root.alter - plain.alter;
    if (Math.abs(acc) === 1 && same(build(deg, acc < 0 ? 'b' : '#'))) return build(deg, acc < 0 ? '♭' : '♯');
    return null;
  }

  // ---------- tuning ----------
  const JUST = [[1, 1], [16, 15], [9, 8], [6, 5], [5, 4], [4, 3], [45, 32], [3, 2], [8, 5], [5, 3], [9, 5], [15, 8]];
  const PYTHAGOREAN = [[1, 1], [256, 243], [9, 8], [32, 27], [81, 64], [4, 3], [729, 512], [3, 2], [128, 81], [27, 16], [16, 9], [243, 128]];
  /** Frequency in Hz. o = { a4: 440, temperament: 'equal'|'just'|'pythagorean', tonic: 'C' } */
  function frequency(p, o) {
    o = o || {};
    const a4 = o.a4 || 440, n = midi(P(p));
    const equal = (m) => a4 * Math.pow(2, (m - 69) / 12);
    if (!o.temperament || o.temperament === 'equal') return equal(n);
    const table = o.temperament === 'just' ? JUST : PYTHAGOREAN;
    const tonic = P(o.tonic ? parsePitch(o.tonic) : parsePitch('C'));
    const base = 60 + pc(tonic);            // the tonic keeps its equal-tempered pitch
    const k = ((n - base) % 12 + 12) % 12, oct = Math.floor((n - base) / 12);
    return equal(base) * Math.pow(2, oct) * table[k][0] / table[k][1];
  }
  const wavelength = (hz, speed) => (speed || 343) / hz;
  const cents = (a, b) => 1200 * Math.log2(b / a);

  // ---------- rhythm arithmetic ----------
  const WHOLE = 40320;                       // ticks: divisible by 128, 9, 5 and 7
  const BASE = { w: WHOLE, h: WHOLE / 2, q: WHOLE / 4, e: WHOLE / 8, s: WHOLE / 16 };
  const DURATION_ALIAS = { 1: 'w', 2: 'h', 4: 'q', 8: 'e', 16: 's' };
  /** "q.", "8", "h.." → ticks (tuplet: {num, den} scales by den/num). */
  function duration(text, tuplet) {
    const m = /^(w|h|q|e|s|16|1|2|4|8)(\.{0,2})$/.exec(String(text));
    if (!m) throw new Error('unknown duration: ' + text);
    let t = BASE[DURATION_ALIAS[m[1]] || m[1]];
    if (m[2]) t = t * (m[2].length === 1 ? 3 : 7) / (m[2].length === 1 ? 2 : 4);
    return tuplet ? t * tuplet.den / tuplet.num : t;
  }
  /** "6/8", "C", "cut", "3+2+2/8" → { num, den, length, beat, groups, compound, symbol } or null for no metre. */
  function timeInfo(s) {
    if (s === undefined || s === null || s === '' || s === 'none') return null;
    let text = String(s).trim(), symbol = '';
    if (text === 'C' || text === 'common') { symbol = 'common'; text = '4/4'; }
    else if (text === 'cut' || text === 'C|') { symbol = 'cut'; text = '2/2'; }
    const m = /^(\d+(?:\+\d+)*)\/(1|2|4|8|16)$/.exec(text);
    if (!m) throw new Error('unknown time signature: ' + s);
    const parts = m[1].split('+').map(Number), den = +m[2], unit = WHOLE / den;
    const num = parts.reduce((a, b) => a + b, 0);
    if (!num || num > 32) throw new Error('unknown time signature: ' + s);
    const compound = parts.length === 1 && den >= 8 && num > 3 && num % 3 === 0;
    let beat = compound ? unit * 3 : den >= 8 ? (num === 3 ? unit * 3 : unit * 2) : unit;
    let groups;
    if (parts.length > 1) groups = parts.map((p) => p * unit);
    else if (compound) groups = Array(num / 3).fill(unit * 3);
    else if (den >= 8 && num === 3) groups = [unit * 3];
    else if (den >= 8 && (num % 2)) groups = num === 5 ? [3 * unit, 2 * unit] : num === 7 ? [2 * unit, 2 * unit, 3 * unit] : Array(num).fill(unit);
    else { const g = Math.max(unit, WHOLE / 4); groups = Array(Math.round(num * unit / g)).fill(g); }
    if (den >= 8 && !compound) beat = unit;
    return { num, den, parts, length: num * unit, beat, groups, compound, symbol };
  }
  /** Ticks as a plain count of quarter notes, e.g. 30240 → "3", 15120 → "1.5". */
  const quarters = (ticks) => String(Math.round(ticks / (WHOLE / 4) * 1000) / 1000);
  const COUNT = { and: '&', e: 'e', a: 'a', trip: 'trip', let: 'let', la: 'la', li: 'li', ta: 'ta', other: '·' };
  /** The spoken count at tick position t of a bar ("1", "&", "e", "la" …). */
  function countAt(t, time, words) {
    const w = Object.assign({}, COUNT, words || {});
    const info = time && typeof time === 'object' ? time : timeInfo(time || '4/4');
    const b = info.compound ? info.beat : info.den >= 8 ? WHOLE / info.den : info.beat;
    const n = Math.floor(t / b) + 1, r = t - (n - 1) * b;
    if (r === 0) return String(n);
    const f = r / b;
    const at = (x) => Math.abs(f - x) < 1e-6;
    if (info.compound) return at(1 / 3) ? w.la : at(2 / 3) ? w.li : Math.abs(f * 6 - Math.round(f * 6)) < 1e-6 ? w.ta : w.other;
    return at(0.5) ? w.and : at(0.25) ? w.e : at(0.75) ? w.a : at(1 / 3) ? w.trip : at(2 / 3) ? w.let : w.other;
  }

  /** Small seedable random generator (mulberry32) → () => [0, 1). */
  function random(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  M.theory = {
    LETTERS, SCALES, CHORDS, WHOLE, pitch, parsePitch, spell, diatonic, semitone, midi, pc, shift, fromMidi, enharmonics, noteName,
    interval, intervalSize, transpose, scale, chord, invert, identifyChord,
    parseKey, keyFromFifths, signature, signatureAlter, circle, parseRoman, roman, analyze, label, figureColumns,
    frequency, wavelength, cents, duration, timeInfo, quarters, countAt, random,
  };
})();
