// node --test packages/answer-check/tests/answer-check.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const window = {};
const Study = { options: () => ({}), define() {}, h() {}, store: {}, emit() {}, $$: () => [] };
vm.runInNewContext(readFileSync(new URL('../answer-check.js', import.meta.url), 'utf8'), { window, Study, document: {}, navigator: {} });
const A = Study.answerCheck;

// objects made inside the vm have another realm's prototypes
const plain = (x) => JSON.parse(JSON.stringify(x));
const value = (s, cfg) => { const p = A.parseNumber(s, cfg); return p && !p.rest ? p.value : null; };
const near = (a, b, s) => assert.ok(a !== null && Math.abs(a - b) <= Math.abs(b) * 1e-12, `${s}: ${a} != ${b}`);
const comma = { decimal: 'comma' };

test('number spellings', () => {
  for (const [s, v] of [
    ['42', 42], ['-42', -42], ['\u221242', -42], ['+ 3', 3], ['0.5', 0.5], ['.5', 0.5], ['5.', 5],
    ['3/4', 0.75], ['-3 / 4', -0.75], ['1 1/2', 1.5], ['2.5/5', 0.5],
    ['1.2e-3', 0.0012], ['1.2E+3', 1200], ['1.2×10^-3', 0.0012], ['1.2 x 10^-3', 0.0012], ['1.2*10**-3', 0.0012],
    ['1.2×10⁻³', 0.0012], ['1.2·10^{-3}', 0.0012], ['10^6', 1e6], ['10⁻²', 0.01],
    ['1,234', 1234], ['1,234,567.8', 1234567.8], ['1 234 567', 1234567], ['1\u202f000', 1000],
  ]) near(value(s), v, s);
});

test('unreadable numbers, including locale traps', () => {
  for (const s of ['', 'abc', '.', '-', '1,5', '1,50', '12,34', '1,2345', '1.234,5', '1.2.3', '1/0', '12 34', '1,234 567', '--3']) {
    assert.equal(value(s), null, s);
  }
  assert.equal(value('1,234', { thousands: false }), null);
});

test('decimal comma mode', () => {
  near(value('1,5', comma), 1.5);
  near(value('1.234,5', comma), 1234.5);
  near(value('1.500', comma), 1500);
  near(value('1 500,25', comma), 1500.25);
  near(value('1,2e-3', comma), 0.0012);
  near(value('3,5/7', comma), 0.5);
  assert.equal(value('1.5', comma), null);
  assert.equal(value('1,234.5', comma), null);
});

test('percent and trailing units are left to the caller', () => {
  assert.deepEqual(plain([A.parseNumber('25 %').percent, A.parseNumber('25 %').value]), [true, 25]);
  assert.equal(A.parseNumber('5 m/s').rest, 'm/s');
});

test('unit factors', () => {
  const f = (g, u, si = true) => A.unitFactor(g, u, si);
  assert.equal(f('kΩ', ['Ω']), 1000);
  assert.equal(f('k\u2126', ['Ω']), 1000);
  assert.equal(f('kOhm', ['Ω', 'ohm']), 1000);
  assert.equal(f('Ohms', ['Ω', 'ohms'], false), 1);
  near(f('µF', ['F']), 1e-6);
  near(f('\u03bcF', ['F']), 1e-6);
  near(f('uF', ['F']), 1e-6);
  assert.equal(f('MW', ['W']), 1e6);
  near(f('mW', ['W']), 1e-3);
  near(f('cm²', ['m^2']), 1e-4);
  near(f('cm/s', ['m/s']), 1e-2);
  assert.equal(f('m/s^2', ['m/s²']), 1);
  assert.equal(f('N m', ['N·m']), 1);
  assert.equal(f('kV', ['Ω']), null);
  assert.equal(f('kΩ', ['Ω'], false), null);
  assert.equal(f('w', ['W']), null);
});

const ohms = { answer: '4700', units: ['Ω', 'ohm'], si: true };
const code = (g, spec) => A.checkNumeric(g, spec).code;

test('numeric with units and prefixes', () => {
  for (const g of ['4700 Ω', '4700Ω', '4.7 kΩ', '4.7 kohm', '0.0047 MΩ', '4,700 ohm', '4.7×10^3 Ω']) assert.equal(code(g, ohms), 'right', g);
  assert.equal(code('4700', ohms), 'unit-missing');
  assert.equal(code('4700 V', ohms), 'unit-wrong');
  assert.equal(code('-4700 Ω', ohms), 'sign');
  assert.equal(code('4.7 Ω', ohms), 'power');
  assert.equal(A.checkNumeric('4.7 Ω', ohms).k, -3);
  assert.equal(A.checkNumeric('47000 Ω', ohms).k, 1);
  assert.equal(code('4800 Ω', ohms), 'wrong');
  assert.equal(code('99 V', ohms), 'wrong');
  assert.equal(code('1,5 Ω', ohms), 'unreadable');
  assert.equal(code('about 5', ohms), 'unreadable');
  assert.equal(code('4700', { ...ohms, unitRequired: false }), 'right');
});

test('answer written with its own unit; unit before the number', () => {
  assert.equal(code('4700 Ω', { ...ohms, answer: '4.7 kΩ' }), 'right');
  const money = { answer: '5', units: ['$'] };
  assert.equal(code('$5', money), 'right');
  assert.equal(code('5 $', money), 'right');
  assert.equal(code('$ 5.00', money), 'right');
});

test('percentages', () => {
  assert.equal(code('25%', { answer: '0.25' }), 'right');
  assert.equal(code('0.25', { answer: '25%' }), 'right');
  assert.equal(code('25', { answer: '0.25' }), 'power');
  assert.equal(code('25%', { answer: '25', units: ['%'] }), 'right');
  assert.equal(code('25', { answer: '25', units: ['%'] }), 'unit-missing');
  assert.equal(code('5 m', { answer: '5' }), 'extra');
});

test('tolerances and floating point', () => {
  assert.equal(code('0.3', { answer: '0.30000000000000004' }), 'right');
  assert.equal(code('2.68', { answer: '2.675', tol: '0.005' }), 'right');
  assert.equal(code('2.67', { answer: '2.675', tol: '0.005' }), 'right');
  assert.equal(code('101', { answer: '100', relTol: '1%' }), 'right');
  assert.equal(code('99', { answer: '100', relTol: '0.01' }), 'right');
  assert.equal(code('102', { answer: '100', relTol: '1%' }), 'wrong');
  // either tolerance is enough
  assert.equal(code('100.5', { answer: '100', tol: '1', relTol: '0.1%' }), 'right');
  assert.equal(code('-0.5', { answer: '-0.5' }), 'right');
  assert.equal(code('0', { answer: '0' }), 'right');
  assert.equal(code('0.001', { answer: '0' }), 'wrong');
  assert.equal(code('0.001', { answer: '0', tol: '0.01' }), 'right');
  assert.equal(code('1e-30', { answer: '2e-30' }), 'wrong');
});

test('rounded values get their own verdict, not acceptance', () => {
  assert.equal(code('0.33', { answer: '1/3' }), 'rounded');
  assert.equal(code('0.67', { answer: '2/3' }), 'rounded');
  assert.equal(code('3.14', { answer: '3.14159' }), 'rounded');
  assert.equal(code('6.0e23', { answer: '6.022e23' }), 'rounded');
  assert.equal(code('0.34', { answer: '1/3' }), 'wrong');
  assert.equal(code('0.3', { answer: '1/3' }), 'wrong'); // one significant figure says too little
  assert.equal(code('0.333', { answer: '1/3', tol: '0.001' }), 'right');
});

test('comma mode grading', () => {
  const s = { answer: '1.5', units: ['m'], decimal: 'comma' };
  assert.equal(code('1,5 m', s), 'right');
  assert.equal(code('1.5 m', s), 'unreadable');
});

test('text', () => {
  assert.ok(A.checkText('  New   York ', ['new york'], {}).ok);
  assert.ok(!A.checkText('new york', ['New York'], { caseSensitive: true }).ok);
  assert.ok(!A.checkText('new  york', ['new york'], { collapseSpaces: false }).ok);
  assert.ok(!A.checkText('saute', ['sauté'], {}).ok);
  assert.ok(A.checkText('saute', ['sauté'], { ignoreAccents: true }).ok);
  assert.ok(A.checkText('saute\u0301', ['sauté'], {}).ok); // composed and decomposed are one
  assert.ok(!A.checkText('dont', ["don't"], {}).ok);
  assert.ok(A.checkText('dont', ['don’t'], { ignorePunctuation: true }).ok);
  assert.ok(A.checkText("don't", ['don’t'], {}).ok);
  assert.ok(!A.checkText('x2', ['x²'], { ignoreAccents: true }).ok);
  assert.ok(!A.checkText('  ', [''], {}).ok);
});

test('multi, order, match, words', () => {
  assert.deepEqual(plain(A.checkMulti(['a', 'c'], ['a', 'b'])), { ok: false, hit: 1, extra: 1, total: 2 });
  assert.ok(A.checkMulti(['b', 'a'], ['a', 'b']).ok);
  assert.deepEqual(plain(A.checkOrder(['a', 'c', 'b'], ['a', 'b', 'c'])), { ok: false, right: 1, total: 3 });
  assert.ok(A.checkOrder(['a', 'b'], ['a', 'b']).ok);
  assert.deepEqual(plain(A.checkMatch(['x', 'x'], ['x', 'y'])), { ok: false, right: 1, total: 2 });
  assert.equal(A.countWords("  Don't stop — 2 words?  "), 4);
  assert.equal(A.countWords(''), 0);
});

test('a prefix on the number with the unit apart', () => {
  const ohm = { answer: '1005', units: ['Ω', 'ohm', 'ohms'], si: true };
  for (const s of ['1.005k ohm', '1.005k Ω', '1.005 kΩ', '1.005kohm', '1.005k ohms']) assert.equal(A.checkNumeric(s, ohm).code, 'right', s);
  assert.equal(A.checkNumeric('100n F', { answer: '100 nF', units: ['F'], si: true }).code, 'right');
  assert.equal(A.checkNumeric('5m m', { answer: '0.005', units: ['m'], si: true }).code, 'right');
  assert.equal(A.checkNumeric('2m T', { answer: '0.002', units: ['T'], si: true }).code, 'right');
  // units that start with a prefix letter keep their own meaning
  assert.equal(A.checkNumeric('5 min', { answer: '5', units: ['min'], si: true }).code, 'right');
  assert.equal(A.checkNumeric('5 mol', { answer: '5', units: ['mol'], si: true }).code, 'right');
  assert.equal(A.checkNumeric('5 Pa', { answer: '5', units: ['Pa'], si: true }).code, 'right');
  assert.equal(A.checkNumeric('5m in', { answer: '0.005', units: ['in', 'min'], si: true }).code, 'right');
  // a prefix standing apart from the number is not one
  assert.notEqual(A.checkNumeric('5 m s', { answer: '0.005', units: ['s'], si: true }).code, 'right');
  assert.equal(A.checkNumeric('1.005k ohm', { answer: '1005', units: ['Ω', 'ohm'] }).ok, false);
});

test('whole numbers in a base', () => {
  const code = (s, radix, answer, width) => A.checkInteger(s, { answer, radix, width }).code;
  for (const s of ['0xff', '0XFF', 'ff', '00ff', 'F_F']) assert.equal(code(s, '16', 'FF'), 'right', s);
  assert.equal(code('255', '16', 'FF'), 'wrong');
  assert.equal(code('0b11111111', '16', 'FF'), 'wrong'); // hex digits, a different number
  assert.equal(code('0o17', '16', 'F'), 'base');
  assert.equal(code('0xF', '2', '1111'), 'base');
  assert.equal(code('1111', '2', '0b1111'), 'right');
  assert.equal(code('0000 1111', '2', '1111', '8'), 'right');
  assert.equal(code('1111', '2', '1111', '8'), 'width');
  assert.equal(code('102', '2', '1111'), 'unreadable');
  for (const s of ['255', '0xff', '0b1111_1111', '0o377', "2'5'5"]) assert.equal(code(s, 'any', '255'), 'right', s);
  assert.equal(code('-0x10', 'any', '-16'), 'right');
  assert.equal(code('0xFFFFFFFFFFFFFFFF', 'any', '18446744073709551615'), 'right');
  assert.equal(code('18446744073709551614', 'any', '18446744073709551615'), 'wrong');
  assert.equal(code('1.5', '10', '2'), 'unreadable');
  assert.equal(code('1', '7', '1'), 'bad-spec');
});

test('repeated items in an ordering keep their own keys and count as one', () => {
  const same = ['t:I', 't:IV', 't:V', 't:I'];
  const items = [{ v: 'I', same: same[0] }, { v: 'IV', same: same[1] }, { v: 'V', same: same[2] }, { v: 'I', same: same[3] }];
  const k = plain(A.orderKeys(items, ['I', 'IV', 'V', 'I']));
  assert.deepEqual(k.keys, ['I', 'IV', 'V', 'I#2']);
  assert.deepEqual(k.answer, ['I', 'IV', 'V', 'I#2']);
});
