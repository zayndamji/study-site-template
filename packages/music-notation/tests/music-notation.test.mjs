// node --test packages/music-notation/tests/music-notation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('..', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const Study = { options: () => ({}), define() {} };
const context = vm.createContext({ Study, window: { addEventListener() {} } });
for (const f of ['theory.js', 'parse.js', 'glyphs.js', 'engrave.js', 'audio.js', 'exercises.js']) vm.runInContext(read(f), context, { filename: f });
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
