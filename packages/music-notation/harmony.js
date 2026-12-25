/* ==========================================================================
   music-notation / harmony — question generators for chords in keys (roman
   numerals, inversions, cadences) and for writing a chord, a scale or a key
   signature. No DOM. Used by exercises.js; the same seed gives the same set.
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory;

  const KEYS = ['C', 'G', 'F', 'D', 'Am', 'Em', 'Dm'];
  const NUMERALS = { major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°', 'V7'], minor: ['i', 'ii°', 'III', 'iv', 'V', 'VI', 'vii°', 'V7'] };
  const FIGURES = { 3: ['', '6', '64'], 4: ['7', '65', '43', '42'] };

  // Cadence progressions in C major and A minor, four chords from the tonic, each written
  // soprano alto tenor bass. Two soprano positions, so the first chord gives nothing away.
  const SATB = {
    major: {
      I: 'C5 G4 E4 C3', IV: 'C5 A4 F4 F3', V: 'B4 G4 D4 G3', vi: 'C5 E4 C4 A3', viI: 'C5 A4 E4 A3',
      I5: 'E5 C5 G4 C3', IV5: 'F5 C5 A4 F3', V5: 'D5 B4 G4 G3', vi5: 'E5 C5 A4 A3', viD: 'C5 C5 E4 A3',
    },
    minor: {
      I: 'A4 E4 C4 A2', IV: 'A4 F4 D4 D3', V: 'G#4 E4 B3 E3', vi: 'A4 C4 A3 F3', viI: 'A4 F4 C4 F3',
      I5: 'C5 A4 E4 A2', IV5: 'D5 A4 F4 D3', V5: 'B4 G#4 E4 E3', vi5: 'C5 A4 F4 F3', viD: 'A4 A4 C4 F3',
    },
  };
  const CADENCES = {
    authentic: [['I', 'IV', 'V', 'I'], ['I5', 'IV5', 'V5', 'I5']],
    half: [['I', 'IV', 'I', 'V'], ['I5', 'IV5', 'I5', 'V5']],
    plagal: [['I', 'viI', 'IV', 'I'], ['I5', 'vi5', 'IV5', 'I5']],
    deceptive: [['I', 'IV', 'V', 'vi'], ['I5', 'IV5', 'V5', 'viD']],
  };
  // how far each key lies from the model key (interval, downwards?)
  const SHIFTS = {
    C: null, G: ['P4', true], F: ['P5', true], D: ['M2', false], Bb: ['M2', true], Eb: ['m3', false], A: ['m3', true],
    Am: null, Em: ['P4', true], Dm: ['P4', false], Bm: ['M2', false], Gm: ['M2', true], Cm: ['m3', false], 'F#m': ['m3', true],
  };

  const mode = (key) => (T.parseKey(key).mode === 'minor' ? 'minor' : 'major');
  const names = (list) => list.map((p) => T.spell(p, false));
  const simple = (list) => list.every((p) => Math.abs(p.alter) <= 1);
  const block = (list, dur) => '[' + list.map((p) => T.spell(p)).join(' ') + ']/' + dur;
  const octaves = (list, k) => list.map((p) => T.pitch(p.step, p.alter, p.octave + k));

  /** Move a chord by octaves so that it lies in the range as far as it can. */
  function fit(chord, lo, hi) {
    let out = chord;
    const top = () => Math.max(...out.map(T.diatonic)), bottom = () => Math.min(...out.map(T.diatonic));
    while (top() > hi) out = octaves(out, -1);
    while (bottom() < lo && top() + 7 <= hi) out = octaves(out, 1);
    return out;
  }
  const bounds = (spec, clef) => (spec.range || M.RANGES[clef] || M.RANGES.treble).map((p) => T.diatonic(T.parsePitch(p)));

  /** I IV V I around middle C: what establishes a key by ear. */
  function establish(key) {
    const tonic = mode(key) === 'minor' ? ['i', 'iv64', 'V6', 'i'] : ['I', 'IV64', 'V6', 'I'];
    return tonic.map((label) => block(fit(T.roman(label, key, 4).pitches, 26, 37), 'q')).join(' ');
  }

  /** The satb chords of a cadence in a key: [[S, A, T, B] × 4]. */
  function cadence(type, key, voicing) {
    const shift = SHIFTS[key];
    if (shift === undefined) throw new Error('cadences are not written in this key: ' + key);
    return CADENCES[type][voicing].map((c) => SATB[mode(key)][c].split(' ').map((s) => (shift ? T.transpose(s, shift[0], shift[1]) : T.parsePitch(s))));
  }
  function cadenceSpec(key, chords) {
    const voice = (k) => chords.map((c) => T.spell(c[k]) + '/h').join(' ').replace(/^(\S+ \S+) /, '$1 | ') + ' |';
    return { key, time: '4/4', staves: [{ clef: 'treble', voices: [voice(0), voice(1)] }, { clef: 'bass', voices: [voice(2), voice(3)] }] };
  }

  /** A chord's numerals available in a key. */
  function numeralsFor(spec, key) {
    let list = spec.types || NUMERALS[mode(key)];
    if (spec.inversions && !spec.types) {
      list = list.flatMap((x) => (x === 'V7' ? ['V7', 'V65', 'V43', 'V42'] : [x, x + '6', x + '64']));
    }
    return list;
  }

  const WRITES = ['triad', 'scale', 'key', 'roman'];
  const handles = (spec) => ['roman', 'inversion', 'cadence'].includes(spec.type) || (spec.answer === 'write' && WRITES.includes(spec.type));

  /** One question. tools = { pick, options, randomPitch } from exercises.js. */
  function question(rand, spec, tools) {
    const { pick, options, randomPitch } = tools;
    const type = spec.type, hear = spec.mode === 'hear', write = spec.answer === 'write';
    const clef = pick(rand, spec.clefs || [spec.clef || 'treble']);
    const q = { type, clef, hear, write, octave: false };
    const [lo, hi] = bounds(spec, clef);

    if (type === 'cadence') {
      const list = spec.types || Object.keys(CADENCES);
      const key = pick(rand, spec.keys || KEYS), name = pick(rand, list);
      const chords = cadence(name, key, Math.floor(rand() * 2));
      q.key = key;
      q.answer = name;
      q.choices = list.slice();
      q.show = cadenceSpec(key, chords);
      q.sound = Object.assign({ tempo: spec.tempo || 72 }, q.show);
      return q;
    }
    if (type === 'roman') {
      const key = pick(rand, spec.keys || KEYS), list = numeralsFor(spec, key), numeral = pick(rand, list);
      const chord = fit(T.roman(numeral, key, 4).pitches, lo, hi);
      q.key = key;
      q.numeral = numeral;
      if (write) {
        q.input = 'chord';
        q.answer = chord.map((p) => T.spell(p)).join(' ');
        q.show = { clef, key, music: 'r/w' };
        return q;
      }
      q.answer = numeral;
      q.show = { clef, key, music: block(chord, 'w') };
      q.sound = { clef, key, music: establish(key) + ' r/h ' + block(chord, 'w'), tempo: spec.tempo || 88 };
      q.choices = options(rand, numeral, list, Math.min(list.length, spec.choices || 4));
      return q;
    }
    if (type === 'inversion') {
      const list = spec.types || ['major', 'minor'];
      let chord, quality, inversion, tries = 0;
      do {
        quality = pick(rand, list);
        inversion = Math.floor(rand() * T.CHORDS[quality].length);
        chord = T.chord(randomPitch(rand, spec, clef), quality, inversion);
      } while (!simple(chord) && ++tries < 60);
      chord = fit(chord, lo, hi);
      q.quality = quality;
      q.answer = String(inversion);
      q.choices = (list.some((x) => T.CHORDS[x].length === 4) ? ['0', '1', '2', '3'] : ['0', '1', '2']);
      q.show = { clef, music: block(chord, 'w') };
      q.sound = { clef, music: chord.map((p) => T.spell(p) + '/q').join(' ') + ' ' + block(chord, 'h'), tempo: spec.tempo || 80 };
      return q;
    }
    // writing exercises: the answer is compared note by note
    if (type === 'key') {
      const list = spec.types || M.DEFAULT_TYPES.key;
      const k = T.parseKey(pick(rand, list));
      q.input = 'signs';
      q.key = k.name;
      q.answer = T.signature(k.fifths).map((s) => T.spell(T.pitch(s.step, s.alter, 4), false)).join(' ');
      q.show = { clef, music: 'r/w' };
      return q;
    }
    const list = spec.types || (type === 'scale' ? M.DEFAULT_TYPES.scale : M.DEFAULT_TYPES.triad);
    let tones, name, root, inversion = 0, tries = 0;
    do {
      name = pick(rand, list);
      if (type === 'scale') {
        root = randomPitch(rand, Object.assign({}, spec, { range: clef === 'bass' ? ['G2', 'F3'] : clef === 'treble' ? ['C4', 'B4'] : ['C3', 'B3'] }), clef);
        tones = T.scale(root, name);
      } else {
        root = randomPitch(rand, spec, clef);
        inversion = spec.inversions ? Math.floor(rand() * T.CHORDS[name].length) : 0;
        tones = T.chord(root, name, inversion);
      }
    } while (!simple(tones) && ++tries < 60);
    if (type === 'triad') tones = fit(tones, lo, hi);
    q.input = type === 'scale' ? 'sequence' : 'chord';
    q.root = T.spell(root);
    q.name = name;
    q.inversion = inversion;
    q.answer = tones.map((p) => T.spell(p)).join(' ');
    q.show = { clef, music: 'r/w' };
    return q;
  }

  /**
   * Whether what the reader wrote answers a writing question. A chord may stand in any octave and
   * spacing with the right note at the bottom; a scale in any octave; a signature must be in order.
   */
  function written(q, given) {
    const list = (s) => String(s).split(' ').filter(Boolean).map((x) => T.parsePitch(x));
    const got = list(given), want = list(q.answer);
    if (got.length !== want.length) return false;
    const rise = (l) => l.slice(1).map((p, i) => T.diatonic(p) - T.diatonic(l[i])).join();
    if (q.input === 'signs') return names(got).join() === names(want).join();
    if (q.input === 'sequence') return names(got).join() === names(want).join() && rise(got) === rise(want);
    const low = (l) => names([l.slice().sort((a, b) => T.semitone(a) - T.semitone(b))[0]])[0];
    return names(got).sort().join() === names(want).sort().join() && low(got) === low(want);
  }

  M.harmony = { question, handles, written, cadence, cadenceSpec, numeralsFor, fit, KEYS, CADENCES: Object.keys(CADENCES), SHIFTS, FIGURES };
})();
