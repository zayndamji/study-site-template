import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root)));
const options = Object.fromEntries(Object.entries(pkg.options).map(([k, v]) => [k, v.default]));
const Study = { options: () => options, define() {}, $$: () => [] };
vm.runInContext(fs.readFileSync(new URL('state-machine.js', root), 'utf8'), vm.createContext({ Study }));
const SM = Study.stateMachine;
const plain = (v) => JSON.parse(JSON.stringify(v));

const at = (id, more) => ({ id, x: 0, y: 0, ...more });
const E = (from, to, on, output) => ({ from, to, on, ...(output === undefined ? {} : { output }) });

// 1 is written when the last two symbols were both 1
const mealy = { alphabet: ['0', '1'], start: 'A', states: [at('A'), at('B')],
  edges: [E('A', 'A', ['0'], '0'), E('A', 'B', ['1'], '0'), E('B', 'A', ['0'], '0'), E('B', 'B', ['1'], '1')] };

test('Mealy outputs and labels', () => {
  const m = SM.model(mealy);
  assert.equal(m.outputs, 'mealy');
  assert.equal(m.edges[1].shown, '1 / 0');
  assert.equal(SM.outputText(SM.outputs(m, '0110111')), '0010011');
  const listed = SM.model({ alphabet: ['a', 'b'], start: 'A', states: [at('A')], edges: [E('A', 'A', ['a', 'b'], ['x', 'y'])] });
  assert.equal(listed.edges[0].shown, 'a/x, b/y');
  assert.deepEqual(plain(SM.outputs(listed, 'abba')), ['x', 'y', 'y', 'x']);
});

test('Moore outputs include the start state', () => {
  const m = SM.model({ alphabet: ['t'], start: 'r', states: [at('r', { output: 'R' }), at('g', { output: 'G' })], edges: [E('r', 'g', ['t']), E('g', 'r', ['t'])] });
  assert.equal(m.outputs, 'moore');
  assert.deepEqual(plain(SM.outputs(m, 'ttt')), ['R', 'G', 'R', 'G']);
});

test('a missing move has no output', () => {
  const m = SM.model({ alphabet: ['a'], start: 'A', states: [at('A'), at('B')], edges: [E('A', 'B', ['a'], '1')] });
  assert.deepEqual(plain(SM.outputs(m, 'aa')), ['1', null]);
  assert.equal(SM.outputText(['1', null]), '1—');
});

test('a verdict only where acceptance means something', () => {
  assert.equal(SM.model(mealy).judges, false);
  assert.equal(SM.model({ ...mealy, verdict: true }).judges, true);
  const some = { ...mealy, states: [at('A', { accept: true }), at('B')] };
  assert.equal(SM.model(some).judges, true);
  assert.equal(SM.model({ ...some, verdict: false }).judges, false);
  assert.equal(SM.model(mealy).outputs && SM.model({ alphabet: ['a'], start: 'A', states: [at('A')], edges: [] }).outputs, null);
});
