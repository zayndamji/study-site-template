/* ==========================================================================
   music-notation / describe — the text that names a score for screen readers.
   API: Study.music.describe(spec, opts) → string
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory;

  // ---------- text description (the SVG's accessible name) ----------
  const WORDS = {
    clefs: { treble: 'treble clef', bass: 'bass clef', alto: 'alto clef', tenor: 'tenor clef', 'treble-8': 'treble clef sounding an octave lower', none: 'rhythm line' },
    durations: { w: 'whole', h: 'half', q: 'quarter', e: 'eighth', s: 'sixteenth' },
    accidentals: { '-2': 'double flat', '-1': 'flat', 0: '', 1: 'sharp', 2: 'double sharp' },
    modes: { major: 'major', ionian: 'ionian', minor: 'minor', dorian: 'dorian', phrygian: 'phrygian', lydian: 'lydian', mixolydian: 'mixolydian', aeolian: 'aeolian', locrian: 'locrian' },
    descKey: '{tonic} {mode}', descTime: '{time} time', descStaff: 'Staff {n}: {clef}.', descOne: '{clef}', descVoice: 'Voice {n}:', descBar: 'Bar {n}: {notes}.',
    descNote: '{pitch} {duration}', descChord: 'chord {pitches} {duration}', descRest: '{duration} rest', descDotted: 'dotted {duration}', descTied: '{note}, tied', descTuplet: '{note} in a group of {n}', descRhythm: '{duration} note',
    descPickup: 'Pickup: {notes}.', descEnding: 'Ending {n}.', descRepeatStart: 'Repeat starts.', descRepeatEnd: 'Repeat.',
    descClef: '{clef}, {note}', descDynamic: '{level}, {note}', descCresc: 'getting louder from {note}', descDim: 'getting softer from {note}', descHairpinEnd: '{note}, end of the change in loudness',
    descFermata: '{note} with a pause', descStaccato: '{note}, detached', descAccent: '{note}, accented', descSpan: 'bracket {label} starts: {note}', descSpanEnd: '{note}, bracket ends',
  };
  function describe(spec, opts) {
    opts = opts || {};
    const W = Object.assign({}, WORDS, opts.words || {});
    const f = (key, v) => String(W[key]).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
    spec = M.parse.expand(spec);
    const sc = M.parse.score(spec);
    // accidentals are spoken as words; H/B naming already has a word for B flat
    const spoken = (p) => (opts.noteNames === 'german' && p.step === 6 && p.alter === -1 ? T.noteName(p, 'german', opts)
      : T.noteName({ step: p.step, alter: 0, octave: p.octave }, opts.noteNames, opts) + (p.alter ? ' ' + W.accidentals[p.alter] : ''));
    const name = (p) => spoken(p) + ' ' + p.octave;
    const out = [];
    const head = [];
    if (sc.staves.length === 1) head.push(f('descOne', { clef: W.clefs[sc.staves[0].clef] }));
    if (spec.key && spec.key !== 'none') head.push(f('descKey', { tonic: spoken(sc.key.tonic), mode: W.modes[sc.key.mode] }));
    if (sc.time) head.push(f('descTime', { time: sc.time.parts.join('+') + '/' + sc.time.den }));
    if (head.length) out.push(head.join(', ') + '.');
    sc.staves.forEach((st, si) => {
      if (sc.staves.length > 1) out.push(f('descStaff', { n: si + 1, clef: W.clefs[st.clef] }));
      st.voices.forEach((v, vi) => {
        if (st.voices.length > 1) out.push(f('descVoice', { n: vi + 1 }));
        const numbers = M.parse.barNumbers(spec, sc).numbers;
        v.bars.forEach((b, bi) => {
          const meta = sc.meta[bi] || {};
          if (!vi && meta.start) out.push(W.descRepeatStart);
          if (!vi && meta.volta && meta.volta.from) out.push(f('descEnding', { n: meta.volta.nums.join(', ') }));
          const notes = b.events.map((e) => {
            let d = W.durations[e.base];
            if (e.dots) d = f('descDotted', { duration: d });
            let t = e.type === 'rest' ? f('descRest', { duration: d })
              : e.pitches[0].x ? f('descRhythm', { duration: d })
                : e.pitches.length > 1 ? f('descChord', { pitches: e.pitches.map(name).join(' '), duration: d })
                  : f('descNote', { pitch: name(e.pitches[0]), duration: d });
            if (e.tuplet) t = f('descTuplet', { note: t, n: e.tuplet.num });
            if (e.tie) t = f('descTied', { note: t });
            if (e.staccato) t = f('descStaccato', { note: t });
            if (e.accent) t = f('descAccent', { note: t });
            if (e.fermata) t = f('descFermata', { note: t });
            if (e.dynamic) t = f('descDynamic', { level: e.dynamic, note: t });
            if (e.hairpin) t = f(e.hairpin === '<' ? 'descCresc' : 'descDim', { note: t });
            if (e.hairpinEnd) t = f('descHairpinEnd', { note: t });
            (e.spanStart || []).forEach((label) => { t = f('descSpan', { label, note: t }); });
            if (e.spanEnd) t = f('descSpanEnd', { note: t });
            if (e.newClef) t = f('descClef', { clef: W.clefs[e.newClef], note: t });
            const extra = [e.chord, e.roman, e.roman2, e.note].concat(e.lyrics || []).filter(Boolean).join(' ');
            return extra ? t + ' (' + extra + ')' : t;
          });
          if (numbers[bi] === 0) out.push(f('descPickup', { notes: notes.join(', ') }));
          else out.push(f('descBar', { n: numbers[bi] === undefined ? bi + 1 : numbers[bi], notes: notes.join(', ') }));
          if (!vi && meta.bar === ':|') out.push(W.descRepeatEnd);
        });
      });
    });
    return out.join(' ');
  }

  M.describe = describe;
  M.WORDS = WORDS;
})();
