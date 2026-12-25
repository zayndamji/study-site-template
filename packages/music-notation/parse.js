/* ==========================================================================
   music-notation / parse — the compact note syntax and the score spec.
   build.py mirrors this file; keep the two in step (tests share cases).
   API: Study.music.parse = { voice, text, score, barProblems }
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory;

  const CLEFS = ['treble', 'bass', 'alto', 'tenor', 'treble-8', 'none'];
  const DEFAULT_TUPLET = { 2: 3, 3: 2, 4: 3, 5: 4, 6: 4, 7: 4, 9: 8 };
  const PITCH = /^([A-G])(##|bb|#|b|x|n)?(\d)?([!?])?/;
  const DUR = /^\/(16|w|h|q|e|s|1|2|4|8)(\.{0,2})/;
  const ALTER = { bb: -2, b: -1, n: 0, '#': 1, '##': 2, x: 2 };
  const MARKS = { '@': 'chord', _: 'lyric', $: 'roman', '^': 'finger' };

  /**
   * Parse one voice. state = { key, time } (parsed) applies to its first bar.
   * → { bars: [{ events, bar, start, key?, time? }] }; throws Error("… near \"…\"").
   */
  function voice(src, state) {
    const s = String(src === undefined || src === null ? '' : src);
    let i = 0, dur = 'q', octave = 4, tuplet = null, tupletId = 0, slur = 0;
    let time = state && state.time !== undefined ? state.time : null;
    const bars = [];
    let cur = { events: [], bar: '|', start: false };
    const fail = (msg) => { throw new Error(msg + ' near "' + s.slice(i, i + 16) + '"'); };
    const eat = (re) => { const m = re.exec(s.slice(i)); if (m) i += m[0].length; return m; };
    const push = () => { bars.push(cur); cur = { events: [], bar: '|', start: false }; };

    const readPitch = () => {
      if (s[i] === 'x' && !/^x\d/.test(s.slice(i))) { i++; return { x: true, step: 6, alter: 0, octave: 4 }; }
      const m = eat(PITCH);
      if (!m) fail('expected a note');
      if (m[3] !== undefined) octave = +m[3];
      const p = { step: T.LETTERS.indexOf(m[1]), alter: ALTER[m[2]] || 0, octave };
      if (m[4] === '!') p.force = true;
      if (m[4] === '?') p.paren = true;
      return p;
    };

    while (i < s.length) {
      if (eat(/^\s+/)) continue;
      let m;
      if ((m = eat(/^(:\|:|:\||\|:|\|\||\|\]|\|)/))) {
        if (tuplet) fail('a tuplet cannot cross a barline');
        const k = m[1];
        if (k === '|:') { if (cur.events.length) push(); cur.start = true; continue; }
        if (!cur.events.length && !bars.length) continue;
        if (!cur.events.length) { const last = bars[bars.length - 1]; if (k !== '|') last.bar = k === ':|:' ? ':|' : k; if (k === ':|:') cur.start = true; continue; }
        cur.bar = k === ':|:' ? ':|' : k;
        push();
        if (k === ':|:') cur.start = true;
        continue;
      }
      if ((m = eat(/^K:([A-G][#b]?(?:m(?![a-z])|[a-z]+)?|none)/))) { T.parseKey(m[1]); cur.key = m[1]; continue; }
      if ((m = eat(/^M:(\S+)/))) { time = T.timeInfo(m[1]); cur.time = m[1]; continue; }
      if ((m = eat(/^\{(\d)(?::(\d))?/))) {
        if (tuplet) fail('tuplets cannot be nested');
        const num = +m[1], den = m[2] ? +m[2] : DEFAULT_TUPLET[num];
        if (!den || num < 2) fail('unknown tuplet');
        tuplet = { num, den, id: ++tupletId };
        continue;
      }
      if (s[i] === '}') { if (!tuplet) fail('unexpected "}"'); tuplet = null; i++; continue; }
      if (s[i] === ';') { const last = cur.events[cur.events.length - 1]; if (last) last.beamBreak = true; i++; continue; }

      const ev = { type: 'note', pitches: [] };
      while (s[i] === '(') { ev.slurStart = (ev.slurStart || 0) + 1; slur++; i++; }
      if (s[i] === 'r') { ev.type = 'rest'; i++; }
      else if (s[i] === 'R') { ev.type = 'rest'; ev.full = true; i++; }
      else if (s[i] === '[') {
        i++;
        for (;;) {
          eat(/^\s+/);
          if (s[i] === ']') { i++; break; }
          if (i >= s.length) fail('unclosed chord');
          ev.pitches.push(readPitch());
        }
        if (!ev.pitches.length) fail('empty chord');
      } else ev.pitches.push(readPitch());
      if ((m = eat(DUR))) dur = m[1] + m[2];
      else if (s[i] === '/') fail('unknown duration');
      for (;;) {
        if (s[i] === '~') { ev.tie = true; i++; }
        else if (s[i] === '*') { ev.highlight = true; i++; }
        else if (s[i] === '(') { ev.slurStart = (ev.slurStart || 0) + 1; slur++; i++; }
        else if (s[i] === ')') { if (!slur) fail('unexpected ")"'); slur--; ev.slurEnd = (ev.slurEnd || 0) + 1; i++; }
        else if (MARKS[s[i]] && s[i + 1] === '"') {
          const end = s.indexOf('"', i + 2);
          if (end < 0) fail('unclosed text');
          ev[MARKS[s[i]]] = s.slice(i + 2, end); i = end + 1;
        } else break;
      }
      if (i < s.length && !/[\s|:}{;]/.test(s[i])) fail('unexpected "' + s[i] + '"');
      const m2 = /^(16|w|h|q|e|s|1|2|4|8)(\.*)$/.exec(dur);
      ev.base = { 1: 'w', 2: 'h', 4: 'q', 8: 'e', 16: 's' }[m2[1]] || m2[1];
      ev.dots = m2[2].length;
      ev.ticks = T.duration(dur, tuplet);
      if (ev.full) { ev.base = 'w'; ev.dots = 0; ev.ticks = time ? time.length : T.WHOLE; }
      if (tuplet) ev.tuplet = tuplet;
      cur.events.push(ev);
    }
    if (tuplet) fail('unclosed tuplet');
    if (slur) fail('unclosed slur');
    if (cur.events.length) push();
    return { bars };
  }

  const TEXT_KEYS = ['clef', 'key', 'time', 'tempo', 'pickup', 'title', 'bars', 'description'];
  /** "key: G\ntime: 3/4\nD4/q E4 F#4 |" → a spec object. A line "clef: bass" after music starts a new staff. */
  function text(src) {
    const spec = {};
    let staff = null;
    const staves = [];
    let pendingClef = null;
    String(src).split('\n').forEach((line) => {
      const m = /^\s*([a-z]+)\s*:(?![|\S])\s*(.*)$/.exec(line);
      if (m && TEXT_KEYS.includes(m[1])) {
        if (m[1] === 'clef') { pendingClef = m[2].trim(); staff = null; return; }
        let v = m[2].trim();
        if (m[1] === 'tempo') v = Number(v);
        if (m[1] === 'pickup') v = v === 'true';
        spec[m[1]] = v;
        return;
      }
      if (!line.trim()) return;
      if (!staff) { staff = { clef: pendingClef || 'treble', music: '' }; staves.push(staff); }
      staff.music += line.trim() + ' ';
    });
    if (staves.length === 1) { spec.music = staves[0].music.trim(); spec.clef = staves[0].clef; } else spec.staves = staves;
    return spec;
  }

  /** Rhythm shorthand ("q e e | {3 e e e} r/q") → the same bars written on unpitched "x" notes. */
  function rhythm(src) {
    // alternatives that are passed through: quoted text, K:/M: marks and a tuplet opening "{3" or "{3:2"
    return String(src).replace(/("[^"]*"|[KM]:\S+|\{\d(?::\d)?)|(^|[\s|;}(])(16|w|h|q|e|s|8|4|2|1)(?![^.~*)(@_$^\s|;}])/g,
      (all, keep, pre, dur) => (keep ? all : pre + 'x/' + dur));
  }

  /** A {rhythm, syllables?} shorthand → an ordinary spec on a one-line staff. */
  function expand(spec) {
    if (typeof spec.rhythm !== 'string') return spec;
    let music = rhythm(spec.rhythm);
    if (spec.syllables) {
      const words = String(spec.syllables).trim().split(/\s+/);
      let k = 0;
      music = music.replace(/(x\/(?:16|w|h|q|e|s|8|4|2|1)\.*)/g, (m) => (k < words.length ? (words[k] === '_' ? (k++, m) : m + '_"' + words[k++] + '"') : m));
    }
    const out = Object.assign({ counts: true }, spec, { music, clef: spec.clef || 'none' });
    delete out.rhythm; delete out.syllables;
    return out;
  }

  /** Normalise a spec → { staves: [{clef, lines, voices: [{bars}]}], meta: [{key, time, bar, start}], key, time }. */
  function score(input) {
    const spec = expand(input);
    const raw = spec.staves || [spec];
    if (!Array.isArray(raw) || !raw.length) throw new Error('"staves" must be a non-empty list');
    const key = T.parseKey(spec.key), time = T.timeInfo(spec.time);
    const staves = raw.map((st, n) => {
      const clef = st.clef || 'treble';
      if (!CLEFS.includes(clef)) throw new Error('unknown clef: ' + clef);
      const list = st.voices || [st.music];
      if (!Array.isArray(list) || !list.length || list.length > 2) throw new Error('"voices" must hold one or two strings');
      return {
        clef, lines: clef === 'none' ? 1 : 5,
        voices: list.map((v, k) => {
          if (typeof v !== 'string') throw new Error('staff ' + (n + 1) + ' needs a "music" string');
          try { return voice(v, { time }); } catch (e) { throw new Error('staff ' + (n + 1) + ' voice ' + (k + 1) + ': ' + e.message); }
        }),
      };
    });
    const count = Math.max(...staves.map((s) => Math.max(...s.voices.map((v) => v.bars.length))));
    const lead = staves[0].voices[0].bars;
    const meta = [];
    let k = key, tm = time;
    for (let i = 0; i < count; i++) {
      const b = lead[i] || { bar: '|' };
      const m = { bar: b.bar, start: !!b.start };
      if (b.key) { m.newKey = true; m.oldFifths = k.fifths; k = T.parseKey(b.key); }
      if (b.time) { m.newTime = true; tm = T.timeInfo(b.time); }
      m.key = k; m.time = tm;
      meta.push(m);
    }
    // whole-bar rests take the length of the bar they stand in
    staves.forEach((s) => s.voices.forEach((v) => v.bars.forEach((b, i) => b.events.forEach((e) => { if (e.full && meta[i].time) e.ticks = meta[i].time.length; }))));
    return { staves, meta, key, time };
  }

  /**
   * Bars whose durations do not add up: [{ bar, staff, voice, got, want }] in quarter notes
   * (want null: the voice has a different number of bars).
   */
  function barProblems(spec, sc) {
    sc = sc || score(spec);
    spec = expand(spec);
    const out = [];
    if (spec.bars === 'free') return out;
    const count = sc.meta.length;
    sc.staves.forEach((s, si) => s.voices.forEach((v, vi) => {
      if (v.bars.length !== count) out.push({ bar: v.bars.length, staff: si + 1, voice: vi + 1, got: String(v.bars.length), want: null, count });
      v.bars.forEach((b, i) => {
        const time = sc.meta[i].time;
        if (!time) return;
        const got = b.events.reduce((a, e) => a + e.ticks, 0);
        const short = got < time.length && spec.pickup && (i === 0 || i === v.bars.length - 1);
        if (got !== time.length && !short) out.push({ bar: i + 1, staff: si + 1, voice: vi + 1, got: T.quarters(got), want: T.quarters(time.length) });
      });
    }));
    return out;
  }

  M.parse = { voice, text, score, barProblems, rhythm, expand, CLEFS };
})();
