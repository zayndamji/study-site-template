import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root)));
const options = Object.fromEntries(Object.entries(pkg.options).map(([k, v]) => [k, v.default]));
const context = vm.createContext({ Study: { options: () => options, define: () => {} } });
for (const f of ['circuits.js', 'circuits-draw.js']) vm.runInContext(fs.readFileSync(new URL(f, root), 'utf8'), context);
const C = context.Study.circuits;

const near = (got, want, tol = 1e-9) => assert.ok(Math.abs(got - want) <= tol * Math.max(1, Math.abs(want)), `${got} != ${want}`);
const part = (res, id) => res.parts.find((p) => p.id === id);
const node = (res, name) => res.nodes.find((n) => n.name === name).v;

// helpers: parts placed far apart would not connect, so give explicit points
const R = (id, from, to, value) => ({ type: 'resistor', id, from, to, value });
const V = (id, from, to, value, more) => ({ type: 'voltage', id, from, to, value, ...more });
const I = (id, from, to, value, more) => ({ type: 'current', id, from, to, value, ...more });
const G = (at) => ({ type: 'ground', at });
const W = (from, to) => ({ type: 'wire', from, to });

test('values and SI prefixes', () => {
  near(C.parseValue('4.7k'), 4700);
  near(C.parseValue('100 nF'), 1e-7);
  near(C.parseValue('2.2MΩ'), 2.2e6);
  near(C.parseValue('5m'), 0.005);
  near(C.parseValue('1meg'), 1e6);
  assert.ok(Number.isNaN(C.parseValue('R1')));
  assert.equal(C.formatSI(0.0047, 'A'), '4.7\u00a0mA');
  assert.equal(C.formatSI(-1234567, 'Ω'), '−1.23\u00a0MΩ');
  assert.equal(C.formatSI(999.99, 'V'), '1\u00a0kV');
  assert.equal(C.formatSI(0, 'W'), '0\u00a0W');
});

test('voltage divider', () => {
  const res = C.solveDC({ components: [V('V', [0, 0], [0, 2], 12), R('A', [0, 0], [2, 0], '2k'), R('B', [2, 0], [2, 2], '1k'), W([2, 2], [0, 2]), G([0, 2])],
    nodes: [{ at: [2, 0], label: 'mid' }] });
  assert.ok(res.ok);
  near(node(res, 'mid')[0], 4);
  near(part(res, 'A').i[0], 0.004);
  near(part(res, 'A').p, 0.032);
  near(part(res, 'V').i[0], -0.004); // from + to - through the source it flows backwards
  near(part(res, 'V').p, -0.048);
});

// Wheatstone bridge: top node fed with 10 V, left arm 1k/2k, right arm 2k/1k, 1k across the middle
const bridge = (mid) => ({ components: [
  V('V', [0, 0], [0, 4], 10), W([0, 0], [3, 0]), W([3, 0], [5, 0]),
  R('R1', [3, 0], [3, 2], 1000), R('R2', [3, 2], [3, 4], 2000), R('R3', [5, 0], [5, 2], 2000), R('R4', [5, 2], [5, 4], mid),
  R('Rm', [3, 2], [5, 2], 1000), W([5, 4], [3, 4]), W([3, 4], [0, 4]), G([0, 4]),
], nodes: [{ at: [3, 2], label: 'L' }, { at: [5, 2], label: 'R' }] });

test('unbalanced bridge', () => {
  // node equations: 5L - 2R = 20, -2L + 5R = 10  →  L = 40/7, R = 30/7
  const res = C.solveDC(bridge(1000));
  near(node(res, 'L')[0], 40 / 7);
  near(node(res, 'R')[0], 30 / 7);
  near(part(res, 'Rm').i[0], (10 / 7) / 1000);
});

test('balanced bridge carries no current in the middle', () => {
  const res = C.solveDC(bridge(4000));
  assert.equal(part(res, 'Rm').i[0], 0);
});

test('superposition with two sources', () => {
  const circuit = (v, i) => ({ components: [
    V('V', [0, 0], [0, 2], v), R('R1', [0, 0], [2, 0], 2), R('R2', [2, 0], [2, 2], 4), W([2, 0], [4, 0]),
    I('I', [4, 2], [4, 0], i), W([4, 2], [2, 2]), W([2, 2], [0, 2]), G([0, 2]),
  ], nodes: [{ at: [2, 0], label: 'x' }] });
  const x = (v, i) => node(C.solveDC(circuit(v, i)), 'x')[0];
  near(x(12, 0), 8);
  near(x(0, 3), 4);
  near(x(12, 3), 12);
});

test('voltage-controlled and current-controlled sources', () => {
  // v(R2) = 5 V; the dependent source gives 3 × that across R3
  const res = C.solveDC({ components: [
    V('V', [0, 0], [0, 2], 10), R('R1', [0, 0], [2, 0], 100), R('R2', [2, 0], [2, 2], 100), W([2, 2], [0, 2]), G([0, 2]),
    V('E', [4, 0], [4, 2], undefined, { kind: 'dependent', control: { voltage: 'R2' }, gain: 3 }), R('R3', [4, 0], [6, 0], 5), W([6, 0], [6, 2]), W([6, 2], [4, 2]), W([4, 2], [2, 2]),
  ] });
  assert.ok(res.ok, res.error);
  near(part(res, 'R3').v[0], 15);
  near(part(res, 'R3').i[0], 3);
  // current gain: i(R1) = 10 mA, source pushes 50 × that into 200 Ω
  const cc = C.solveDC({ components: [
    V('V', [0, 0], [0, 2], 1), R('R1', [0, 0], [2, 0], 100), W([2, 0], [2, 2]), W([2, 2], [0, 2]), G([0, 2]),
    I('F', [4, 2], [4, 0], undefined, { kind: 'dependent', control: { current: 'R1' }, gain: 50 }), R('RL', [4, 0], [6, 0], 200), W([6, 0], [6, 2]), W([6, 2], [4, 2]), W([4, 2], [2, 2]),
  ] });
  assert.ok(cc.ok, cc.error);
  near(part(cc, 'RL').v[0], 100);
});

test('inverting op-amp', () => {
  const res = C.solveDC({ components: [
    V('Vin', [0, 2], [0, 5], 0.5), R('R1', [0, 2], [4, 2], '1k'), { type: 'opamp', id: 'U', at: [7, 3] },
    W([4, 2], [5, 2]), W([4, 2], [4, 0]), R('R2', [4, 0], [9, 0], '8.2k'), W([9, 0], [9, 3]),
    W([5, 4], [5, 5]), W([5, 5], [0, 5]), G([2, 5]),
  ], nodes: [{ at: [9, 3], label: 'out' }, { at: [5, 2], label: 'minus' }] });
  assert.ok(res.ok, res.error);
  near(node(res, 'out')[0], -4.1);
  assert.equal(node(res, 'minus')[0], 0);
  near(part(res, 'R2').i[0], 0.0005);
  near(part(res, 'U').p, -(4.1 * (4.1 / 8200))); // the op-amp supplies the feedback power
});

test('RC low-pass phasor at the corner frequency', () => {
  const f = 1 / (2 * Math.PI * 1000 * 1e-6);
  const res = C.solveAC({ components: [V('V', [0, 0], [0, 2], 1, { kind: 'ac' }), R('R', [0, 0], [2, 0], '1k'),
    { type: 'capacitor', id: 'C', from: [2, 0], to: [2, 2], value: '1u' }, W([2, 2], [0, 2]), G([0, 2])] }, f);
  const v = part(res, 'C').v;
  near(Math.hypot(...v), Math.SQRT1_2);
  near(Math.atan2(v[1], v[0]), -Math.PI / 4);
  near(part(res, 'R').p, 0.25 / 1000); // peak values: |V_R|²/2R
  near(part(res, 'C').p, 0);
});

test('series RL: inductive reactance, and a short at DC', () => {
  const spec = { components: [V('V', [0, 0], [0, 2], 10), R('R', [0, 0], [2, 0], 3), { type: 'inductor', id: 'L', from: [2, 0], to: [2, 2], value: 4 }, W([2, 2], [0, 2]), G([0, 2])] };
  near(Math.hypot(...C.solveAC(spec, 1 / (2 * Math.PI)).parts[1].i), 2);
  near(part(C.solveDC(spec), 'L').i[0], 10 / 3);
});

test('switches, meters and floating nodes behind open switches', () => {
  const spec = { components: [V('V', [0, 0], [0, 2], 6), { type: 'switch', id: 'S1', from: [0, 0], to: [2, 0] },
    { type: 'switch', id: 'S2', from: [2, 0], to: [4, 0] }, { type: 'meter', id: 'A', kind: 'current', from: [4, 0], to: [6, 0] },
    { type: 'lamp', id: 'L', from: [6, 0], to: [6, 2], value: 12 }, W([6, 2], [0, 2]), G([0, 2])] };
  const open = C.solveDC(spec);
  assert.ok(open.ok, open.error);
  assert.equal(open.floating, true);
  assert.equal(part(open, 'A').i[0], 0);
  const closed = C.solveDC(spec, { closed: { S1: true, S2: true } });
  near(part(closed, 'A').i[0], 0.5);
  near(part(closed, 'L').p, 3);
});

test('unsolvable circuits give a message, never NaN', () => {
  const loop = C.solveDC({ components: [V('A', [0, 0], [0, 2], 5), V('B', [2, 0], [2, 2], 3), W([0, 0], [2, 0]), W([0, 2], [2, 2]), G([0, 2])] });
  assert.equal(loop.code, 'errLoop');
  assert.match(loop.error, /B closes a loop/);
  const series = C.solveDC({ components: [I('A', [0, 2], [0, 0], 1), I('B', [0, 0], [2, 0], 1), R('R', [2, 0], [2, 2], 5), W([2, 2], [0, 2]), G([0, 2])] });
  assert.equal(series.code, 'errFloating');
  const caps = C.solveDC({ components: [V('V', [0, 0], [0, 2], 5), { type: 'capacitor', id: 'C1', from: [0, 0], to: [2, 0], value: 1e-6 },
    { type: 'capacitor', id: 'C2', from: [2, 0], to: [2, 2], value: 1e-6 }, W([2, 2], [0, 2]), G([0, 2])] });
  assert.equal(caps.code, 'errFloating');
  // op-amp without feedback
  const open = C.solveDC({ components: [V('V', [3, 2], [3, 5], 1), W([3, 2], [5, 2]), { type: 'opamp', id: 'U', at: [7, 3] }, W([5, 4], [5, 5]), W([5, 5], [3, 5]), R('R', [9, 3], [9, 5], 1000), W([9, 5], [5, 5]), G([3, 5])] });
  assert.equal(open.code, 'errSingular');
  assert.equal(C.solveDC({ components: [V('V', [0, 0], [0, 2], 5), R('R', [0, 0], [0, 2], 5)] }).code, 'errNoGround');
  assert.equal(C.solveDC({ components: [{ type: 'diode', id: 'D', from: [0, 0], to: [0, 2] }, G([0, 2])] }).code, 'errNotLinear');
});

const inp = (id, y, value) => ({ type: 'input', id, at: [0, y], value });

test('logic gates, mux and truth table', () => {
  const spec = { components: [inp('a', 0), inp('b', 2), { type: 'xor', id: 'x', at: [2, 1] }, { type: 'output', id: 's', at: [4, 1] },
    { type: 'and', id: 'n', at: [2, 5] }, W([0, 0], [-1, 0]), W([-1, 0], [-1, 4]), W([-1, 4], [0, 4]), W([0, 2], [-2, 2]), W([-2, 2], [-2, 6]), W([-2, 6], [0, 6]), { type: 'output', id: 'c', at: [4, 5] }] };
  const table = C.truthTable(spec);
  assert.equal(JSON.stringify(table.rows.map((r) => r.out)), '[[0,0],[1,0],[1,0],[0,1]]');
  const mux = C.logic({ components: [inp('d0', 0, 1), inp('d1', 2, 0), { type: 'input', id: 's', at: [2, 3] },
    { type: 'mux', id: 'm', at: [2, 1] }, { type: 'output', id: 'y', at: [4, 1] }] });
  assert.equal(mux.get('y'), 1);
  mux.set('s', 1);
  assert.equal(mux.get('y'), 0);
});

test('D flip-flops take D on the clock edge, all together', () => {
  // two-bit shift register
  const sim = C.logic({ components: [inp('d', 0), { type: 'dff', id: 'A', at: [2, 1] }, { type: 'dff', id: 'B', at: [8, 1] },
    { type: 'clock', id: 'k', at: [0, 2] }, W([4, 0], [6, 0]), W([0, 2], [0, 4]), W([0, 4], [6, 4]), W([6, 4], [6, 2])] });
  sim.set('d', 1);
  assert.equal(sim.get('A'), 0);
  sim.step();
  assert.equal(sim.get('A'), 1);
  assert.equal(sim.get('B'), 0);
  sim.set('d', 0);
  sim.step();
  assert.equal(sim.get('A'), 0);
  assert.equal(sim.get('B'), 1);
});

test('a flip-flop fed from its own inverted output divides by two', () => {
  const sim = C.logic({ components: [{ type: 'clock', id: 'k', at: [0, 2] }, { type: 'dff', id: 'F', at: [2, 1] },
    W([4, 2], [4, 3]), W([4, 3], [-1, 3]), W([-1, 3], [-1, 0]), W([-1, 0], [0, 0])] });
  const seen = [];
  for (let i = 0; i < 4; i++) { sim.step(); seen.push(sim.get('F')); }
  assert.equal(seen.join(''), '1010');
});

test('a gate loop that cannot settle is reported', () => {
  const sim = C.logic({ components: [{ type: 'not', id: 'n', at: [2, 0] }, W([4, 0], [4, 2]), W([4, 2], [0, 2]), W([0, 2], [0, 0])] });
  assert.equal(sim.stable, false);
  assert.equal(C.truthTable({ components: [{ type: 'not', id: 'n', at: [2, 0] }] }), null);
});

test('drawing: text is escaped, junction dots appear, labels stay clear', () => {
  const spec = { components: [V('V', [0, 0], [0, 3], 5), R('R<1>', [0, 0], [3, 0], 10), R('R2', [3, 0], [3, 3], 10),
    R('R3', [6, 0], [6, 3], 10), W([3, 0], [6, 0]), W([6, 3], [0, 3]), G([1.5, 3])],
    nodes: [{ at: [4.5, 0], label: 'a&b' }], voltages: [{ across: 'R2', label: 'v' }], currents: [{ on: 'R<1>', label: 'i' }] };
  const d = C.draw(spec);
  assert.ok(d.svg.includes('R&lt;1&gt;') && !d.svg.includes('R<1>'));
  assert.ok(d.svg.includes('a&amp;b'));
  assert.equal((d.svg.match(/class="circ-dot"/g) || []).length, 3);
  const hit = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.5 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5;
  d.boxes.forEach((label) => {
    const touching = d.obstacles.filter((o) => o !== label && hit(o, label));
    assert.equal(touching.length, 0, `label at ${label} overlaps ${touching[0]}`);
  });
});

test('rounding noise on a half does not change the last digit', () => {
  assert.equal(C.formatSI(4.874999999999999, 'V'), '4.88\u00a0V');
});

test('a value keeps the digits it was written with', () => {
  assert.equal(C.valueDigits({ value: '1.002k' }, 3), 4);
  assert.equal(C.valueDigits({ value: 1000 }, 3), 3);
  assert.equal(C.valueDigits({ value: '1591.549431' }, 3), 6);
  assert.equal(C.valueDigits({ value: '1.002k', precision: 2 }, 3), 2);
  assert.match(C.draw({ components: [R('A', [0, 0], [3, 0], '1.002k')] }).svg, /1\.002\u00a0kΩ/);
});

test('nearly equal values get digits until they differ', () => {
  const fmt = (z, d) => C.formatSI(z[0], 'V', d);
  const plain = (v) => Array.from(v);
  assert.deepEqual(plain(C.formatDistinct([[2.5, 0], [2.5124, 0]], fmt, 3)), ['2.5\u00a0V', '2.51\u00a0V']);
  assert.deepEqual(plain(C.formatDistinct([[2.5012, 0], [2.4988, 0], [5, 0]], fmt, 3)), ['2.501\u00a0V', '2.499\u00a0V', '5\u00a0V']);
  // equal values and pure rounding noise stay short
  assert.deepEqual(plain(C.formatDistinct([[2.5, 0], [2.5000000000001, 0]], fmt, 3)), ['2.5\u00a0V', '2.5\u00a0V']);
  assert.deepEqual(plain(C.formatDistinct([[2.5012, 0], [2.4988, 0]], fmt, 3, [3, 3])), ['2.5\u00a0V', '2.5\u00a0V']);
});

test('an ideal inductor near resonance takes no average power', () => {
  const res = C.solveAC({ components: [V('V', [0, 0], [0, 4], 1, { kind: 'ac' }), R('R', [0, 0], [4, 0], 10),
    { type: 'inductor', id: 'L', from: [4, 0], to: [8, 0], value: '10m' },
    { type: 'capacitor', id: 'C', from: [8, 0], to: [8, 4], value: '1u' }, W([0, 4], [8, 4]), G([4, 4])] }, 1591.55);
  assert.equal(part(res, 'L').p, 0);
  assert.equal(part(res, 'C').p, 0);
  near(part(res, 'R').p, 0.05, 1e-6);
});

test('an op-amp is named inside its triangle', () => {
  for (const extra of [{}, { flipY: true }, { rotate: 90 }]) {
    const svg = C.draw({ components: [{ type: 'opamp', id: 'A2', at: [4, 4], ...extra }] }).svg;
    const m = /<text class="circ-t" x="([\d.-]+)" y="([\d.-]+)"[^>]*>A2</.exec(svg);
    assert.ok(Math.hypot(+m[1] - 136, +m[2] - 136) < 24, `${JSON.stringify(extra)}: ${m[1]},${m[2]}`);
  }
});
