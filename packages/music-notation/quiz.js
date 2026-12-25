/* ==========================================================================
   music-notation / quiz — the exercise widget: questions from exercises.js,
   choices, staff and keyboard input, saved answers.
   ========================================================================== */
(function () {
  'use strict';
  const M = Study.music, T = M.theory;
  const { O, t, word, h, signText, noteName, keyName, intervalName, staff, player, keyboard, ping } = M.ui;
  const isRight = M.isRight;
  const CLEF_BOTTOM = { treble: 30, 'treble-8': 23, bass: 18, alto: 24, tenor: 22 };
  const HELD_TONE = 440;   // the pitch of an unpitched rhythm in an ear question
  let uid = 0;

  // ---------- roman numerals as page text ----------
  /** "V65" → the numeral with its figures stacked; screen readers hear the label as written. */
  function romanHtml(code) {
    const l = T.label(code);
    if (!l || !l.columns.length) return h('span', { class: 'mn-rn', text: code });
    const shown = h('span', { 'aria-hidden': 'true' }, l.numeral + l.mark + l.major7,
      h('span', { class: 'mn-figs' }, l.columns[0].map((f) => h('span', { text: f }))), l.applied ? '/' + l.applied : null);
    return h('span', { class: 'mn-rn' }, shown, h('span', { class: 'mn-sr', text: code }));
  }
  function romanText(node, sentence, code) {
    const at = sentence.indexOf(code);
    if (at >= 0) node.replaceChildren(sentence.slice(0, at), romanHtml(code), sentence.slice(at + code.length));
  }

  /** The written answer as a score. */
  function answerSpec(q) {
    const list = q.answer.split(' ').filter(Boolean);
    if (q.input === 'signs') return { clef: q.clef, key: q.key, music: 'r/w' };
    if (q.input === 'sequence') return { clef: q.clef, music: list.map((p) => p + '/q').join(' ') };
    return { clef: q.clef, music: '[' + list.join(' ') + ']/w' };
  }

  /**
   * Staff input for several notes: a chord, a scale (one note after another) or a key signature.
   * Click a line or space to add a note; or move with the arrows and press Enter. Backspace removes.
   */
  function sequenceInput(q, spec, onSubmit) {
    const bottom = CLEF_BOTTOM[q.clef], floor = bottom - 7, ceil = bottom + 21;
    const signs = q.input === 'signs';
    let d = bottom + 4, alter = signs ? 1 : 0;
    const list = [];
    const at = () => T.pitch(((d % 7) + 7) % 7, alter, Math.floor(d / 7));
    const wrap = h('div', { class: 'mn-input mn-many', tabindex: 0, role: 'application', 'aria-label': t('sequenceInputLabel') });
    const box = h('div');
    const status = h('p', { class: 'mn-written', 'aria-live': 'polite' });
    wrap.append(box);
    const spelledName = (s) => noteName(T.parsePitch(s), spec, !signs);
    const music = () => {
      const cursor = T.spell(at());
      if (signs) return { clef: q.clef, music: cursor + '/w*', bars: 'free' };
      const notes = q.input === 'chord'
        ? (list.length ? '[' + list.join(' ') + ']/w ' : '') + cursor + '/w*'
        : list.map((p) => p + '/q').concat(cursor + '/q*').join(' ');
      return { clef: q.clef, music: notes, bars: 'free' };
    };
    const limits = { minTop: Math.min(-32, (bottom + 8 - ceil) * 5 - 8), minBottom: Math.max(74, (bottom + 8 - floor) * 5 + 8) };
    const view = staff(box, music(), { hidden: true, engrave: Object.assign({ signs: signs ? [] : null }, limits) });
    const sync = () => {
      view.engraveExtra.signs = signs ? list.slice() : null;
      view.set(music());
      status.textContent = t('cursorText', { note: spelledName(T.spell(at())), list: list.map(spelledName).join(' ') || t('nothingWritten') });
    };
    const move = (next) => { d = Math.max(floor, Math.min(ceil, next)); sync(); };
    const add = () => {
      const p = T.spell(at());
      const same = q.input === 'chord' ? list.indexOf(p) : -1;
      if (same >= 0) list.splice(same, 1);
      else if (list.length < 16) list.push(p);
      sync();
    };
    wrap.addEventListener('click', (e) => {
      const svg = view.svg.getBoundingClientRect();
      const y = (e.clientY - svg.top) * view.layout.height / svg.height - view.layout.tops[0][0];
      d = Math.max(floor, Math.min(ceil, bottom + Math.round((40 - y) / 5)));
      add();
    });
    const accs = signs ? [[-1, 'flatLabel'], [1, 'sharpLabel']] : [[-1, 'flatLabel'], [0, 'naturalLabel'], [1, 'sharpLabel']];
    const buttons = accs.map(([a, key]) => {
      const b = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(a === alter), text: t(key) });
      b.addEventListener('click', () => setAlter(a));
      return b;
    });
    const setAlter = (a) => {
      if (!accs.some((x) => x[0] === a)) return;
      alter = a;
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(accs[i][0] === a)));
      sync();
    };
    wrap.addEventListener('keydown', (e) => {
      const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 7, PageDown: -7 }[e.key];
      if (step) { e.preventDefault(); move(d + step); }
      else if (e.key === 'b' || e.key === '-') setAlter(-1);
      else if (e.key === 'n' || e.key === '0') setAlter(0);
      else if (e.key === '#' || e.key === '+') setAlter(1);
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); add(); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); list.pop(); sync(); }
    });
    const button = (label, on, cls) => { const b = h('button', { type: 'button', class: cls || 'btn', text: t(label) }); b.addEventListener('click', on); return b; };
    sync();
    return h('div', null, h('p', { class: 'how', text: t('sequenceInputHelp') }), wrap, status,
      h('div', { class: 'controls' }, buttons, button('addLabel', add), button('removeLabel', () => { list.pop(); sync(); }), button('checkLabel', () => onSubmit(list.join(' ')), 'btn primary')));
  }

  function choiceText(q, code, spec) {
    if (q.type === 'cadence') return word('cadenceNames', code);
    if (q.type === 'inversion') return (O.inversionNames || [])[+code] || code;
    if (q.type === 'roman') return code;
    if (q.type === 'note') return noteName(T.parsePitch(code), spec);
    if (q.type === 'interval') return intervalName(code);
    if (q.type === 'triad') return word('chordNames', code);
    if (q.type === 'scale') return word('scaleNames', code);
    if (q.type === 'key') return keyName(code, spec);
    return code;
  }
  function promptText(q, spec) {
    const keyText = () => keyName(q.key, spec);
    const clefText = () => word('clefNames', q.clef);
    if (q.input) {
      if (q.type === 'key') return t('writeSignature', { key: keyText(), clef: clefText() });
      if (q.type === 'roman') return t('writeRoman', { numeral: q.numeral, key: keyText(), clef: clefText() });
      const root = noteName(T.parsePitch(q.root), spec);
      if (q.type === 'scale') return t('writeScale', { root, scale: word('scaleNames', q.name), note: noteName(T.parsePitch(q.root), spec, true), clef: clefText() });
      return t('writeChord', { root, quality: word('chordNames', q.name), position: (O.inversionNames || [])[q.inversion] || '', clef: clefText() });
    }
    if (q.type === 'roman') return t(q.hear ? 'hearRoman' : 'askRoman', { key: keyText() });
    if (q.type === 'inversion') return t(q.hear ? 'hearInversion' : 'askInversion', { quality: word('chordNames', q.quality) });
    if (q.type === 'cadence') return t(q.hear ? 'hearCadence' : 'askCadence', { key: keyText() });
    if (q.write) {
      return q.type === 'interval' ? t('writeInterval', { interval: intervalName(q.interval), note: noteName(T.parsePitch(q.from), spec, true) })
        : t('writeNote', { note: noteName(T.parsePitch(q.pitch), spec, true), clef: word('clefNames', q.clef) });
    }
    const cap = q.type[0].toUpperCase() + q.type.slice(1);
    if (q.type === 'key') return q.hear ? t(q.minor ? 'hearKeyMinor' : 'hearKeyMajor') : t(q.minor ? 'askKeyMinor' : 'askKeyMajor');
    return t((q.hear ? 'hear' : 'ask') + cap);
  }

  /** Staff input for "write" questions: click a line or space, or use the arrow keys. */
  function staffInput(q, spec, onSubmit) {
    const clefBottom = CLEF_BOTTOM[q.clef];
    // the limits cover anything the exercise can ask (its range plus its largest interval), not just this answer
    const steps = q.type === 'interval' ? Math.max(...(spec.types || M.DEFAULT_TYPES.interval).map((x) => T.intervalSize(x).steps)) : 0;
    const range = (spec.range || M.RANGES[q.clef] || M.RANGES.treble).map((p) => T.diatonic(T.parsePitch(p)));
    const floor = Math.min(clefBottom - 7, range[0] - 2), ceil = Math.max(clefBottom + 14, range[1] + steps + 1);
    let d = clefBottom + 4, alter = 0;
    const pitch = () => T.pitch(((d % 7) + 7) % 7, alter, Math.floor(d / 7));
    const wrap = h('div', { class: 'mn-input', tabindex: 0, role: 'slider', 'aria-label': t('staffInputLabel'), 'aria-valuemin': floor, 'aria-valuemax': ceil });
    const box = h('div');
    wrap.append(box);
    const given = q.from ? T.spell(T.parsePitch(q.from)) + '/w ' : '';
    const music = () => ({ clef: q.clef, music: given + T.spell(pitch()) + '/w*' });
    const view = staff(box, music(), { hidden: true, engrave: { minTop: Math.min(-32, (clefBottom + 8 - ceil) * 5 - 8), minBottom: Math.max(74, (clefBottom + 8 - floor) * 5 + 8) } });
    const sync = () => {
      view.set(music());
      wrap.setAttribute('aria-valuenow', d);
      wrap.setAttribute('aria-valuetext', noteName(pitch(), spec, true));
    };
    const move = (next) => { d = Math.max(floor, Math.min(ceil, next)); sync(); };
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
      const answer = q.input ? (q.answer.split(' ').filter(Boolean).map((x) => noteName(T.parsePitch(x), spec, q.input !== 'signs')).join(' ') || t('noSigns'))
        : q.write ? noteName(T.parsePitch(q.answer), spec, true)
        : q.type === 'rhythm' && q.hear ? t('optionLabel', { n: q.choices.indexOf(q.answer) + 1 }) : choiceText(q, q.answer, spec);
      feedback.className = 'mn-verdict ' + (ok ? 'ok' : 'no');
      feedback.textContent = ok ? t('rightText', { answer }) : t('wrongText', { answer });
      if (q.type === 'roman' && !q.input) romanText(feedback, feedback.textContent, answer);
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
      if (q.input) {
        if (done) figure(answerSpec(q));
        else body.append(sequenceInput(q, spec, (given) => answer(q, i, given)));
      } else if (q.write) {
        if (done) figure({ clef: q.clef, music: (q.from ? T.spell(T.parsePitch(q.from)) + '/w ' : '') + q.answer + '/w*' });
        else if (byKey) {
          if (q.from) figure(q.show);
          const base = T.parsePitch(q.answer);
          const near = T.parsePitch(q.from || q.answer);
          const lowOct = Math.min(near.octave - 1, base.octave), highOct = Math.max(near.octave + 2, base.octave);
          const kb = keyboard({ from: 'C' + lowOct, to: 'B' + highOct, labels: 'c', spec, onPress: (p) => { ping([p], {}); answer(q, i, T.spell(p)); } });
          body.append(kb.el);
          // start where the named note is, not at the far left
          kb.show(T.midi(q.from ? q.from : 'C' + near.octave));
        } else body.append(staffInput(q, spec, (given) => answer(q, i, given)));
      } else {
        if (!q.hear || (done && !rhythmPick)) {
          // the accessible name lists what is written (pitches, rhythm), as a sighted reader sees it,
          // never the interval, chord, scale or key name that is being asked for
          // a heard key is never shown before the answer; its sound has a reference note and no signature
          if (!(done && q.type === 'key' && q.hear)) view = figure(done && q.type === 'rhythm' ? Object.assign({}, q.show, { counts: true }) : q.show,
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
          else if (q.type === 'roman') b.append(...(mark ? [mark] : []), romanHtml(code));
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
      // after answering a key heard by ear, show its signature
      if (done && q.type === 'key' && q.hear) figure({ clef: q.clef, key: q.answer, music: 'r/w' });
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

  M.ui.kinds['mn-quiz'] = mountQuiz;
})();
