import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const dir = new URL('..', import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', dir), 'utf8'));
const opts = Object.fromEntries(Object.entries(pkg.options).map(([k, v]) => [k, v.default]));
opts.locale = 'en';
const Study = { options: () => opts, define() {}, h() {}, $$: () => [] };
const ctx = vm.createContext({ Study, window: {}, console, document: {} });
for (const f of pkg.js) vm.runInContext(fs.readFileSync(fileURLToPath(new URL(f, dir)), 'utf8'), ctx, { filename: f });
const S = Study.signals;

const near = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
// values made inside the vm context have other prototypes
const plain = (v) => JSON.parse(JSON.stringify(v));

test('SI formatting', () => {
  assert.equal(S.formatSI(0.0000123, 's', 3, 'en'), '12.3 µs');
  assert.equal(S.formatSI(0.005, 's', 3, 'en'), '5 ms');
  assert.equal(S.formatSI(44100, 'Hz', 3, 'en'), '44.1 kHz');
  assert.equal(S.formatSI(999.9999, 'Hz', 3, 'en'), '1 kHz');
  assert.equal(S.formatSI(2.2e-9, 'F', 3, 'en'), '2.2 nF');
  assert.equal(S.formatSI(-0.0015, 'V', 3, 'en'), '−1.5 mV');
  assert.equal(S.formatSI(0, 'V', 3, 'en'), '0 V');
  assert.equal(S.formatSI(-3.0103, 'dB', 3, 'en'), '−3.01 dB');
  assert.equal(S.formatSI(-45, '°', 3, 'en'), '−45°');
  assert.equal(S.formatSI(0.001, '', 3, 'en'), '0.001');
  assert.equal(S.formatSI(1.5e-7, '', 3, 'en'), '1.5×10⁻⁷');
  assert.equal(S.formatSI(Infinity, 's'), '∞');
});

test('expression parser', () => {
  const ev = (src, scope = {}) => S.compile(src, Object.keys(scope))(scope);
  assert.equal(ev('1 + 2 * 3'), 7);
  assert.equal(ev('-2^2'), -4);
  assert.equal(ev('2^-1'), 0.5);
  assert.equal(ev('2^3^2'), 512);
  assert.equal(ev('2**3'), 8);
  assert.equal(ev('(1 - 4) / 2'), -1.5);
  assert.equal(ev('1.5e3 + .5'), 1500.5);
  near(ev('sin(2*pi*f*t)', { f: 1, t: 0.25 }), 1);
  assert.equal(ev('max(3, mod(-1, 4))'), 3);
  assert.equal(ev('step(t) - step(t - 1)', { t: 0.5 }), 1);
  for (const bad of ['', '1 +', 'x', 'foo(1)', 'sin(1, 2)', '2 t', '1; 2', 'constructor', 'toString(1)', 'a.b', '('.repeat(100)]) {
    assert.throws(() => S.compile(bad, ['t']), undefined, bad);
  }
});

test('signals', () => {
  const f = (d, o) => S.signal(d, o).f;
  near(f({ type: 'sine', freq: 2, amp: 3 })(0.125), 3);
  near(f({ type: 'cosine', period: 4 })(2), -1);
  near(f({ type: 'square', freq: 1 })(0.25), 1);
  near(f({ type: 'square', freq: 1 })(0.75), -1);
  near(f({ type: 'triangle', freq: 1 })(0.25), 1);
  near(f({ type: 'triangle', freq: 1 })(0.75), -1);
  near(f({ type: 'saw', freq: 1 })(0.25), 0.5);
  near(f({ type: 'pulse', width: 1, delay: 1 })(1.5), 1);
  near(f({ type: 'pulse', width: 1, delay: 1 })(2.5), 0);
  near(f({ type: 'exp', tau: 2 })(2), Math.exp(-1));
  assert.equal(f({ type: 'exp', tau: 2 })(-1), 0);
  near(f({ type: 'sum', terms: [{ type: 'step' }, { fn: 'k*t' }] }, { params: { k: 3 } })(2), 7);
  near(f({ type: 'samples', points: [[0, 0], [2, 4]] })(0.5), 1);
  assert.deepEqual(plain(S.signal({ type: 'impulse', amp: 2, delay: 1 }).impulses), [{ t: 1, w: 2 }]);
});

test('FFT of known signals', () => {
  const imp = S.fft([1, 0, 0, 0, 0, 0, 0, 0]);
  imp.re.forEach((v) => near(v, 1));
  const N = 64, fsr = 64;
  const x = Array.from({ length: N }, (_, n) => 0.5 + 2 * Math.cos(2 * Math.PI * 5 * n / fsr) + Math.sin(2 * Math.PI * 12 * n / fsr));
  for (const w of ['rect', 'hann', 'hamming', 'blackman']) {
    const X = S.spectrum(x, fsr, w);
    near(X.amp[5], 2, 1e-9, w);
    near(X.amp[12], 1, 1e-9, w);
    near(X.phase[5], 0, 1e-6, w);
    near(X.phase[12], -90, 1e-6, w);
    near(X.amp[25], 0, 1e-9, w);
  }
  near(S.spectrum(x, fsr, 'rect').amp[0], 0.5);
  // a length that is not a power of two takes the direct transform
  const y = Array.from({ length: 30 }, (_, n) => Math.cos(2 * Math.PI * 3 * n / 30));
  near(S.spectrum(y, 30, 'rect').amp[3], 1);
});

test('aliasing', () => {
  assert.equal(S.alias(30, 100), 30);
  assert.equal(S.alias(50, 100), 50);
  assert.equal(S.alias(70, 100), -30);
  assert.equal(S.alias(130, 100), 30);
  // the apparent cosine passes through the same samples
  for (let k = 0; k < 10; k++) near(Math.cos(2 * Math.PI * 70 * k / 100 + 0.3), Math.cos(2 * Math.PI * -30 * k / 100 + 0.3), 1e-9);
});

test('roots', () => {
  const sorted = (r) => plain(r).map((p) => p.map((v) => +v.toFixed(6) || 0)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  assert.deepEqual(sorted(S.roots([1, 3, 2])), [[-2, 0], [-1, 0]]);
  assert.deepEqual(sorted(S.roots([1, 0, 4])), [[0, -2], [0, 2]]);
  assert.deepEqual(sorted(S.roots([1, 4, 6, 4, 1])), [[-1, 0], [-1, 0], [-1, 0], [-1, 0]]);
  assert.deepEqual(sorted(S.roots([2, 0, 0])), [[0, 0], [0, 0]]);
});

test('first order low pass at its corner', () => {
  const sys = S.tf({ num: [1], den: ['1/wc', 1] }, { wc: 1000 });
  const r = sys.at(1000);
  near(r.db, -3.0103, 1e-4);
  near(r.phase, -45, 1e-6);
  near(sys.at(1e-3).phase, 0, 1e-3);
  near(sys.at(1e7).phase, -90, 0.01);
  assert.equal(sys.stability, 'stable');
});

test('second order Butterworth at its corner', () => {
  const r = S.tf({ num: [1], den: [1, Math.SQRT2, 1] }).at(1);
  near(r.db, -3.0103, 1e-4);
  near(r.phase, -90, 1e-6);
});

test('phase is unwrapped and starts on the right branch', () => {
  const three = S.tf({ poles: [-1, -1, -1] });
  near(three.at(1000).phase, -270, 0.5);
  near(three.at(1.7320508).phase, -180, 1e-4);
  near(S.tf({ num: [1], den: [1, 3, 3, 1, 0] }).at(1e-6).phase, -90, 1e-3);
  near(S.tf({ num: [1], den: [1, 0, 0, 0] }).at(5).phase, -270, 1e-9); // three integrators
  near(S.tf({ num: [-1], den: [1, 1] }).at(1e-6).phase, 180, 1e-3);
  const allPass = S.tf({ num: [-1, 1], den: [1, 1] });
  near(allPass.at(1e-6).phase, 0, 1e-3);
  near(allPass.at(1).phase, -90, 1e-6);
  near(allPass.at(1e6).phase, -180, 1e-3);
  // no jumps along a sweep of a resonant fourth-order system
  const q = S.tf({ num: [1], den: [1, 0.02, 2.0001, 0.02, 1] });
  let prev = q.at(0.01).phase;
  for (let w = 0.01; w < 100; w *= 1.001) { const p = q.at(w).phase; assert.ok(p <= prev + 1e-6 && prev - p < 60, `jump at ${w}`); prev = p; }
  near(prev, -360, 1);
});

test('discrete-time response', () => {
  const avg = S.tf({ domain: 'z', fs: 1000, b: [0.5, 0.5], a: [1] });
  near(avg.at(2 * Math.PI * 250).db, -3.0103, 1e-4);
  near(avg.at(2 * Math.PI * 250).phase, -45, 1e-6);
  near(avg.at(2 * Math.PI * 1).phase, -0.18, 1e-6);
  const delay = S.tf({ domain: 'z', fs: 1, num: [1], den: [1, 0, 0] });
  near(delay.at(3).phase, -6 * 180 / Math.PI, 1e-6);
  assert.equal(S.tf({ domain: 'z', fs: 1, poles: [1.2] }).stability, 'unstable');
});

test('step and impulse responses', () => {
  const first = S.tf({ num: [1], den: [0.001, 1] });
  const st = S.timeResponse(first, 'step', 0.005, 500);
  near(st.y[100], 1 - Math.exp(-1), 1e-8);
  near(st.y[500], 1 - Math.exp(-5), 1e-8);
  near(S.timeResponse(first, 'impulse', 0.005, 500).y[100], 1000 * Math.exp(-1), 1e-6);
  const zeta = 0.2, w0 = 2 * Math.PI * 1000;
  const second = S.tf({ num: [w0 * w0], den: [1, 2 * zeta * w0, w0 * w0] });
  const r = S.timeResponse(second, 'step', 0.005, 5000);
  near(Math.max(...r.y), 1 + Math.exp(-zeta * Math.PI / Math.sqrt(1 - zeta * zeta)), 1e-4);
  const direct = S.timeResponse(S.tf({ num: [1, 0], den: [1, 1] }), 'impulse', 5, 50);
  assert.equal(direct.direct, 1);
  near(direct.y[10], -Math.exp(-1), 1e-8);
  const acc = S.timeResponse(S.tf({ domain: 'z', fs: 10, b: [1], a: [1, -0.5] }), 'step', 0.4, 4);
  assert.deepEqual(plain(acc.y), [1, 1.5, 1.75, 1.875, 1.9375]);
  assert.equal(S.timeResponse(S.tf({ num: [1, 0, 0], den: [1, 1] }), 'step', 1, 10), null);
});

test('convolution', () => {
  assert.deepEqual(plain(S.convolve([1, 2, 3], [1, 1])), [1, 3, 5, 3]);
  assert.deepEqual(plain(S.convolve([1], [4, 5])), [4, 5]);
  const box = (u) => (u >= 0 && u <= 1 ? 1 : 0);
  near(S.convolveAt(box, box, 1, 0, 1), 1, 1e-3);
  near(S.convolveAt(box, box, 0.5, 0, 1), 0.5, 1e-3);
  near(S.convolveAt(box, box, 2.5, 0, 1), 0, 1e-9);
  const e = (u) => (u >= 0 ? Math.exp(-u) : 0);
  near(S.convolveAt(box, e, 1, 0, 1), 1 - Math.exp(-1), 1e-6);
});

test('timing lanes', () => {
  const seg = (l, n) => plain(S.laneSegments(l, n)).map((s) => [s.from, s.to, s.v]);
  assert.deepEqual(seg({ bits: '01.x z' }, 5), [[0, 1, '0'], [1, 3, '1'], [3, 4, 'x'], [4, 5, 'z']]);
  assert.deepEqual(seg({ clock: true }, 2), [[0, 0.5, '1'], [0.5, 1, '0'], [1, 1.5, '1'], [1.5, 2, '0']]);
  assert.deepEqual(seg({ bus: [{ from: 1, to: 2, label: 'A' }] }, 3), [[0, 1, 'z'], [1, 2, 'bus'], [2, 3, 'z']]);
});

test('functions of any variable', () => {
  const spec = { kind: 'function', x: { var: 'R', range: [10, 100000], log: true }, fn: '64 * R / (Rs + R)^2' };
  const F = S.functionCurves(spec, { Rs: 1000 }, 400);
  near(F.xs[0], 10); near(F.xs[400], 100000, 1e-6); near(F.xs[100], 100, 1e-9);
  near(F.curves[0].f(1000), 0.016, 1e-12);
  near(Math.max(...F.curves[0].y), 0.016, 1e-5);
  const two = S.functionCurves({ x: { range: [0, 'b'] }, curves: [{ fn: 'x / 2' }, { fn: '1 / x', label: 'inverse' }] }, { b: 4 }, 4);
  assert.deepEqual(plain(two.xs), [0, 1, 2, 3, 4]);
  assert.deepEqual(plain(two.curves[0].y), [0, 0.5, 1, 1.5, 2]);
  assert.ok(Number.isNaN(two.curves[1].y[0]));
  assert.throws(() => S.functionCurves({ x: { range: [0, 1] }, fn: 'y + 1' }, {}));
});
