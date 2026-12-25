/* ==========================================================================
   music-notation / widgets — staff figures with playback, piano keyboard,
   interval/chord/scale explorer, circle of fifths, rhythm display and
   generated exercises. See README.md for the markup.
   Saved state: "mn:<id>" per exercise, "mn:volume". Events: core 'quiz:answer'.
   ========================================================================== */
(function () {
  'use strict';
  const M = Study.music, T = M.theory;
  const O = Study.options('music-notation');
  const str = (v, vals) => String(v === undefined ? '' : v).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const t = (key, vals) => str(O[key], vals);
  const word = (map, k) => (O[map] && O[map][k] !== undefined ? O[map][k] : k);
  const h = (...a) => Study.h(...a);
  const SVGNS = 'http://www.w3.org/2000/svg';
  let uid = 0;

  // ---------- naming ----------
  function engraveOptions(spec, extra) {
    const system = (spec && spec.noteNames) || O.noteNames || 'letter';
    const names = system === 'solfege' ? O.solfegeNames : system === 'german' ? O.germanNames : O.letterNames;
    return Object.assign({ noteNames: system, names, countWords: O.countWords, words: O.descriptionWords }, extra || {});
  }
  const noteName = (p, spec, octave) => T.noteName(p, engraveOptions(spec).noteNames, Object.assign(engraveOptions(spec), { octave: !!octave }));
  const keyName = (key, spec) => { const k = T.parseKey(key); return t('keyName', { tonic: noteName(k.tonic, spec), mode: word('modeNames', k.mode) }); };
  const intervalName = (code) => {
    const i = /^([A-Za-z]+)(\d+)$/.exec(code);
    const number = (O.intervalNumbers || [])[+i[2] - 1] || i[2];
    return t('intervalName', { quality: word('intervalQualities', i[1]), number });
  };

  // ---------- the staff ----------
  /**
   * Draw a score into `box` and keep it fitted to the box's width.
   * → { set(spec), light(id, on), svg, layout }
   */
  function staff(box, spec, opts) {
    opts = opts || {};
    box.classList.add('mn-staff');
    const scale = (Number(O.staffSize) || 9) / 10;
    let current = spec, seen = 0;
    const api = { box, svg: null, layout: null };
    function draw() {
      const room = box.clientWidth || 640;
      seen = box.clientWidth;
      const eopts = engraveOptions(current, Object.assign({ width: room / scale }, opts.engrave));
      const out = M.engrave(current, eopts);
      api.layout = out;
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + out.width + ' ' + out.height);
      svg.setAttribute('width', Math.round(out.width * scale));
      svg.setAttribute('height', Math.round(out.height * scale));
      svg.setAttribute('class', 'mn-svg');
      // decorative: an input widget names the value itself
      if (opts.hidden) svg.setAttribute('aria-hidden', 'true');
      else svg.setAttribute('role', 'img');
      const label = opts.label !== undefined ? opts.label : current.description || M.describe(current, eopts);
      if (!opts.hidden) svg.setAttribute('aria-label', (current.title ? current.title + '. ' : '') + label);
      svg.innerHTML = out.svg;
      api.svg = svg;
      box.replaceChildren(svg);
      // only a score that is wider than the page becomes a focusable scrolling region
      if (out.width * scale > room + 1) {
        box.setAttribute('tabindex', '0');
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', t('scrollLabel'));
      } else { box.removeAttribute('tabindex'); box.removeAttribute('role'); box.removeAttribute('aria-label'); }
    }
    api.set = (next) => { current = next; draw(); };
    api.light = (id, on) => {
      const g = api.svg && api.svg.querySelector('[data-ev="' + id + '"]');
      if (g) g.classList.toggle('mn-playing', on);
    };
    draw();
    if (window.ResizeObserver) {
      let queued = false;
      new ResizeObserver(() => {
        if (queued || Math.abs(box.clientWidth - seen) < 2) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; draw(); });
      }).observe(box);
    }
    return api;
  }

  // ---------- playback controls ----------
  const volume = () => Number(Study.store.get('mn:volume', O.volume));

  const HELD_TONE = 440;   // the pitch of an unpitched rhythm in an ear question

  /** A play/stop button (and optional tempo, metronome and volume controls). */
  function player(getSpec, view, o) {
    o = o || {};
    const bar = h('div', { class: 'controls mn-player' });
    const btn = h('button', { type: 'button', class: 'btn primary mn-play', text: o.label || t('playLabel') });
    bar.append(btn);
    let tempo = null, metro = null, mine = false;
    if (o.controls) {
      const spec = getSpec();
      tempo = h('input', { type: 'number', min: 30, max: 300, step: 1, value: spec.tempo || O.tempo, class: 'mn-tempo' });
      metro = h('input', { type: 'checkbox' });
      metro.checked = spec.metronome !== undefined ? !!spec.metronome : !!O.metronome;
      const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: volume(), class: 'mn-volume' });
      vol.addEventListener('change', () => Study.store.set('mn:volume', Number(vol.value)));
      bar.append(h('label', { class: 'field' }, h('span', { text: t('tempoLabel') }), tempo),
        h('label', { class: 'field' }, h('span', { text: t('volumeLabel') }), vol),
        h('label', { class: 'mn-check' }, metro, h('span', { text: t('metronomeLabel') })));
    }
    const reset = () => { mine = false; btn.textContent = o.label || t('playLabel'); };
    if (!M.audio.supported()) {
      btn.disabled = true;
      bar.append(h('span', { class: 'mn-noaudio', text: t('noAudio') }));
      return bar;
    }
    btn.addEventListener('click', () => {
      if (mine) { M.audio.stop(); return; }
      const spec = getSpec();
      const line = M.timeline(Object.assign({}, spec, tempo ? { tempo: Number(tempo.value) || spec.tempo } : {}),
        { tempo: O.tempo, a4: O.a4, temperament: O.temperament, countIn: o.countIn, held: o.held });
      const ok = M.audio.play(line, {
        volume: volume(), metronome: metro ? metro.checked : false,
        onNote: (id, on) => view && view.light(id, on),
        onEnd: reset,
      });
      if (ok) { mine = true; btn.textContent = t('stopLabel'); }
    });
    return bar;
  }

  /** Sound a few pitches now (from a click or key press). */
  function ping(pitches, o) {
    o = o || {};
    const events = pitches.map((p, i) => ({ start: o.spread ? i * o.spread : 0, dur: o.dur || 0.7, freq: T.frequency(p, { a4: o.a4 || O.a4, temperament: o.temperament || O.temperament, tonic: o.tonic }), ids: [] }));
    M.audio.play({ events, clicks: [], length: Math.max(...events.map((e) => e.start + e.dur)) }, { volume: volume() });
  }

  // ---------- reading a widget's spec ----------
  function readSpec(host) {
    const el = host.querySelector(':scope > script[type="application/json"], :scope > script[type="text/plain"]');
    if (!el) return {};
    return el.type === 'text/plain' ? M.parse.text(el.textContent) : JSON.parse(el.textContent);
  }
  const fail = (host, err) => { host.append(h('p', { class: 'mn-error', text: t('errorLabel', { message: err.message }) })); };

  // ---------- score and rhythm figures ----------
  function mountScore(host, spec) {
    const box = h('div');
    host.append(box);
    if (spec.title) host.insertBefore(h('p', { class: 'mn-title', text: spec.title }), box);
    const view = staff(box, spec);
    if (spec.play !== false && O.play !== false) host.append(player(() => spec, view, { controls: spec.controls !== false }));
    if (spec.caption) host.append(h('p', { class: 'mn-caption', text: spec.caption }));
    host.mn = view;
  }
  const mountRhythm = (host, spec) => mountScore(host, M.parse.expand(Object.assign({ time: '4/4' }, spec)));

  // ---------- piano keyboard ----------
  const BLACK = { 1: 1, 3: 1, 6: 1, 8: 1, 10: 1 };
  /** o: { from, to, labels: 'none'|'c'|'all', spec, onPress(pitch, midi) } → { el, mark(midis) } */
  function keyboard(o) {
    const lo = T.midi(o.from || 'C4'), hi = T.midi(o.to || 'B5');
    const keys = h('div', { class: 'mn-keys' });
    const scroll = h('div', { class: 'mn-kbscroll' }, keys);
    const buttons = new Map();
    let whites = 0;
    for (let m = lo; m <= hi; m++) if (!BLACK[m % 12]) whites++;
    let w = 0, focus = Math.max(lo, Math.min(hi, 60));
    for (let m = lo; m <= hi; m++) {
      const black = !!BLACK[m % 12];
      const p = T.fromMidi(m);
      const alt = T.fromMidi(m, true);
      const name = noteName(p, o.spec, true) + (black ? ' ' + t('orLabel') + ' ' + noteName(alt, o.spec, true) : '');
      const labels = o.labels || 'c';
      const show = labels === 'all' ? noteName(p, o.spec) : labels === 'c' && m % 12 === 0 ? noteName(p, o.spec, true) : '';
      const b = h('button', { type: 'button', class: 'mn-key ' + (black ? 'mn-black' : 'mn-white'), tabindex: m === focus ? 0 : -1, 'aria-label': name, 'data-midi': m },
        h('span', { class: 'mn-dot', 'aria-hidden': 'true' }), h('span', { class: 'mn-klabel', 'aria-hidden': 'true', text: show }));
      b.style.setProperty('--x', black ? w : w++);
      b.addEventListener('click', () => { move(m, false); o.onPress(T.fromMidi(m), m); });
      buttons.set(m, b);
      keys.append(b);
    }
    keys.style.setProperty('--n', whites);
    function move(m, doFocus) {
      if (!buttons.has(m)) return;
      buttons.get(focus).tabIndex = -1;
      focus = m;
      buttons.get(m).tabIndex = 0;
      if (doFocus !== false) buttons.get(m).focus();
    }
    keys.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 12, PageDown: -12 }[e.key];
      if (step) { e.preventDefault(); move(Math.max(lo, Math.min(hi, focus + step))); }
      if (e.key === 'Home') { e.preventDefault(); move(lo); }
      if (e.key === 'End') { e.preventDefault(); move(hi); }
    });
    keys.setAttribute('role', 'group');
    keys.setAttribute('aria-label', t('keyboardLabel'));
    // where the keys do not fit, the scrolling box itself is focusable and named
    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        const wide = scroll.scrollWidth > scroll.clientWidth + 1;
        if (wide) { scroll.setAttribute('tabindex', '0'); scroll.setAttribute('role', 'group'); scroll.setAttribute('aria-label', t('keyboardScrollLabel')); }
        else ['tabindex', 'role', 'aria-label'].forEach((a) => scroll.removeAttribute(a));
      }).observe(scroll);
    }
    return {
      el: scroll,
      mark(midis) {
        buttons.forEach((b, m) => {
          const on = midis.includes(m);
          b.classList.toggle('mn-marked', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      },
    };
  }

  const fmtNumber = (v, places) => Number(v).toFixed(places).replace(/\.0+$/, '');

  function mountKeyboard(host, spec) {
    const show = spec.readout || O.readout;
    const tune = { a4: spec.a4 || O.a4, temperament: spec.temperament || O.temperament, tonic: spec.tonic || 'C' };
    const out = h('div', { class: 'out mn-readout', 'aria-live': 'polite' }, h('span', { class: 'mn-hint', text: t('keyboardHint') }));
    const box = h('div');
    let view = null, last = null;
    const clefFor = (m) => (spec.clef && spec.clef !== 'auto' ? spec.clef : m >= 60 ? 'treble' : 'bass');
    function describe() {
      if (!last) return;
      const { p, m } = last;
      const hz = T.frequency(p, tune);
      const rows = [];
      if (show.includes('note')) rows.push([t('noteLabel'), noteName(p, spec, true) + (BLACK[m % 12] ? ' ' + t('orLabel') + ' ' + noteName(T.fromMidi(m, true), spec, true) : '')]);
      if (show.includes('frequency')) rows.push([t('frequencyLabel'), t('hertz', { value: fmtNumber(hz, 2) })]);
      if (show.includes('wavelength')) rows.push([t('wavelengthLabel'), t('metres', { value: fmtNumber(T.wavelength(hz, spec.speed || O.speedOfSound), 3) })]);
      if (tune.temperament !== 'equal') rows.push([t('centsLabel'), t('cents', { value: (T.cents(T.frequency(p, { a4: tune.a4 }), hz) >= 0 ? '+' : '') + T.cents(T.frequency(p, { a4: tune.a4 }), hz).toFixed(1) })]);
      out.replaceChildren(...rows.map(([k, v]) => h('span', { class: 'mn-pair' }, h('span', { class: 'k', text: k }), ' ', h('span', { text: v }))));
    }
    const kb = keyboard({
      from: spec.from, to: spec.to, labels: spec.labels || O.keyLabels, spec,
      onPress(p, m) {
        last = { p, m };
        if (spec.sound !== false) ping([p], tune);
        kb.mark([m]);
        describe();
        if (view) view.set({ clef: clefFor(m), music: T.spell(p) + '/w' });
      },
    });
    const row = h('div', { class: 'controls' });
    if (spec.temperaments) {
      const sel = h('select', null, ['equal', 'just', 'pythagorean'].map((v) => h('option', { value: v, text: word('temperamentNames', v) })));
      sel.value = tune.temperament;
      sel.addEventListener('change', () => { tune.temperament = sel.value; describe(); if (last) ping([last.p], tune); });
      row.append(h('label', { class: 'field' }, h('span', { text: t('temperamentLabel', { tonic: noteName(T.parsePitch(tune.tonic), spec) }) }), sel));
    }
    host.append(kb.el, out);
    if (row.childNodes.length) host.append(row);
    if (spec.staff !== false) {
      host.append(box);
      view = staff(box, { clef: clefFor(60), music: 'r/w', description: t('emptyStaff') }, { engrave: { minTop: -30, minBottom: 70 } });
    }
    if (spec.marked) kb.mark(spec.marked.map((x) => T.midi(x)));
  }

  // ---------- interval / chord / scale explorer ----------
  const ROOTS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const EXPLORE = {
    interval: () => ['P1', 'm2', 'M2', 'm3', 'M3', 'P4', 'A4', 'd5', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'],
    chord: () => Object.keys(T.CHORDS),
    scale: () => Object.keys(T.SCALES).filter((k) => k !== 'ionian' && k !== 'aeolian'),
  };
  const DEFAULT_PICK = { interval: 'M3', chord: 'major', scale: 'major' };
  const typeName = (kind, type) => (kind === 'interval' ? intervalName(type) : word(kind === 'chord' ? 'chordNames' : 'scaleNames', type));

  function mountExplore(host, spec) {
    const kind = EXPLORE[spec.kind] ? spec.kind : 'interval';
    const types = spec.types || EXPLORE[kind]();
    const root = T.parsePitch(spec.root || 'C4');
    const state = { root: T.spell(root, false), type: spec.type || (types.includes(DEFAULT_PICK[kind]) ? DEFAULT_PICK[kind] : types[0]), inversion: spec.inversion || 0 };
    const select = (label, values, names, value, on) => {
      const sel = h('select', null, values.map((v, i) => h('option', { value: v, text: names[i] })));
      sel.value = value;
      sel.addEventListener('change', () => { on(sel.value); update(); });
      return h('label', { class: 'field' }, h('span', { text: label }), sel);
    };
    const roots = ROOTS.includes(state.root) ? ROOTS : [state.root].concat(ROOTS);
    const controls = h('div', { class: 'controls' },
      select(t('rootLabel'), roots, roots.map((r) => noteName(T.parsePitch(r), spec)), state.root, (v) => { state.root = v; }),
      select(t(kind === 'interval' ? 'intervalLabel' : kind === 'chord' ? 'chordLabel' : 'scaleLabel'), types, types.map((x) => typeName(kind, x)), state.type, (v) => { state.type = v; }));
    if (kind === 'chord') {
      const inv = select(t('inversionLabel'), [0, 1, 2, 3], O.inversionNames || [], state.inversion, (v) => { state.inversion = +v; });
      controls.append(inv);
    }
    const out = h('div', { class: 'out mn-readout', 'aria-live': 'polite' });
    const box = h('div');
    const kbBox = h('div');
    host.append(controls, out, box);
    let pitches = [], current = null, view = null;
    const clef = spec.clef || (root.octave < 4 ? 'bass' : 'treble');
    const build = { interval: (b, x) => T.transpose(b, x), chord: (b, x) => T.chord(b, x), scale: (b, x) => T.scale(b, x) }[kind];
    function update() {
      const base = T.parsePitch(state.root, root.octave);
      // a few types cannot be written on a remote root (they would need triple flats or sharps)
      const typeSelect = controls.querySelectorAll('select')[1];
      [...typeSelect.options].forEach((opt) => { try { build(base, opt.value); opt.disabled = false; } catch (e) { opt.disabled = true; } });
      if (typeSelect.selectedOptions[0].disabled) { typeSelect.value = [...typeSelect.options].find((opt) => !opt.disabled).value; state.type = typeSelect.value; }
      let rows;
      if (kind === 'interval') {
        const top = T.transpose(base, state.type);
        pitches = [base, top];
        const info = T.interval(base, top);
        const hz = pitches.map((p) => T.frequency(p, { a4: spec.a4 || O.a4 }));
        rows = [[t('notesLabel'), pitches.map((p) => noteName(p, spec, true)).join(' – ')], [t('nameLabel'), intervalName(state.type)],
          [t('semitonesLabel'), String(info.semitones)], [t('ratioLabel'), (hz[1] / hz[0]).toFixed(3)]];
      } else if (kind === 'chord') {
        const n = T.CHORDS[state.type].length;
        const sel = controls.querySelectorAll('select')[2];
        sel.options[3].hidden = sel.options[3].disabled = n < 4;
        if (state.inversion >= n) { state.inversion = 0; sel.value = 0; }
        pitches = T.chord(base, state.type, state.inversion);
        rows = [[t('notesLabel'), pitches.map((p) => noteName(p, spec, true)).join(' ')], [t('nameLabel'), t('chordFull', { root: noteName(base, spec), quality: word('chordNames', state.type), inversion: (O.inversionNames || [])[state.inversion] || '' })]];
      } else {
        pitches = T.scale(base, state.type);
        rows = [[t('notesLabel'), pitches.map((p) => noteName(p, spec)).join(' ')],
          [t('stepsLabel'), pitches.slice(1).map((p, i) => T.interval(pitches[i], p).semitones).join(' ')]];
      }
      out.replaceChildren(...rows.map(([k, v]) => h('span', { class: 'mn-pair' }, h('span', { class: 'k', text: k }), ' ', h('span', { text: v }))));
      const list = (d) => pitches.map((p) => T.spell(p) + '/' + d).join(' ');
      const chordTok = '[' + pitches.map((p) => T.spell(p)).join(' ') + ']';
      current = { clef, tempo: spec.tempo || (kind === 'scale' ? 140 : 80), music: kind === 'scale' ? list('q') : kind === 'chord' ? chordTok + '/w' : list('h') + ' ' + chordTok + '/w' };
      if (view) view.set(current);
      if (spec.keyboard !== false) {
        const kb = keyboard({ from: 'C' + root.octave, to: 'B' + (root.octave + 1), labels: spec.labels || O.keyLabels, spec, onPress: (p) => ping([p], {}) });
        kb.mark(pitches.map((p) => T.midi(p)));
        kbBox.replaceChildren(kb.el);
      }
    }
    update();
    view = staff(box, current);
    const bar = player(() => current, view, {});
    host.append(bar, kbBox);
  }

  // ---------- circle of fifths ----------
  function mountFifths(host, spec) {
    const ring = h('div', { class: 'mn-circle', role: 'group', 'aria-label': t('circleLabel') });
    const out = h('div', { class: 'out mn-readout', 'aria-live': 'polite' });
    const box = h('div');
    const entries = T.circle();
    const start = T.parseKey(spec.key || 'C');
    let index = ((start.fifths % 12) + 12) % 12, minor = start.mode === 'minor', view = null, current = null;
    const major = (name) => noteName(T.parsePitch(name), spec);
    const minorName = (name) => t('minorShort', { note: noteName(T.parsePitch(name.slice(0, -1)), spec) });
    const buttons = entries.map((e) => {
      const b = h('button', { type: 'button', class: 'mn-fifth', tabindex: -1, 'data-i': e.index },
        h('span', { class: 'mn-maj', text: major(e.major) + (e.alt ? '/' + major(e.alt.major) : '') }),
        h('span', { class: 'mn-min', text: minorName(e.minor) + (e.alt ? '/' + minorName(e.alt.minor) : '') }));
      const a = e.index * Math.PI / 6;
      b.style.left = (50 + 40 * Math.sin(a)).toFixed(2) + '%';
      b.style.top = (50 - 40 * Math.cos(a)).toFixed(2) + '%';
      b.addEventListener('click', () => select(e.index));
      ring.append(b);
      return b;
    });
    ring.addEventListener('keydown', (ev) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
      if (!step) return;
      ev.preventDefault();
      select((index + step + 12) % 12);
      buttons[index].focus();
    });
    const toggle = h('button', { type: 'button', class: 'btn', text: t('minorToggle') });
    toggle.addEventListener('click', () => { minor = !minor; select(index); });
    function select(i) {
      index = i;
      const e = entries[i];
      buttons.forEach((b, k) => {
        b.tabIndex = k === i ? 0 : -1;
        b.setAttribute('aria-pressed', k === i ? 'true' : 'false');
        b.classList.toggle('mn-near', k === (i + 1) % 12 || k === (i + 11) % 12);
      });
      toggle.setAttribute('aria-pressed', String(minor));
      const signs = (f) => signText({ key: T.keyFromFifths(f) }, spec);
      const name = minor ? e.minor : e.major;
      const full = (x) => keyName(minor ? x.minor : x.major, spec) + ': ' + signs(x.fifths);
      const rows = [[t('keyLabel'), full(e) + (e.alt ? ' ' + t('orLabel') + ' ' + full(e.alt) : '')],
        [t(minor ? 'relativeMajorLabel' : 'relativeMinorLabel'), keyName(minor ? e.major : e.minor, spec)],
        [t('neighboursLabel'), [(i + 11) % 12, (i + 1) % 12].map((k) => keyName(minor ? entries[k].minor : entries[k].major, spec)).join(', ')]];
      out.replaceChildren(...rows.map(([k, v]) => h('span', { class: 'mn-pair' }, h('span', { class: 'k', text: k }), ' ', h('span', { text: v }))));
      const tonic = T.parseKey(name).tonic;
      const scale = T.scale(T.pitch(tonic.step, tonic.alter, 4), minor ? 'natural-minor' : 'major');
      current = { key: name, music: scale.map((p) => T.spell(p) + '/q').join(' '), tempo: 150 };
      if (view) view.set(current);
    }
    host.append(h('div', { class: 'mn-fifths-wrap' }, ring, h('div', { class: 'mn-fifths-side' }, h('div', { class: 'controls' }, toggle), out)), box);
    select(index);
    view = staff(box, current);
    host.append(player(() => current, view, {}));
  }

  // ---------- exercises ----------
  function choiceText(q, code, spec) {
    if (q.type === 'note') return noteName(T.parsePitch(code), spec);
    if (q.type === 'interval') return intervalName(code);
    if (q.type === 'triad') return word('chordNames', code);
    if (q.type === 'scale') return word('scaleNames', code);
    if (q.type === 'key') return keyName(code, spec);
    return code;
  }
  function promptText(q, spec) {
    if (q.write) {
      return q.type === 'interval' ? t('writeInterval', { interval: intervalName(q.interval), note: noteName(T.parsePitch(q.from), spec, true) })
        : t('writeNote', { note: noteName(T.parsePitch(q.pitch), spec, true), clef: word('clefNames', q.clef) });
    }
    const cap = q.type[0].toUpperCase() + q.type.slice(1);
    return q.type === 'key' ? t(q.minor ? 'askKeyMinor' : 'askKeyMajor') : t((q.hear ? 'hear' : 'ask') + cap);
  }

  /** A key signature in words that does not name the key. */
  function signText(show, spec) {
    const f = T.parseKey(show.key).fifths;
    if (!f) return t('noSigns');
    const list = T.signature(f).map((s) => noteName(T.pitch(s.step, s.alter, 4), spec)).join(' ');
    return t(Math.abs(f) === 1 ? (f > 0 ? 'oneSharp' : 'oneFlat') : (f > 0 ? 'sharps' : 'flats'), { n: Math.abs(f), list });
  }

  /** Staff input for "write" questions: click a line or space, or use the arrow keys. */
  function staffInput(q, spec, onSubmit) {
    const clefBottom = { treble: 30, 'treble-8': 23, bass: 18, alto: 24, tenor: 22 }[q.clef];
    let d = clefBottom + 4, alter = 0;
    const pitch = () => T.pitch(((d % 7) + 7) % 7, alter, Math.floor(d / 7));
    const wrap = h('div', { class: 'mn-input', tabindex: 0, role: 'slider', 'aria-label': t('staffInputLabel'), 'aria-valuemin': clefBottom - 6, 'aria-valuemax': clefBottom + 14 });
    const box = h('div');
    wrap.append(box);
    const given = q.from ? T.spell(T.parsePitch(q.from)) + '/w ' : '';
    const music = () => ({ clef: q.clef, music: given + T.spell(pitch()) + '/w*' });
    const view = staff(box, music(), { hidden: true, engrave: { minTop: -32, minBottom: 74 } });
    const sync = () => {
      view.set(music());
      wrap.setAttribute('aria-valuenow', d);
      wrap.setAttribute('aria-valuetext', noteName(pitch(), spec, true));
    };
    const move = (next) => { d = Math.max(clefBottom - 6, Math.min(clefBottom + 14, next)); sync(); };
    wrap.addEventListener('click', (e) => {
      const svg = view.svg.getBoundingClientRect();
      const y = (e.clientY - svg.top) * view.layout.height / svg.height - view.layout.tops[0][0];
      // clef "treble-8" is written an octave above where it sounds, like the engraving
      move(clefBottom + Math.round((40 - y) / 5));
    });
    const accs = [[-1, 'flatLabel'], [0, 'naturalLabel'], [1, 'sharpLabel']];
    const buttons = accs.map(([a, key]) => {
      const b = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(a === 0), text: t(key) });
      b.addEventListener('click', () => setAlter(a));
      return b;
    });
    const setAlter = (a) => { alter = a; buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(accs[i][0] === a))); sync(); };
    wrap.addEventListener('keydown', (e) => {
      const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 7, PageDown: -7 }[e.key];
      if (step) { e.preventDefault(); move(d + step); }
      else if (e.key === 'b' || e.key === '-') setAlter(-1);
      else if (e.key === 'n' || e.key === '0') setAlter(0);
      else if (e.key === '#' || e.key === '+') setAlter(1);
      else if (e.key === 'Enter') { e.preventDefault(); onSubmit(T.spell(pitch())); }
    });
    const go = h('button', { type: 'button', class: 'btn primary', text: t('checkLabel') });
    go.addEventListener('click', () => onSubmit(T.spell(pitch())));
    sync();
    return h('div', null, h('p', { class: 'how', text: t('staffInputHelp') }), wrap, h('div', { class: 'controls' }, buttons, go));
  }

  /** Whether a given answer code is right for a question. Keyboard input accepts any spelling of the pitch. */
  function isRight(q, given, byKey) {
    if (q.write && byKey) return T.midi(given) === T.midi(q.answer);
    return given === q.answer;
  }

  function mountQuiz(host, spec) {
    const id = host.dataset.id || '';
    const skey = 'mn:' + id;
    let st = Object.assign({ seed: spec.seed || 1, answers: {}, at: 0 }, (id && Study.store.get(skey, {})) || {});
    let questions = M.generate(spec, st.seed);
    const save = () => { if (id) Study.store.set(skey, st); };
    const byKey = spec.input === 'keys';
    const body = h('div', { class: 'mn-qbody' });
    const status = h('p', { class: 'mn-score-line', 'aria-live': 'polite' });
    const feedback = h('p', { class: 'mn-verdict', 'aria-live': 'polite' });
    const nav = h('div', { class: 'controls mn-nav' });
    const prev = h('button', { type: 'button', class: 'btn', text: t('prevLabel') });
    const next = h('button', { type: 'button', class: 'btn', text: t('nextLabel') });
    const reset = h('button', { type: 'button', class: 'btn', text: t('resetLabel') });
    const fresh = h('button', { type: 'button', class: 'btn', text: t('newSetLabel') });
    nav.append(prev, next, reset, fresh);
    host.append(status, body, feedback, nav);

    function score() {
      const done = Object.keys(st.answers).length;
      const right = questions.filter((q, i) => i in st.answers && isRight(q, st.answers[i], byKey)).length;
      status.textContent = t('scoreLine', { number: st.at + 1, total: questions.length, right, answered: done });
    }
    function verdict(q, given) {
      const ok = isRight(q, given, byKey);
      const answer = q.write ? noteName(T.parsePitch(q.answer), spec, true)
        : q.type === 'rhythm' && q.hear ? t('optionLabel', { n: q.choices.indexOf(q.answer) + 1 }) : choiceText(q, q.answer, spec);
      feedback.className = 'mn-verdict ' + (ok ? 'ok' : 'no');
      feedback.textContent = ok ? t('rightText', { answer }) : t('wrongText', { answer });
    }
    function answer(q, i, given) {
      if (i in st.answers) return;
      st.answers[i] = given;
      save();
      if (id) Study.emit('quiz:answer', { id, index: i, correct: isRight(q, given, byKey), source: 'music-notation' });
      show(true);
    }
    function show(after) {
      M.audio.stop();
      st.at = Math.max(0, Math.min(questions.length - 1, st.at));
      const q = questions[st.at], i = st.at, done = i in st.answers;
      const promptId = 'mn-q' + ++uid;
      body.replaceChildren(h('p', { class: 'mn-prompt', id: promptId, tabindex: -1, text: promptText(q, spec) }));
      feedback.textContent = '';
      feedback.className = 'mn-verdict';
      const figure = (what, label) => {
        const box = h('div');
        body.append(box);
        return staff(box, what, label === undefined ? undefined : { label });
      };
      let view = null;
      const rhythmPick = q.type === 'rhythm' && q.hear;
      if (q.write) {
        if (done) figure({ clef: q.clef, music: (q.from ? T.spell(T.parsePitch(q.from)) + '/w ' : '') + q.answer + '/w*' });
        else if (byKey) {
          if (q.from) figure(q.show);
          const base = T.parsePitch(q.answer);
          const kb = keyboard({ from: 'C' + (base.octave - 1), to: 'B' + (base.octave + 1), labels: 'none', spec, onPress: (p) => { ping([p], {}); answer(q, i, T.spell(p)); } });
          body.append(kb.el);
        } else body.append(staffInput(q, spec, (given) => answer(q, i, given)));
      } else {
        if (!q.hear || (done && !rhythmPick)) {
          // the accessible name lists what is written (pitches, rhythm), as a sighted reader sees it,
          // never the interval, chord, scale or key name that is being asked for
          view = figure(done && q.type === 'rhythm' ? Object.assign({}, q.show, { counts: true }) : q.show,
            q.type === 'key' && !done ? t('signatureOnly', { signs: signText(q.show, spec) }) : undefined);
        }
        if (rhythmPick && !done && t('countInHint')) body.append(h('p', { class: 'mn-hint', text: t('countInHint') }));
        if (q.hear) body.append(player(() => q.sound, view, Object.assign({ label: t('listenLabel') }, rhythmPick ? { countIn: 1, held: HELD_TONE } : null)));
        const group = h('div', { class: 'mn-choices' + (rhythmPick ? ' mn-rchoices' : ''), role: 'group', 'aria-labelledby': promptId });
        q.choices.forEach((code, k) => {
          const b = h('button', { type: 'button', class: 'btn mn-choice', 'data-v': code });
          if (done) {
            b.setAttribute('aria-disabled', 'true');
            if (code === q.answer) b.classList.add('right');
            else if (code === st.answers[i]) b.classList.add('wrong');
            if (code === st.answers[i]) b.setAttribute('aria-pressed', 'true');
          }
          b.addEventListener('click', () => answer(q, i, code));
          group.append(b);
          const mark = done && (code === q.answer || code === st.answers[i])
            ? h('span', { class: 'mn-mark', 'aria-hidden': 'true', text: t(code === q.answer ? 'rightMark' : 'wrongMark') }) : null;
          if (rhythmPick) b.append(h('span', { class: 'mn-letter' }, mark, mark ? ' ' : null, t('optionLabel', { n: k + 1 })), h('div'));
          else b.append(...(mark ? [mark] : []), choiceText(q, code, spec));
        });
        body.append(group);
        if (rhythmPick) {
          group.querySelectorAll('.mn-choice').forEach((b) => {
            const view2 = staff(b.lastElementChild, { time: q.time, rhythm: q.rhythms[b.dataset.v], counts: done, barNumbers: false });
            view2.box.removeAttribute('tabindex');
          });
        }
      }
      if (done) verdict(q, st.answers[i]);
      prev.disabled = i === 0;
      next.disabled = i === questions.length - 1;
      score();
      if (after) body.querySelector('.mn-prompt').focus({ preventScroll: true });
    }
    prev.addEventListener('click', () => { st.at--; save(); show(); });
    next.addEventListener('click', () => { st.at++; save(); show(); });
    reset.addEventListener('click', () => { st.answers = {}; st.at = 0; save(); show(); });
    fresh.addEventListener('click', () => { st = { seed: st.seed + 1, answers: {}, at: 0 }; questions = M.generate(spec, st.seed); save(); show(); });
    show();
  }

  // ---------- wiring ----------
  const KINDS = { 'mn-score': mountScore, 'mn-rhythm': mountRhythm, 'mn-keyboard': mountKeyboard, 'mn-explore': mountExplore, 'mn-fifths': mountFifths, 'mn-quiz': mountQuiz };
  function mount(host) {
    if (!host || host.dataset.mnDone) return;
    const cls = Object.keys(KINDS).find((c) => host.classList.contains(c));
    if (!cls) return;
    host.dataset.mnDone = '1';
    try { KINDS[cls](host, readSpec(host)); } catch (err) { fail(host, err); }
  }

  Object.assign(M, { mount, staff, keyboard, player, isRight, noteName, intervalName, keyName });
  Study.define('music-notation', {
    enhance(root) { Study.$$(root, Object.keys(KINDS).map((c) => '.' + c).join(', ')).forEach(mount); },
  });
})();
