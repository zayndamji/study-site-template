// node --test packages/music-notation/tests/music-notation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('..', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const Study = { options: () => ({}), define() {} };
const context = vm.createContext({ Study, window: { addEventListener() {} } });
for (const f of ['theory.js', 'parse.js', 'glyphs.js', 'engrave.js', 'draw.js', 'marks.js', 'describe.js', 'audio.js', 'exercises.js', 'harmony.js']) vm.runInContext(read(f), context, { filename: f });
const M = Study.music, T = M.theory;
const plain = (v) => JSON.parse(JSON.stringify(v));
const spelled = (list) => plain(list).map((p) => T.spell(p)).join(' ');

test('pitches, MIDI and names', () => {
  assert.equal(T.midi('C4'), 60);
  assert.equal(T.midi('A4'), 69);
  assert.equal(T.midi('B#3'), 60);
  assert.equal(T.midi('Cb4'), 59);
  assert.equal(T.noteName('Bb4', 'german'), 'B');
  assert.equal(T.noteName('B4', 'german'), 'H');
  assert.equal(T.noteName('F#4', 'solfege'), 'Fa♯');
  assert.equal(spelled(T.enharmonics('F#4')), 'Gb4');
  assert.equal(T.spell(T.fromMidi(61, true)), 'Db4');
});

test('intervals are named with quality', () => {
  const name = (a, b) => T.interval(a, b).short;
  assert.equal(name('C4', 'E4'), 'M3');
  assert.equal(name('E4', 'G4'), 'm3');
  assert.equal(name('C4', 'F#4'), 'A4');
  assert.equal(name('B3', 'F4'), 'd5');
  assert.equal(name('C4', 'C5'), 'P8');
  assert.equal(name('C4', 'Bbb4'), 'd7');
  assert.equal(name('C4', 'D5'), 'M9');
  assert.equal(T.interval('C4', 'E4').semitones, 4);
  assert.equal(T.spell(T.transpose('F#4', 'M3')), 'A#4');
  assert.equal(T.spell(T.transpose('Eb4', 'P5')), 'Bb4');
  assert.equal(T.spell(T.transpose('C4', 'm2', true)), 'B3');
  assert.throws(() => T.intervalSize('M5'));
});

test('scales and keys are spelled correctly', () => {
  assert.equal(spelled(T.scale('F4', 'major')), 'F4 G4 A4 Bb4 C5 D5 E5 F5');
  assert.equal(spelled(T.scale('A3', 'harmonic-minor')), 'A3 B3 C4 D4 E4 F4 G#4 A4');
  assert.equal(spelled(T.scale('D4', 'dorian')), 'D4 E4 F4 G4 A4 B4 C5 D5');
  assert.equal(T.parseKey('D').fifths, 2);
  assert.equal(T.parseKey('F#m').fifths, 3);
  assert.equal(T.parseKey('Eb').fifths, -3);
  assert.equal(T.parseKey('D dorian').fifths, 0);
  assert.throws(() => T.parseKey('G#'));
  assert.equal(plain(T.signature(3)).map((s) => T.LETTERS[s.step]).join(''), 'FCG');
  assert.equal(plain(T.signature(-2)).map((s) => T.LETTERS[s.step]).join(''), 'BE');
  const circle = plain(T.circle());
  assert.deepEqual(circle.map((e) => e.major).slice(0, 4), ['C', 'G', 'D', 'A']);
  assert.equal(circle[9].major, 'Eb');
  assert.equal(circle[6].alt.major, 'Gb');
});

test('chords, inversions and roman numerals', () => {
  assert.equal(spelled(T.chord('G3', 'dominant7')), 'G3 B3 D4 F4');
  assert.equal(spelled(T.chord('C4', 'major', 1)), 'E4 G4 C5');
  assert.equal(spelled(T.roman('V7', 'C').pitches), 'G4 B4 D5 F5');
  assert.equal(spelled(T.roman('ii6', 'G').pitches), 'C5 E5 A5');
  assert.equal(spelled(T.roman('vii°7', 'Am').pitches), 'G#5 B5 D6 F6');
  assert.equal(spelled(T.roman('V7/V', 'C').pitches), 'D5 F#5 A5 C6');
  assert.equal(T.roman('IV7', 'C').quality, 'major7');
  assert.equal(T.roman('iv', 'Cm').quality, 'minor');
  assert.equal(spelled(T.roman('bVI', 'C').pitches), 'Ab4 C5 Eb5');
  assert.equal(spelled(T.roman('N6', 'C').pitches), 'F4 Ab4 Db5');
  assert.equal(T.analyze(['B3', 'D4', 'F4', 'G4'], 'C'), 'V65');
  assert.equal(T.analyze(['F#4', 'A4', 'D5'], 'C'), 'V6/V');
  assert.equal(T.analyze(['D4', 'F4', 'A4'], 'C'), 'ii');
  assert.deepEqual(plain(T.identifyChord(['E4', 'G4', 'C5'])).inversion, 1);
});

test('tuning and acoustics', () => {
  assert.equal(T.frequency('A4'), 440);
  assert.equal(T.frequency('A3'), 220);
  assert.ok(Math.abs(T.frequency('C4') - 261.6256) < 1e-3);
  const c = T.frequency('C4');
  assert.ok(Math.abs(T.frequency('G4', { temperament: 'just', tonic: 'C' }) / c - 1.5) < 1e-12);
  assert.ok(Math.abs(T.frequency('E4', { temperament: 'just', tonic: 'C' }) / c - 1.25) < 1e-12);
  assert.ok(Math.abs(T.frequency('E4', { temperament: 'pythagorean', tonic: 'C' }) / c - 81 / 64) < 1e-12);
  assert.ok(Math.abs(T.wavelength(343) - 1) < 1e-12);
});

test('duration arithmetic and counting', () => {
  const Q = T.WHOLE / 4;
  assert.equal(T.duration('q.'), Q * 1.5);
  assert.equal(T.duration('h..'), Q * 3.5);
  assert.equal(T.duration('8', { num: 3, den: 2 }) * 3, Q);
  assert.equal(T.timeInfo('6/8').compound, true);
  assert.equal(T.timeInfo('6/8').beat, Q * 1.5);
  assert.equal(T.timeInfo('cut').length, T.WHOLE);
  assert.deepEqual(plain(T.timeInfo('2+2+3/8').groups), [Q, Q, Q * 1.5]);
  assert.equal(M.countLine('q e e s s s s {3 e e e}', '4/4'), '1 2 & 3 e & a 4 trip let');
  assert.equal(M.countLine('e e e q e', '6/8'), '1 la li 2 li');
  assert.equal(M.countLine('r/q q', '2/4'), '(1) 2');
});

test('compact syntax', () => {
  const bars = plain(M.parse.voice('C4/q D [E G]/h | {3 C/e D E} r/q R~ |]').bars);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].events.length, 3);
  assert.equal(bars[0].events[2].pitches.length, 2);
  assert.equal(bars[1].bar, '|]');
  const n = plain(M.parse.voice('F#5/e.*~@"D"_"la"$"V65"^"2"').bars[0].events[0]);
  assert.deepEqual([n.base, n.dots, n.highlight, n.tie, n.chord, n.lyric, n.roman, n.finger], ['e', 1, true, true, 'D', 'la', 'V65', '2']);
  assert.throws(() => M.parse.voice('C4/x'), /unknown duration/);
  assert.throws(() => M.parse.voice('H4'), /expected a note/);
  assert.throws(() => M.parse.voice('(C4 D'), /unclosed slur/);
  const rep = plain(M.parse.voice('|: C/w :|').bars);
  assert.deepEqual([rep[0].start, rep[0].bar], [true, ':|']);
  assert.equal(M.parse.rhythm('q e e | {3 e e e} r/q M:6/8 q._"a 4"'), 'x/q x/e x/e | {3 x/e x/e x/e} r/q M:6/8 x/q._"a 4"');
  const spec = plain(M.parse.text('key: G\ntime: 3/4\nD4/q E4 F#4 |\nclef: bass\nG2/h. |'));
  assert.equal(spec.staves.length, 2);
  assert.equal(spec.staves[1].clef, 'bass');
});

test('bars that do not add up are reported', () => {
  assert.deepEqual(plain(M.parse.barProblems({ time: '4/4', music: 'C/q D E F | G/h A/q |' })), [{ bar: 2, staff: 1, voice: 1, got: '3', want: '4' }]);
  assert.deepEqual(plain(M.parse.barProblems({ time: '3/4', pickup: true, music: 'G/q | C/h. | D/h |' })), []);
  assert.equal(M.parse.barProblems({ time: '2/4', music: '{3 C/e D E} {3 F G} |' }).length, 1);
  assert.deepEqual(plain(M.parse.barProblems({ time: '2/4', music: '{3 C/e D E} F/q | R |' })), []);
  assert.equal(M.parse.barProblems({ time: '2/4', bars: 'free', music: 'C/w' }).length, 0);
});

test('accidentals follow the key and the bar', () => {
  const count = (spec) => (M.engrave(spec, { width: 2000 }).svg.match(/<rect x="-2.8" y="-11.5"/g) || []).length;
  // F# in G major needs no sign; after a natural it is drawn again, and a new bar resets
  assert.equal(count({ clef: 'bass', key: 'C', music: 'F#3 F#3 | F#3' }), 2);
  assert.equal(count({ clef: 'bass', music: 'F#3~ | F#3' }), 1);
  assert.equal(count({ clef: 'bass', music: 'F#3~ | F#3 F#3' }), 2);
});

test('engraving returns SVG with one group per written event', () => {
  const spec = { time: '4/4', key: 'F', staves: [{ music: '[F4 G4]/q A/e Bb r/h |' }, { clef: 'bass', music: 'F2/w |' }] };
  const out = M.engrave(spec, { width: 600 });
  assert.equal((out.svg.match(/class="mn-ev/g) || []).length, 5);
  assert.ok(out.width > 100 && out.height > 100);
  assert.ok(!/NaN|Infinity|undefined/.test(out.svg), 'no broken numbers');
  const long = M.engrave({ time: '4/4', music: 'C/q D E F |'.repeat(12) }, { width: 300 });
  assert.ok(long.systems > 3);
  const text = M.describe(spec);
  assert.match(text, /Bar 1: chord F 4 G 4 quarter, A 4 eighth, B flat 4 eighth, half rest\./);
  assert.ok(!/NaN|undefined/.test(M.engrave({ clef: 'alto', time: '7/8', music: '(C#3/s Db5 x/e)~ {5 r C D E F} C/q |: K:Eb M:2/4 [B2 C3 D3]/h :|' }, {}).svg));
});

test('playback schedule', () => {
  const line = M.timeline({ time: '4/4', tempo: 60, music: '|: C4/h~ C4/q D4 :| E4/w |' }, {});
  assert.equal(line.length, 12);
  assert.deepEqual(plain(line.events.map((e) => [e.start, e.dur])), [[0, 3], [3, 1], [4, 3], [7, 1], [8, 4]]);
  assert.equal(line.clicks.length, 12);
  const compound = M.timeline({ time: '6/8', tempo: 60, music: 'C4/q. D4/q.' }, {});
  assert.equal(compound.length, 2);
});

test('exercises are repeatable and well formed', () => {
  for (const type of M.EXERCISES) {
    for (const mode of ['see', 'hear']) {
      const spec = { type, mode, count: 8, seed: 5 };
      const a = M.generate(spec), b = M.generate(spec);
      assert.equal(JSON.stringify(a), JSON.stringify(b));
      assert.equal(a.length, 8, type);
      for (const q of a) {
        assert.ok(q.choices.includes(q.answer), type + ' answer is a choice');
        assert.equal(new Set(q.choices).size, q.choices.length);
        assert.deepEqual(plain(M.parse.barProblems(Object.assign({ bars: 'free' }, q.sound))), []);
        M.engrave(q.show, {});
      }
    }
  }
  assert.notEqual(JSON.stringify(M.generate({ type: 'interval' }, 1)), JSON.stringify(M.generate({ type: 'interval' }, 2)));
  for (const q of M.generate({ type: 'rhythm', time: '6/8', count: 6 })) assert.deepEqual(plain(M.parse.barProblems(q.show)), []);
  for (const q of M.generate({ type: 'interval', answer: 'write' })) assert.equal(T.interval(q.from, q.answer).short, q.interval);
});

test('example scores add up', () => {
  const html = read('example.html');
  const scripts = [...html.matchAll(/class="widget mn-(score|rhythm)">[\s\S]*?<script type="([^"]+)">([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 4);
  for (const [, kind, type, body] of scripts) {
    const spec = type === 'text/plain' ? M.parse.text(body) : JSON.parse(body);
    assert.deepEqual(plain(M.parse.barProblems(Object.assign(kind === 'rhythm' ? { time: '4/4' } : {}, spec))), [], body);
  }
});

test('a rhythm heard by ear can be told apart: a pulse, a count-in and held notes', () => {
  const heard = (rhythm) => {
    const line = M.timeline({ time: '2/4', tempo: 60, rhythm }, { countIn: 1, held: 440 });
    return JSON.stringify([line.countIn, line.clicks.map((c) => c.start), line.events.map((e) => [e.start, e.dur, e.freq])]);
  };
  assert.equal(heard('q r/q'), JSON.stringify([2, [0, 1, 2, 3], [[2, 1, 440]]]));
  const all = ['q r/q', 'h', 'r/q q', 'q q'].map(heard);
  assert.equal(new Set(all).size, all.length);
});

test('spellings beyond a double accidental are refused, not garbled', () => {
  assert.throws(() => T.chord('Cb4', 'diminished7'), /double accidental/);
  assert.equal(T.chord('Bb4', 'diminished7').map((p) => T.spell(p)).join(' '), 'Bb4 Db5 Fb5 Abb5');
});

test('the level follows the number of notes sounding together', () => {
  const n = (music) => M.audio.mostAtOnce(M.timeline({ music }, {}).events);
  assert.equal(n('C4/q D4 E4'), 1);
  assert.equal(n('C4/q [C3 E3 G3 C4 E4]/h'), 5);
});

// ---------- the table build.py is tested against ----------
const CASES = JSON.parse(read('tests/cases.json'));

test('shared cases: bar lengths, ties, endings and bar numbers', () => {
  for (const c of CASES.scores) {
    const spec = c.spec, sc = M.parse.score(spec);
    assert.deepEqual(plain(M.parse.barProblems(spec)).map((p) => p.bar), c.short, c.name);
    assert.equal(M.parse.tieProblems(spec, sc).length, c.ties, c.name);
    assert.equal(M.parse.endingProblems(spec, sc).length, c.endings, c.name);
    if (c.numbers) assert.deepEqual(plain(M.parse.barNumbers(spec, sc).numbers), c.numbers, c.name);
    assert.ok(!/NaN|undefined/.test(M.engrave(spec, { width: 320 }).svg), c.name);
  }
  for (const c of CASES.errors) assert.throws(() => M.parse.voice(c.music), (e) => e.message.includes(c.message), c.music);
});

test('shared cases: roman numerals are spelled from the bass up', () => {
  for (const c of CASES.spellings) {
    const notes = T.roman(c.label, c.key).pitches.map((p) => T.spell(p, false)).join(' ');
    assert.equal(notes, c.notes, c.label);
  }
});

// ---------- fixes ----------
const count = (svg, cls) => (svg.match(new RegExp('class="' + cls + '"', 'g')) || []).length;
const texts = (svg, cls) => [...svg.matchAll(new RegExp('class="' + cls + '"[^>]*>([^<]*)<', 'g'))].map((m) => m[1]);

test('a pickup is counted as the end of a bar and is not bar 1', () => {
  const spec = { time: '3/4', pickup: true, counts: true, music: 'G4/q | C5/h. | D5 | E5 | F5 |' };
  const out = M.engrave(spec, { width: 200 });
  assert.deepEqual(texts(out.svg, 'mn-count'), ['3', '1', '1', '1', '1']);
  assert.deepEqual(texts(out.svg, 'mn-barno'), ['2', '4']);
  assert.match(M.describe(spec), /Pickup: G 4 quarter\. Bar 1: C 5 dotted half\./);
});

test('key changes: cancelled before a new line, nothing for the relative key', () => {
  const naturals = (svg) => (svg.match(/<rect x="-3" y="-13"/g) || []).length;
  const spec = { key: 'D', time: '2/4', music: 'D5/q E5 | F#5 G5 | K:C F5 E5 | D5 C5 |' };
  assert.equal(naturals(M.engrave(spec, { width: 700 }).svg), 2);
  const narrow = M.engrave(spec, { width: 190 });
  assert.equal(narrow.systems, 4);
  assert.equal(naturals(narrow.svg), 2);
  const flats = (spec2) => (M.engrave(spec2, { width: 600 }).svg.match(/<rect x="-3.8" y="-17"/g) || []).length;
  assert.equal(flats({ key: 'F', bars: 'free', music: 'F4/w | K:Dm D4/w |' }), 1);
});

test('an augmented unison shows both signs and triads stay in range', () => {
  const svg = M.engrave({ music: '[C4 C#4]/w |' }, { width: 300 }).svg;
  assert.equal((svg.match(/<rect x="-3" y="-13"/g) || []).length, 1);
  assert.equal((svg.match(/<rect x="-2.8" y="-11.5"/g) || []).length, 1);
  for (let seed = 1; seed < 60; seed++) {
    for (const q of M.generate({ type: 'triad', inversions: true, accidentals: true }, seed)) {
      for (const p of M.parse.voice(q.show.music).bars[0].events[0].pitches) assert.ok(T.diatonic(p) <= T.diatonic(T.parsePitch('A5')), q.show.music);
    }
  }
});

test('a key heard by ear has a reference note and no signature', () => {
  for (const q of M.generate({ type: 'key', mode: 'hear', count: 6 }, 4)) {
    assert.equal(q.sound.key, undefined);
    assert.match(q.sound.music, /^C4\/h r\/h \| /);
    const first = M.timeline(q.sound, {}).events;
    assert.ok(Math.abs(first[0].freq - 261.626) < 0.01);
    assert.equal(T.parseKey(q.answer).tonic.step, T.parsePitch(q.sound.music.split(' | ')[1].split('/')[0]).step);
  }
});

// ---------- new notation ----------
test('labels: roman numerals, figured bass and motion', () => {
  const l = (s) => plain(T.label(s));
  assert.deepEqual(l('V65/V').columns, [['6', '5']]);
  assert.equal(l('V65/V').applied, 'V');
  assert.deepEqual([l('V6/4').columns, l('V6/4').applied], [[['6', '4']], null]);
  assert.deepEqual(l('6/4 to 5/3').columns, [['6', '4'], ['5', '3']]);
  assert.deepEqual(l('V8-7').columns, [['8'], ['7']]);
  assert.deepEqual(l('#6').columns, [['♯6']]);
  assert.deepEqual(l('64').columns, [['6', '4']]);
  assert.deepEqual([l('G: ii').key, l('G: ii').numeral], ['G', 'ii']);
  assert.equal(l('viio7/V').mark, '°');
  for (const s of ['PAC', 'N.C.', 'vi = G: ii', 'Tonic']) assert.equal(T.label(s), null, s);
  const out = M.engrave({ music: 'C3/q$"6/4-5/3" D3 |' }, { width: 300 });
  assert.equal(count(out.svg, 'mn-figure'), 4);
  assert.equal(count(out.svg, 'mn-dash'), 1);
});

test('endings are played on their own pass', () => {
  const order = (music) => plain(M.barOrder(M.parse.score({ music }).meta));
  assert.deepEqual(order('|: C/w | [1 D/w :| [2 E/w |]'), [0, 1, 0, 2]);
  assert.deepEqual(order('C/w |: D/w | [1 E/w | F/w :| [2 G/w | A/w || B/w |'), [0, 1, 2, 3, 1, 4, 5, 6]);
  assert.deepEqual(order('|: C/w | [1,2 D/w :| [3 E/w |]'), [0, 1, 0, 1, 0, 2]);
  assert.deepEqual(order('|: C/w :| D/w |'), [0, 0, 1]);
  assert.deepEqual(order('|: C/w | [1 D/w :| [2 E/w | |: F/w :|'), [0, 1, 0, 2, 3, 3]);
  const svg = M.engrave({ music: '|: C4/w | [1 D4/w :| [2 E4/w |]' }, { width: 600 }).svg;
  assert.deepEqual(texts(svg, 'mn-volta-label'), ['1.', '2.']);
  // one bracket over an ending of two bars: a line, a hook at each end and the number
  const long = M.engrave({ music: '|: C4/w | [1 D4/w | E4/w :| [2 F4/w |]' }, { width: 800 }).svg;
  assert.equal(count(long, 'mn-volta'), 5);
});

test('fermata, staccato, accent and dynamics are drawn and heard', () => {
  const spec = { time: '4/4', tempo: 60, music: 'C4/q!p D4!staccato E4!accent F4!fermata | G4!f A4 B4 C5 |' };
  const svg = M.engrave(spec, { width: 700 }).svg;
  for (const cls of ['mn-fermata', 'mn-staccato', 'mn-accent']) assert.equal(count(svg, cls), 1, cls);
  assert.equal(count(svg, 'mn-dynamic'), 2);
  const e = M.timeline(spec, {}).events;
  assert.equal(e[1].dur, 0.5);
  assert.ok(e[2].gain > e[0].gain && e[4].gain > e[0].gain);
  assert.equal(e[3].dur, 1.75);
  assert.equal(e[4].start, 4.75);
  assert.equal(M.timeline(spec, {}).length, 8.75);
  const swell = M.timeline({ music: 'C4/q!p!< D4 E4 F4!end!f |' }, {}).events.map((x) => x.gain);
  assert.ok(swell[0] < swell[1] && swell[1] < swell[2] && swell[2] < swell[3]);
  assert.equal(count(M.engrave({ music: 'C4/q!< D4 E4!end |' }, { width: 500 }).svg, 'mn-hairpin'), 2);
  assert.equal(M.timeline({ music: 'C4/q' }, {}).events[0].gain, undefined);
});

test('brackets, second labels, verses, hyphens, extenders and clef changes', () => {
  const spec = { music: 'C4/q&"Phrase"_"mor-"_"eve-" D4_"ning"_"ning"$"V"$$"G: I"+"PT" E4_"day_" F4 | C:bass C3&end |' };
  const svg = M.engrave(spec, { width: 800 }).svg;
  assert.deepEqual(texts(svg, 'mn-span-label'), ['Phrase']);
  assert.deepEqual(texts(svg, 'mn-lyric'), ['mor', 'eve', 'ning', 'ning', 'day']);
  assert.equal(count(svg, 'mn-hyphen'), 2);
  assert.equal(count(svg, 'mn-extender'), 1);
  assert.deepEqual(texts(svg, 'mn-nct'), ['PT']);
  // C3 on the bass staff sits in the second space, not below the treble staff
  assert.ok(svg.includes('scale(.75)'));
  assert.match(M.describe(spec), /bass clef, C 3 quarter/);
});

// ---------- harmony exercises ----------
const chordsOf = (spec) => {
  const sc = M.parse.score(spec);
  const voices = sc.staves.flatMap((s) => s.voices.map((v) => v.bars.flatMap((b) => b.events.map((e) => e.pitches[0]))));
  return voices[0].map((x, i) => voices.map((v) => v[i]));   // [S, A, T, B] per chord
};

test('every cadence is what it says, in every key, without parallel fifths or octaves', () => {
  for (const key of Object.keys(M.harmony.SHIFTS)) {
    for (const type of M.harmony.CADENCES) {
      for (const voicing of [0, 1]) {
        const chords = chordsOf(M.harmony.cadenceSpec(key, M.harmony.cadence(type, key, voicing)));
        assert.equal(chords.length, 4);
        const roman = chords.map((c) => T.analyze(c.map((p) => T.spell(p)), key) || T.analyze([...c].sort((a, b) => T.semitone(a) - T.semitone(b)).map((p) => T.spell(p)), key));
        const where = [key, type, voicing, roman.join(' ')].join(' ');
        const last = plain(roman).slice(2).map((r) => r.toUpperCase().replace(/[0-9]/g, ''));
        assert.equal(roman[0].toUpperCase(), 'I', where);
        if (type === 'authentic') assert.deepEqual(last, ['V', 'I'], where);
        if (type === 'plagal') assert.deepEqual(last, ['IV', 'I'], where);
        if (type === 'half') assert.equal(last[1], 'V', where);
        if (type === 'deceptive') assert.deepEqual(last, ['V', 'VI'], where);
        for (let i = 1; i < 4; i++) {
          for (let a = 0; a < 4; a++) {
            assert.ok(T.semitone(chords[i][a]) >= T.midi('E2') - 12 && T.semitone(chords[i][a]) <= T.midi('A5') - 12, where + ' range');
            for (let b = a + 1; b < 4; b++) {
              assert.ok(T.semitone(chords[i][a]) >= T.semitone(chords[i][b]), where + ' crossed');
              const gap = (c) => (T.semitone(c[a]) - T.semitone(c[b])) % 12;
              const moved = T.semitone(chords[i][a]) !== T.semitone(chords[i - 1][a]) && T.semitone(chords[i][b]) !== T.semitone(chords[i - 1][b]);
              if (moved && [0, 7].includes(gap(chords[i]))) assert.notEqual(gap(chords[i]), gap(chords[i - 1]), where + ' parallel ' + i + ' ' + a + b);
            }
          }
        }
      }
    }
  }
});

test('harmony questions are well formed and their answers are right', () => {
  for (let seed = 1; seed < 25; seed++) {
    for (const q of M.generate({ type: 'roman', inversions: true, count: 8 }, seed)) {
      const notes = M.parse.voice(q.show.music).bars[0].events[0].pitches;
      const want = T.roman(q.answer, q.key).pitches;
      assert.deepEqual(plain(notes).map((p) => T.spell(p, false)), plain(want).map((p) => T.spell(p, false)), q.key + ' ' + q.answer);
      assert.ok(q.choices.includes(q.answer));
      assert.ok(M.isRight(q, q.answer));
    }
    for (const q of M.generate({ type: 'inversion', types: ['major', 'minor', 'dominant7'], count: 8 }, seed)) {
      const notes = plain(M.parse.voice(q.show.music).bars[0].events[0].pitches);
      assert.equal(String(T.identifyChord(notes).inversion), q.answer);
    }
  }
});

test('written chords, scales and signatures are judged by their notes', () => {
  const chord = { input: 'chord', answer: 'E4 G4 C5' };
  assert.ok(M.isRight(chord, 'E3 C4 G4'));
  assert.ok(!M.isRight(chord, 'C4 E4 G4'), 'wrong bass');
  assert.ok(!M.isRight(chord, 'E4 G4'));
  const scale = { input: 'sequence', answer: 'D4 E4 F#4 G4' };
  assert.ok(M.isRight(scale, 'D3 E3 F#3 G3'));
  assert.ok(!M.isRight(scale, 'D4 E4 F4 G4'));
  assert.ok(!M.isRight(scale, 'D4 E3 F#4 G4'), 'wrong octave inside');
  const signs = { input: 'signs', answer: 'F# C#' };
  assert.ok(M.isRight(signs, 'F#5 C#5'));
  assert.ok(!M.isRight(signs, 'C#5 F#5'), 'out of order');
  assert.ok(M.isRight({ input: 'signs', answer: '' }, ''));
  for (const spec of [{ type: 'triad', answer: 'write', inversions: true }, { type: 'scale', answer: 'write' }, { type: 'key', answer: 'write' }, { type: 'roman', answer: 'write' }]) {
    for (const q of M.generate(spec, 3)) assert.ok(M.isRight(q, q.answer), JSON.stringify(q));
  }
});

// ---------- the page code, on a stand-in for the DOM ----------
test('every widget and every kind of exercise mounts and answers without errors', () => {
  class El {
    constructor(tag, attrs, kids) {
      Object.assign(this, { tag, attrs: {}, kids: [], on: {}, dataset: {}, listeners: this, clientWidth: 600, value: '', className: '', textContent: '' });
      this.style = { setProperty() {} };
      this.classList = { add() {}, remove() {}, toggle() {}, contains: (c) => this.className.split(' ').includes(c) };
      for (const [k, v] of Object.entries(attrs || {})) {
        if (k === 'text') this.textContent = v;
        else if (k === 'class') this.className = v;
        else this.setAttribute(k, v);
      }
      this.append(...kids);
    }
    get childNodes() { return this.kids; }
    get lastElementChild() { return this.kids[this.kids.length - 1]; }
    get selectedOptions() { return [this.kids.find((o) => o.attrs.value === this.value) || this.kids[0]]; }
    get options() { return this.kids; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); if (k === 'value') this.value = v; }
    removeAttribute(k) { delete this.attrs[k]; }
    append(...kids) { this.kids.push(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false)); }
    insertBefore(a) { this.kids.unshift(a); }
    replaceChildren(...kids) { this.kids = []; this.append(...kids); }
    addEventListener(type, fn) { this.on[type] = fn; }
    all() { return [this, ...this.kids.filter((k) => k instanceof El).flatMap((k) => k.all())]; }
    is(sel) { return sel === 'select' ? this.tag === 'select' : this.className.split(' ').includes(sel.slice(1)); }
    querySelector(sel) { return sel.startsWith(':scope') ? this.spec : this.all().find((e) => e !== this && e.is(sel)) || new El('div', {}, []); }
    querySelectorAll(sel) { return this.all().filter((e) => e.is(sel)); }
    focus() {}
    getBoundingClientRect() { return { top: 0, height: 100 }; }
  }
  const saved = {};
  let register;
  const Page = {
    options: () => JSON.parse(read('package.json'), (k, v) => (v && typeof v === 'object' && 'default' in v && 'description' in v ? v.default : v)).options,
    define: (n, d) => { register = d; },
    store: { get: (k, d) => (k in saved ? saved[k] : d), set: (k, v) => { saved[k] = v; } },
    emit() {},
    h: (tag, attrs, ...kids) => new El(tag, attrs, kids),
  };
  const ctx = vm.createContext({
    Study: Page, window: { addEventListener() {} }, requestAnimationFrame: (f) => f(),
    document: { createElementNS: (ns, tag) => new El(tag, {}, []), addEventListener() {} },
  });
  for (const f of JSON.parse(read('package.json')).js) vm.runInContext(read(f), ctx, { filename: f });
  Page.music.audio.supported = () => true;
  Page.music.audio.play = () => true;
  Page.music.audio.stop = () => {};
  assert.ok(register);

  const mount = (cls, spec) => {
    const host = new El('div', { class: 'widget ' + cls, 'data-id': 'q' + Math.random() }, []);
    host.spec = { type: 'application/json', textContent: JSON.stringify(spec) };
    Page.music.mount(host);
    const broken = host.all().find((e) => e.className === 'mn-error');
    assert.equal(broken && broken.textContent, undefined, cls + ' ' + JSON.stringify(spec));
    return host;
  };
  mount('mn-score', { music: 'C4/q!p D4!fermata E4&"a" F4&end |', title: 't' });
  mount('mn-rhythm', { rhythm: 'q e e | h' });
  mount('mn-keyboard', { temperaments: true, marked: ['C4'] });
  for (const kind of ['interval', 'chord', 'scale']) mount('mn-explore', { kind });
  mount('mn-fifths', { key: 'D' });
  const specs = [];
  for (const type of Page.music.EXERCISES) specs.push({ type }, { type, mode: 'hear' });
  for (const type of ['note', 'interval', 'triad', 'scale', 'key', 'roman']) specs.push({ type, answer: 'write' });
  specs.push({ type: 'interval', answer: 'write', input: 'keys' });
  for (const spec of specs) {
    const host = mount('mn-quiz', Object.assign({ count: 2, seed: 3 }, spec));
    // press Play and whatever gives an answer: a choice, Check or a key
    const press = (test) => host.all().filter(test).forEach((e) => e.on.click && e.on.click({ clientY: 40 }));
    press((e) => e.is('.mn-play'));
    press((e) => e.is('.mn-choice') || e.is('.mn-key') || e.textContent === 'Check');
    const verdict = host.all().find((e) => e.className.startsWith('mn-verdict'));
    assert.match(verdict.className, /mn-verdict (ok|no)/, JSON.stringify(spec));
    press((e) => e.textContent === 'Next');
    press((e) => e.textContent === 'New questions');
  }
});
