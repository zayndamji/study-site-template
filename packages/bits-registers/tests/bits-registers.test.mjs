// Run: node --test packages/bits-registers/tests/bits-registers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('../', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8'));
const options = Object.fromEntries(Object.entries(meta.options).map(([k, v]) => [k, v.default]));
const Study = { options: () => options, define() {}, $$: () => [], h() {} };
const context = vm.createContext({ Study, window: {}, document: {} });
vm.runInContext(readFileSync(new URL('bits-registers.js', dir), 'utf8'), context);
const B = Study.bits;

// values made inside the vm context have other prototypes; compare them as plain JSON
const plain = (v) => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? x.toString() + 'n' : x)));
const same = (actual, expected) => assert.deepEqual(plain(actual), plain(expected));
const throwsKey = (fn, key) => assert.throws(fn, (e) => e.key === key);

const dec = (text, format) => {
  const f = B.format(format);
  const r = B.encode(text, f);
  return { ...r, f, d: B.decode(r.bits, f) };
};

test('parsing, two\'s complement and INT_MIN', () => {
  assert.equal(B.parse('-1', 8), 255n);
  assert.equal(B.parse('0b1010', 4), 10n);
  assert.equal(B.parse('0o644', 9), 420n);
  assert.equal(B.parse('0xDEAD_BEEF', 32), 3735928559n);
  assert.equal(B.parse('-2147483648', 32), 0x80000000n);
  assert.equal(B.signed(0x80000000n, 32), -2147483648n);
  assert.equal(B.signed(1n, 1), -1n);
  assert.equal(B.parse('18446744073709551615', 64), 0xFFFFFFFFFFFFFFFFn);
  throwsKey(() => B.parse('18446744073709551616', 64), 'errRange');
  throwsKey(() => B.parse('-129', 8), 'errRange');
  throwsKey(() => B.parse('12abc', 32), 'errNumber');
  throwsKey(() => B.parse(2 ** 60, 64), 'errNumber');
  assert.equal(B.hex(10n, 12), '0x00A');
  assert.equal(B.bin(5n, 6), '000101');
  assert.equal(B.field(0x4An, 7, 6), 1n);
  assert.equal(B.field(0x4An, 0, 3), 10n);
});

test('0.1 in binary32 and binary64', () => {
  const s = dec('0.1', 'binary32');
  assert.equal(s.bits, 0x3DCCCCCDn);
  assert.equal(B.exact(s.d.value), '0.100000001490116119384765625');
  assert.equal(B.exact(B.error(s.d.value, s.typed).diff), '0.000000001490116119384765625');
  assert.equal(B.error(s.d.value, s.typed).relative, '1.49e-8');
  const d = dec('0.1', 'binary64');
  assert.equal(d.bits, 0x3FB999999999999An);
  assert.equal(B.exact(d.d.value), '0.1000000000000000055511151231257827021181583404541015625');
});

test('classification, limits and subnormals', () => {
  assert.equal(dec('0', 'binary32').d.cls, 'zero');
  assert.equal(dec('-0', 'binary32').bits, 0x80000000n);
  assert.equal(dec('1', 'binary16').bits, 0x3C00n);
  assert.equal(dec('65504', 'binary16').bits, 0x7BFFn);
  assert.equal(dec('65519.999', 'binary16').bits, 0x7BFFn);
  const over = dec('65520', 'binary16');       // the tie above the largest value rounds to infinity
  assert.equal(over.bits, 0x7C00n);
  assert.equal(over.overflow, true);
  assert.equal(dec('1', 'bfloat16').bits, 0x3F80n);
  const f32 = B.format('binary32');
  const min = B.decode(1n, f32);
  assert.equal(min.cls, 'subnormal');
  assert.equal(min.power, -126);
  assert.equal(B.sci(min.value.n, 10n ** BigInt(min.value.k), 9), '1.40129846e-45');
  assert.equal(B.decode(0x00800000n, f32).cls, 'normal');
  assert.equal(B.decode(0x007FFFFFn, f32).cls, 'subnormal');
  assert.equal(dec('5e-324', 'binary64').bits, 1n);
  assert.equal(dec('2e-324', 'binary64').bits, 0n);
  assert.equal(dec('1.7976931348623157e308', 'binary64').bits, 0x7FEFFFFFFFFFFFFFn);
});

test('infinity, NaN, ties and custom formats', () => {
  assert.equal(B.decode(0x7F800000n, B.format('binary32')).cls, 'inf');
  assert.equal(B.decode(0x7FC00000n, B.format('binary32')).cls, 'quiet');
  assert.equal(B.decode(0x7F800001n, B.format('binary32')).cls, 'signalling');
  assert.equal(dec('-inf', 'binary32').bits, 0xFF800000n);
  assert.equal(dec('16777217', 'binary32').bits, 0x4B800000n);   // tie: down to even
  assert.equal(dec('16777219', 'binary32').bits, 0x4B800002n);   // tie: up to even
  const tiny = dec('1.0625', { e: 4, f: 3 });                    // halfway between 1 and 1.125
  assert.equal(tiny.f.width, 8);
  assert.equal(tiny.bits, 0x38n);
  throwsKey(() => B.encode('1e999999', B.format('binary32')), 'errExponent');
  throwsKey(() => B.encode('one', B.format('binary32')), 'errNumber');
  throwsKey(() => B.format({ e: 1, f: 3 }), 'errNumber');
});

test('binary32 encoding agrees with the engine over many values', () => {
  const view = new DataView(new ArrayBuffer(4));
  let x = 12345;
  for (let i = 0; i < 400; i++) {
    x = (x * 48271) % 2147483647;
    const value = (x / 2147483647 - 0.5) * 10 ** ((x % 80) - 42);
    view.setFloat32(0, value);
    assert.equal(dec(String(value), 'binary32').bits, BigInt(view.getUint32(0)), String(value));
  }
});

test('addition and subtraction flags, 64-bit wraparound', () => {
  const add = B.arith('add', 127n, 1n, 8);
  assert.equal(add.result, 128n);
  same(add.flags, { carry: 0, overflow: 1, zero: 0, negative: 1 });
  same(add.carries, [0, 1, 1, 1, 1, 1, 1, 1, 0]);
  const wrap = B.arith('add', 0xFFFFFFFFFFFFFFFFn, 1n, 64);
  assert.equal(wrap.result, 0n);
  same(wrap.flags, { carry: 1, overflow: 0, zero: 1, negative: 0 });
  const sub = B.arith('sub', 5n, 9n, 8);
  assert.equal(sub.result, 252n);
  same(sub.flags, { carry: 1, overflow: 0, zero: 0, negative: 1 });
  assert.equal(B.arith('sub', 5n, 9n, 8, { carryOnSubtract: 'carry' }).flags.carry, 0);
  const min = B.arith('sub', 0x80000000n, 1n, 32);              // INT_MIN − 1
  assert.equal(min.result, 0x7FFFFFFFn);
  assert.equal(min.flags.overflow, 1);
  assert.equal(B.arith('sub', 0n, 0x80000000n, 32).flags.overflow, 1);  // −INT_MIN
});

test('logic and shifts', () => {
  assert.equal(B.arith('and', 0xB7n, 0x0Fn, 8).result, 7n);
  assert.equal(B.arith('or', 0xB0n, 0x0Fn, 8).result, 0xBFn);
  assert.equal(B.arith('xor', 0xFFn, 0x0Fn, 8).result, 0xF0n);
  assert.equal(B.arith('not', 0n, 0n, 64).result, 0xFFFFFFFFFFFFFFFFn);
  const shl = B.arith('shl', 0x81n, 1n, 8);
  assert.equal(shl.result, 2n);
  assert.equal(shl.flags.carry, 1);
  assert.equal(B.arith('shr', 0x80000000n, 31n, 32).result, 1n);
  assert.equal(B.arith('sar', 0x80000000n, 31n, 32).result, 0xFFFFFFFFn);
  assert.equal(B.arith('sar', 0x80n, 8n, 8).result, 0xFFn);
  assert.equal(B.arith('shl', 1n, 64n, 64).result, 0n);
  throwsKey(() => B.arith('shl', 1n, 9n, 8), 'errShift');
});

test('bytes in both orders', () => {
  const bytes = B.parseBytes('78 56 34 12, 0xbc41 d8ff');
  same(bytes, [0x78, 0x56, 0x34, 0x12, 0xBC, 0x41, 0xD8, 0xFF]);
  assert.equal(B.readBytes(bytes, 0, 'uint32', 'little').value, 0x12345678n);
  assert.equal(B.readBytes(bytes, 0, 'uint32', 'big').value, 0x78563412n);
  same(B.readBytes(bytes, 0, 'uint16', 'little').used, [1, 0]);
  assert.equal(B.readBytes(bytes, 6, 'int16', 'little').value, -40n);
  assert.equal(B.readBytes(bytes, 6, 'int16', 'big').value, -9985n);
  assert.equal(B.readBytes(bytes, 0, 'uint64', 'little').value, 0xFFD841BC12345678n);
  assert.equal(B.readBytes(bytes, 5, 'uint32', 'little'), null);
  const t = B.readBytes([0, 0, 0xBC, 0x41], 0, 'float32', 'little');
  assert.equal(B.exact(t.value.value), '23.5');
  throwsKey(() => B.parseBytes('abc'), 'errNumber');
});

test('register stepper: views, memory and flags', () => {
  const states = B.simulate({
    registers: [
      { name: 'r', width: 64, value: '0xFFFFFFFFFFFFFFFF', views: [{ name: 'low', bits: 32, clears: true }, { name: 'mid', from: 8, to: 15 }] },
    ],
    memory: [{ addr: '0x10', value: 5 }],
    flags: [{ name: 'Z', value: 0 }],
    steps: [
      { set: { mid: 0 } },
      { set: { low: 1 }, flags: { Z: 1 } },
      { mem: { 16: 6, '0x11': 7 } },
    ],
  });
  assert.equal(states.length, 4);
  assert.equal(states[1].regs.r, 0xFFFFFFFFFFFF00FFn);
  same(states[1].changed.regs, { r: 0xFFFFFFFFFFFFFFFFn });
  assert.equal(states[2].regs.r, 1n);
  same(states[2].changed.flags, { Z: 0 });
  same(states[3].changed.regs, {});
  same(states[3].changed.mem, { '0x0010': 5n, '0x0011': null });
  assert.equal(states[0].mem['0x0010'].value, 5n);
});
