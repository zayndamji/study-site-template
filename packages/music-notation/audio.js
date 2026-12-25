/* ==========================================================================
   music-notation / audio — Web Audio synthesis (no samples). Sound starts only
   from a user gesture, one player at a time, and stops when the page is hidden.
   API: Study.music.timeline(spec, opts) → { events, clicks, length }   (pure)
        Study.music.audio = { supported(), play(timeline, o), stop(), playing() }
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory;

  /**
   * The order bars are played in: repeat signs are followed (once, or once per ending number) and a
   * first/second ending is played only on its own pass.
   */
  function barOrder(meta) {
    const order = [];
    let start = 0, pass = 1, i = 0, left = meta.length * 12 + 12;
    const done = new Set();
    while (i < meta.length && left--) {
      const m = meta[i];
      if (m.start && i !== start) { start = i; pass = 1; }
      const volta = m.volta;
      if (volta && !volta.nums.includes(pass)) { i++; continue; }
      order.push(i);
      if (m.bar === ':|') {
        // inside an ending the sign repeats every time it is reached; a plain one repeats once
        if (volta || !done.has(i)) { done.add(i); pass++; i = start; continue; }
        start = i + 1; pass = 1;
      } else if (volta && volta.to && !(meta[i + 1] && meta[i + 1].volta)) { start = i + 1; pass = 1; }
      i++;
    }
    return order;
  }

  // loudness of each marking, relative to unmarked music
  const LEVELS = { ppp: 0.25, pp: 0.35, p: 0.5, mp: 0.7, mf: 0.85, f: 1.15, ff: 1.4, fff: 1.6, fp: 0.5, sfz: 1.4 };
  const STEPS = [0.25, 0.35, 0.5, 0.7, 0.85, 1, 1.15, 1.4, 1.6];

  /** Apply dynamics, hairpins, accents and staccato to the sounds of a schedule, then hold at fermatas. */
  function shade(events, clicks, marks, length) {
    marks.sort((a, b) => a.at - b.at);
    // level changes over time: [{ at, level }], a hairpin glides to the next marking (or two steps on)
    const points = [];
    let level = 1;
    marks.forEach((m, k) => {
      if (m.dynamic) { level = LEVELS[m.dynamic]; points.push({ at: m.at, level }); }
      if (m.hairpin) {
        const end = marks.slice(k + 1).find((x) => x.hairpinEnd);
        // a marking where the hairpin ends is the level it arrives at
        const stop = end ? (end.dynamic ? end.at : end.until) : length;
        const next = marks.slice(k + 1).find((x) => x.dynamic && x.at <= stop + 1e-9);
        let j = STEPS.reduce((best, v, q) => (Math.abs(v - level) < Math.abs(STEPS[best] - level) ? q : best), 0);
        j = Math.max(0, Math.min(STEPS.length - 1, j + (m.hairpin === '<' ? 2 : -2)));
        const to = next ? LEVELS[next.dynamic] : STEPS[j];
        points.push({ at: m.at, level }, { at: stop, level: to, glide: true });
        if (!next) level = to;
      }
    });
    points.sort((a, b) => a.at - b.at);
    const levelAt = (t) => {
      let v = 1;
      for (let k = 0; k < points.length; k++) {
        const p = points[k];
        if (p.at <= t + 1e-9) v = p.level;
        else { if (p.glide && k) v = points[k - 1].level + (p.level - points[k - 1].level) * (t - points[k - 1].at) / (p.at - points[k - 1].at); break; }
      }
      return v;
    };
    if (points.length) events.forEach((n) => { n.gain = levelAt(n.start); });
    events.forEach((n) => {
      if (n.accent) n.gain = (n.gain || 1) * 1.45;
      if (n.staccato) n.dur *= 0.5;
      delete n.accent; delete n.staccato;
    });
    // a fermata stretches the note and makes everything after it wait
    const holds = new Map();
    marks.forEach((m) => { if (m.fermata) { const key = m.until.toFixed(6); holds.set(key, { at: m.until, extra: Math.max((m.until - m.at) * 0.75, holds.has(key) ? holds.get(key).extra : 0) }); } });
    if (!holds.size) return length;
    const later = (t, inclusive) => [...holds.values()].reduce((a, x) => a + (x.at < t - 1e-6 || (inclusive && Math.abs(x.at - t) < 1e-6) ? x.extra : 0), t);
    const move = (x, a, b) => { const from = later(x[a], true); x[b] = later(x[a] + x[b], true) - from; x[a] = from; };
    events.forEach((n) => {
      move(n, 'start', 'dur');
      n.ids.forEach((id) => { const to = later(id.to, true); id.from = later(id.from, true); id.to = to; });
    });
    clicks.forEach((c) => { c.start = later(c.start, true); });
    return later(length, true);
  }

  /**
   * Seconds-based schedule of a score. opts: { tempo (beats per minute; the beat is the
   * metre's: a quarter, a dotted quarter in 6/8 …), a4, temperament, tonic, countIn, held }.
   * countIn: bars of clicks before the music, which then keep going under it. held: a frequency at
   * which notes without a pitch sound for their full length (a click cannot tell a half from a quarter).
   * Written ids match the data-ev ids of the engraving; ties are joined into one sound.
   */
  function timeline(spec, opts) {
    opts = opts || {};
    spec = M.parse.expand(spec);
    const sc = M.parse.score(spec);
    const tempo = Number(spec.tempo || opts.tempo) || 96;
    const beat = sc.time ? sc.time.beat : T.WHOLE / 4;
    const sec = (ticks) => ticks / beat * 60 / tempo;
    const tonic = spec.tonic || opts.tonic || T.spell(sc.key.tonic, false);
    const tune = { a4: spec.a4 || opts.a4, temperament: spec.temperament || opts.temperament, tonic };
    const voices = [];
    let id = 0;
    sc.staves.forEach((st) => st.voices.forEach((v) => {
      voices.push({ clef: st.clef, bars: v.bars.map((b) => b.events.map((e) => ({ e, id: id++ }))) });
    }));
    const order = barOrder(sc.meta);
    const barLength = sc.meta.map((m, i) => Math.max(0, ...voices.map((v) => (v.bars[i] || []).reduce((a, x) => a + x.e.ticks, 0))));
    const events = [], clicks = [], marks = [];
    const offsets = M.parse.barNumbers(spec, sc).offsets;
    let at = 0;
    const open = voices.map(() => new Map());        // tied notes still sounding, per voice
    order.forEach((bi) => {
      voices.forEach((v, vi) => {
        let t = at;
        (v.bars[bi] || []).forEach(({ e, id }) => {
          if (e.dynamic || e.hairpin || e.hairpinEnd || e.fermata) {
            marks.push({ at: sec(t), until: sec(t + e.ticks), dynamic: e.dynamic, hairpin: e.hairpin, hairpinEnd: e.hairpinEnd, fermata: e.fermata });
          }
          const notes = [];
          const next = new Map();
          if (e.type === 'note') {
            e.pitches.forEach((p) => {
              const key = p.x ? 'x' : T.spell(p);
              const held = open[vi].get(key);
              if (held) { held.dur += sec(e.ticks); held.ids.push({ id, from: sec(t), to: sec(t + e.ticks) }); }
              if (!held) {
                const n = { start: sec(t), dur: sec(e.ticks), freq: p.x ? opts.held || null : T.frequency(p, tune), ids: [{ id, from: sec(t), to: sec(t + e.ticks) }] };
                if (e.accent) n.accent = true;
                if (e.staccato && !e.tie) n.staccato = true;
                events.push(n);
                notes.push(n);
                if (e.tie) next.set(key, n);
              } else if (e.tie) next.set(key, held);
            });
          }
          open[vi] = next;
          t += e.ticks;
        });
      });
      const time = sc.meta[bi].time;
      const step = time ? time.beat : T.WHOLE / 4;
      // a pickup (or the second half of a split bar) counts from its place in a full bar
      const offset = offsets[bi] || (time && barLength[bi] < time.length && bi === 0 ? time.length - barLength[bi] : 0);
      for (let t = 0; t < barLength[bi] + offset; t += step) if (t >= offset) clicks.push({ start: sec(at + t - offset), accent: t === 0 });
      at += barLength[bi];
    });
    const total = shade(events, clicks, marks, sec(at));
    if (opts.countIn && sc.time) {
      const lead = sec(sc.time.length * opts.countIn);
      events.forEach((n) => { n.start += lead; n.ids.forEach((x) => { x.from += lead; x.to += lead; }); });
      clicks.forEach((c) => { c.start += lead; });
      const before = [];
      for (let t = 0; t < sc.time.length * opts.countIn; t += sc.time.beat) before.push({ start: sec(t), accent: t % sc.time.length === 0 });
      return { events, clicks: before.concat(clicks), length: lead + total, tempo, countIn: lead };
    }
    return { events, clicks, length: total, tempo, countIn: 0 };
  }

  // ---------- playback ----------
  let ctx = null, current = null;
  const AC = () => window.AudioContext || window.webkitAudioContext;
  const supported = () => !!AC();

  function tone(out, freq, start, dur, level) {
    const env = ctx.createGain();
    const loud = ctx.createGain();
    loud.gain.value = level === undefined ? 1 : level;
    env.connect(loud); loud.connect(out);
    const end = start + Math.max(0.06, dur);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(0.22, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.11, start + Math.min(0.35, dur * 0.8));
    env.gain.setValueAtTime(0.11, Math.max(start + 0.02, end - 0.07));
    env.gain.linearRampToValueAtTime(0.0001, end);
    [[1, 'triangle', 1], [2, 'sine', 0.22], [3, 'sine', 0.08]].forEach(([mult, type, level]) => {
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq * mult;
      g.gain.value = level;
      osc.connect(g); g.connect(env);
      osc.start(start); osc.stop(end + 0.02);
    });
  }
  function click(out, start, freq, level) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(level, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.05);
    osc.connect(g); g.connect(out);
    osc.start(start); osc.stop(start + 0.06);
  }

  /** The largest number of notes sounding together. */
  function mostAtOnce(events) {
    return Math.max(1, ...events.map((n) => events.filter((m) => m.start <= n.start && n.start < m.start + m.dur).length));
  }

  function stop() {
    const p = current;
    if (!p) return;
    current = null;
    clearInterval(p.timer);
    try { p.master.disconnect(); } catch (e) { /* already gone */ }
    p.lit.forEach((id) => p.onNote && p.onNote(id, false));
    if (p.onEnd) p.onEnd();
  }

  /**
   * o: { volume 0..1, metronome, onNote(id, on), onEnd() }. Call from a click or key handler.
   * Returns false when the browser has no audio.
   */
  function play(line, o) {
    o = o || {};
    stop();
    if (!supported()) return false;
    try {
      ctx = ctx || new (AC())();
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { return false; }
    const master = ctx.createGain();
    // one note peaks near 0.2, so more than about four at once would clip at full volume
    master.gain.value = (o.volume === undefined ? 0.7 : o.volume) * Math.min(1, 4.5 / mostAtOnce(line.events));
    master.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.08;
    line.events.forEach((n) => {
      if (n.freq) tone(master, n.freq, t0 + n.start, n.dur, n.gain);
      else click(master, t0 + n.start, 620, 0.35);
    });
    if (o.metronome || line.countIn) line.clicks.forEach((c) => click(master, t0 + c.start, c.accent ? 1800 : 1200, c.accent ? 0.16 : 0.09));
    const marks = [];
    line.events.forEach((n) => marks.push(...n.ids));
    const p = current = { master, lit: new Set(), onNote: o.onNote, onEnd: o.onEnd };
    p.timer = setInterval(() => {
      const t = ctx.currentTime - t0;
      if (t > line.length + 0.15) { stop(); return; }
      const on = new Set(marks.filter((m) => t >= m.from && t < m.to).map((m) => m.id));
      if (!p.onNote) return;
      p.lit.forEach((id) => { if (!on.has(id)) p.onNote(id, false); });
      on.forEach((id) => { if (!p.lit.has(id)) p.onNote(id, true); });
      p.lit = on;
    }, 25);
    return true;
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', stop);
  }

  M.barOrder = barOrder;
  M.timeline = timeline;
  M.audio = { supported, play, stop, mostAtOnce, playing: () => !!current };
})();
