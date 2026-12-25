/* ==========================================================================
   music-notation / exercises — seeded question generators (no DOM). The same
   spec and seed always give the same questions.
   API: Study.music.generate(spec, seed) → [{ kind, show, sound, answer, choices, … }]
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory;

  const DEFAULT_TYPES = {
    interval: ['m2', 'M2', 'm3', 'M3', 'P4', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'],
    triad: ['major', 'minor', 'diminished', 'augmented'],
    scale: ['major', 'natural-minor', 'harmonic-minor', 'melodic-minor'],
    key: ['C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Ab'],
    inversion: ['major', 'minor'],
    cadence: ['authentic', 'half', 'plagal', 'deceptive'],
  };
  const DEFAULT_CELLS = { simple: ['q', 'e e', 'q', 'e s s', 's s e', 'h', 'r/q', 'q. e'], compound: ['q.', 'e e e', 'q e', 'e q', 'r/q.', 'e e s s'] };
  const TYPES = ['note', 'interval', 'triad', 'scale', 'key', 'rhythm', 'roman', 'inversion', 'cadence'];

  const pick = (rand, list) => list[Math.floor(rand() * list.length)];
  function shuffle(rand, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  /** The answer plus n − 1 other values from the pool, shuffled. */
  const options = (rand, answer, pool, n) => shuffle(rand, [answer].concat(shuffle(rand, pool.filter((x) => x !== answer)).slice(0, n - 1)));

  const RANGES = { treble: ['C4', 'A5'], bass: ['E2', 'C4'], alto: ['D3', 'B4'], tenor: ['B2', 'G4'], 'treble-8': ['C3', 'A4'] };
  function pool(spec, clef) {
    const range = spec.range || RANGES[clef] || RANGES.treble;
    const lo = T.diatonic(T.parsePitch(range[0])), hi = T.diatonic(T.parsePitch(range[1]));
    const out = [];
    for (let d = lo; d <= hi; d++) out.push(T.pitch(d % 7, 0, Math.floor(d / 7)));
    return out;
  }
  function randomPitch(rand, spec, clef) {
    const p = pick(rand, pool(spec, clef));
    if (spec.accidentals && rand() < 0.45) p.alter = rand() < 0.5 ? -1 : 1;
    return p;
  }
  const notes = (list, dur) => list.map((p) => T.spell(p) + '/' + dur).join(' ');
  const together = (list, dur) => '[' + list.map((p) => T.spell(p)).join(' ') + ']/' + dur;
  const simple = (list) => list.every((p) => Math.abs(p.alter) <= 1);

  /** One bar of rhythm built from cells that each fill whole beats. */
  function makeRhythm(rand, time, cells) {
    const info = T.timeInfo(time);
    const size = (cell) => M.parse.voice(M.parse.rhythm(cell)).bars[0].events.reduce((a, e) => a + e.ticks, 0);
    let left = info.length;
    const out = [];
    while (left > 0) {
      const at = info.length - left;
      // a cell starts on a beat and does not cover more than the bar has left
      const fit = cells.filter((c) => { const z = size(c); return z <= left && (at % info.beat === 0 || z <= info.beat - at % info.beat); });
      if (!fit.length) { out.push('r/s'); left -= T.WHOLE / 16; continue; }
      const c = pick(rand, fit);
      out.push(c);
      left -= size(c);
    }
    return out.join(' ');
  }
  /** Count string of one rhythm: notes only, rests in brackets. */
  function countLine(src, time, words) {
    const info = T.timeInfo(time);
    let t = 0;
    return M.parse.voice(M.parse.rhythm(src), { time: info }).bars[0].events.map((e) => {
      const c = T.countAt(t, info, words);
      t += e.ticks;
      return e.type === 'rest' ? '(' + c + ')' : c;
    }).join(' ');
  }

  function question(rand, spec) {
    if (M.harmony.handles(spec)) return M.harmony.question(rand, spec, { pick, options, randomPitch });
    const type = spec.type, hear = spec.mode === 'hear', write = spec.answer === 'write';
    const clef = pick(rand, spec.clefs || [spec.clef || 'treble']);
    const n = spec.choices || 4;
    const types = spec.types || DEFAULT_TYPES[type];
    const q = { type, clef, hear, write, octave: false };

    if (type === 'note') {
      const p = randomPitch(rand, spec, clef);
      const names = spec.accidentals ? [0, 1, 2, 3, 4, 5, 6].flatMap((s) => [-1, 0, 1].map((a) => T.spell(T.pitch(s, a, 4), false))) : ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
      q.pitch = T.spell(p);
      q.answer = write ? T.spell(p) : T.spell(p, false);
      q.show = write ? null : { clef, music: notes([p], 'w') };
      // by ear the note follows a reference C in the same octave
      q.sound = { clef, music: hear ? 'C' + p.octave + '/h ' + notes([p], 'h') : notes([p], 'w'), tempo: 80 };
      q.choices = write ? null : spec.accidentals ? options(rand, q.answer, names, n) : names;
    } else if (type === 'interval') {
      let lo, hi, name, tries = 0;
      do {
        name = pick(rand, types);
        lo = randomPitch(rand, spec, clef);
        hi = T.transpose(lo, name);
      } while (!simple([hi]) && ++tries < 60);
      q.from = T.spell(lo);
      q.interval = name;
      q.answer = write ? T.spell(hi) : name;
      q.show = { clef, music: notes(write ? [lo] : [lo, hi], write ? 'w' : 'h') };
      q.sound = { clef, music: notes([lo, hi], 'h') + ' ' + together([lo, hi], 'w'), tempo: 80 };
      q.choices = write ? null : types.length <= 8 || spec.choices ? options(rand, name, types, spec.choices || types.length) : options(rand, name, types, 6);
    } else if (type === 'triad') {
      let tones, quality, tries = 0;
      do {
        quality = pick(rand, types);
        const root = randomPitch(rand, spec, clef);
        tones = T.chord(root, quality, spec.inversions ? Math.floor(rand() * T.CHORDS[quality].length) : 0);
      } while (!simple(tones) && ++tries < 60);
      // an inversion can reach past the range: bring the chord down or up by octaves
      tones = M.harmony.fit(tones, ...(spec.range || RANGES[clef] || RANGES.treble).map((p) => T.diatonic(T.parsePitch(p))));
      q.answer = quality;
      q.show = { clef, music: together(tones, 'w') };
      q.sound = { clef, music: notes(tones, 'q') + ' ' + together(tones, 'h'), tempo: 88 };
      q.choices = options(rand, quality, types, types.length);
    } else if (type === 'scale') {
      let tones, name, tries = 0;
      do {
        name = pick(rand, types);
        const root = randomPitch(rand, Object.assign({ range: clef === 'bass' ? ['G2', 'D3'] : clef === 'treble' ? ['C4', 'G4'] : ['C3', 'G3'] }), clef);
        tones = T.scale(root, name);
      } while (!simple(tones) && ++tries < 60);
      q.answer = name;
      q.show = { clef, music: notes(tones, 'q') };
      q.sound = { clef, music: notes(tones, 'q'), tempo: 160 };
      q.choices = options(rand, name, types, Math.min(types.length, spec.choices || 5));
    } else if (type === 'key') {
      const key = pick(rand, types);
      const k = T.parseKey(key);
      const tonic = T.pitch(k.tonic.step, k.tonic.alter, clef === 'bass' ? 2 : 4);
      q.minor = k.mode === 'minor';
      q.answer = k.name;
      q.show = { clef, key, music: 'r/w' };
      q.sound = { clef, key, music: notes(T.scale(tonic, q.minor ? 'harmonic-minor' : 'major'), 'q'), tempo: 160 };
      // by ear the signature cannot be asked: a C sounds first, then the scale with no signature shown
      if (hear) q.sound = { clef, music: 'C' + tonic.octave + '/h r/h | ' + notes(T.scale(tonic, q.minor ? 'harmonic-minor' : 'major'), 'q'), tempo: 160 };
      const same = types.filter((t) => (T.parseKey(t).mode === 'minor') === q.minor);
      const rest = (q.minor ? DEFAULT_TYPES.key.map((t) => T.keyFromFifths(T.parseKey(t).fifths, true)) : DEFAULT_TYPES.key).filter((t) => !same.includes(t));
      q.choices = options(rand, k.name, same.length >= n ? same : same.concat(rest), n);
    } else {
      const time = spec.time || '4/4';
      const cells = spec.cells || DEFAULT_CELLS[T.timeInfo(time).compound ? 'compound' : 'simple'];
      const seen = new Map();
      for (let tries = 0; seen.size < n && tries < 200; tries++) {
        const r = makeRhythm(rand, time, cells);
        const line = countLine(r, time, spec.countWords);
        if (!seen.has(line)) seen.set(line, r);
      }
      const all = [...seen.keys()];
      const right = all[0];
      q.time = time;
      q.answer = right;
      q.choices = shuffle(rand, all);
      q.rhythms = Object.fromEntries(seen);
      q.show = { time, rhythm: seen.get(right), counts: false };
      q.sound = { time, rhythm: seen.get(right), tempo: spec.tempo || 80 };
    }
    return q;
  }

  /** Generate spec.count questions (default 6) from a seed (default spec.seed, else 1). */
  function generate(spec, seed) {
    if (!TYPES.includes(spec.type)) throw new Error('unknown exercise type: ' + spec.type);
    const rand = T.random(seed === undefined ? spec.seed || 1 : seed);
    const out = [];
    const count = spec.count || 6;
    let last = '';
    for (let tries = 0; out.length < count && tries < count * 20; tries++) {
      const q = question(rand, spec);
      const sig = JSON.stringify([q.answer, q.show, q.from, q.key, q.root]);
      if (sig === last) continue;               // no identical question twice in a row
      last = sig;
      out.push(q);
    }
    return out;
  }

  /** Whether a given answer is right. Keyboard input accepts any spelling of the pitch. */
  function isRight(q, given, byKey) {
    if (q.input) return M.harmony.written(q, given);
    if (q.write && byKey) return T.midi(given) === T.midi(q.answer);
    return given === q.answer;
  }

  Object.assign(M, { generate, isRight, countLine, makeRhythm, EXERCISES: TYPES, DEFAULT_TYPES, RANGES });
})();
