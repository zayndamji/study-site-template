// node --test packages/distributions/tests/distributions.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const dir = new URL('..', import.meta.url);
const meta = JSON.parse(fs.readFileSync(new URL('package.json', dir), 'utf8'));
const defaults = Object.fromEntries(Object.entries(meta.options).map(([k, v]) => [k, v.default]));
defaults.locale = 'en-US';
const Study = { options: () => defaults, define() {}, $$: () => [] };
vm.runInNewContext(fs.readFileSync(new URL('distributions.js', dir), 'utf8'), { Study, console });
const D = Study.dist;

const near = (got, want, rel = 1e-9, msg = '') => assert.ok(
  Math.abs(got - want) <= rel * Math.max(Math.abs(want), 1e-300), `${msg} got ${got}, want ${want}`);
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
const fact = (n) => (n < 2 ? 1 : n * fact(n - 1));

test('normal values, tails and quantiles', () => {
  const z = D.make('normal', { mean: 0, sd: 1 });
  near(z.cdf(1.96), 0.9750021048517795, 1e-12);
  near(z.cdf(-1), 0.15865525393145705, 1e-12);
  near(z.cdf(-6), 9.865876450376946e-10, 1e-10);
  near(z.sf(10), 7.619853024160495e-24, 1e-10);
  near(z.cdf(-30), 4.906713927148187e-198, 1e-9);
  near(z.pdf(0), 1 / Math.sqrt(2 * Math.PI), 1e-14);
  near(z.quantile(0.975), 1.959963984540054, 1e-12);
  near(z.quantile(0.995), 2.5758293035489004, 1e-12);
  near(z.quantile(1e-10), -6.361340902404056, 1e-10);
  near(D.make('normal', { mean: 10, variance: 4 }).cdf(12), 0.8413447460685429, 1e-12);
  near(D.special.erf(1), 0.842700792949715, 1e-13);
});

test('student t, chi-square, F and beta against tables', () => {
  near(D.make('t', { df: 1 }).cdf(1), 0.75, 1e-12);
  near(D.make('t', { df: 2 }).cdf(1), 0.5 + 1 / (2 * Math.sqrt(3)), 1e-12);
  near(D.make('t', { df: 10 }).quantile(0.975), 2.2281388519649385, 1e-10);
  near(D.make('t', { df: 1 }).quantile(0.99), Math.tan(Math.PI * 0.49), 1e-10);
  near(D.make('t', { df: 30 }).quantile(0.025), -2.042272456301238, 1e-10);
  near(D.make('t', { df: 1e7 }).cdf(1.96), 0.9750021, 1e-6);
  near(D.make('chi-square', { df: 1 }).sf(3.841458820694124), 0.05, 1e-10);
  near(D.make('chi-square', { df: 2 }).cdf(4), 1 - Math.exp(-2), 1e-12);
  near(D.make('chi-square', { df: 10 }).quantile(0.95), 18.307038053275146, 1e-10);
  near(D.make('f', { df1: 1, df2: 1 }).cdf(1), 0.5, 1e-12);
  near(D.make('f', { df1: 2, df2: 10 }).sf(3), Math.pow(1 + 2 * 3 / 10, -5), 1e-12);
  near(D.make('f', { df1: 5, df2: 10 }).quantile(0.95), 3.325834529923155, 1e-9);
  const b = D.make('beta', { alpha: 2, beta: 3 });
  near(b.cdf(0.4), 6 * 0.16 - 8 * 0.064 + 3 * 0.0256, 1e-12);
  near(b.pdf(0.4), 12 * 0.4 * 0.36, 1e-12);
  near(D.make('beta', { alpha: 0.5, beta: 0.5 }).cdf(0.25), 2 / Math.PI * Math.asin(0.5), 1e-12);
  assert.equal(D.make('beta', { alpha: 0.5, beta: 0.5 }).pdf(0), Infinity);
});

test('gamma, exponential, uniform, lognormal', () => {
  const g = D.make('gamma', { shape: 3, rate: 2 });
  near(g.cdf(1.5), 1 - Math.exp(-3) * (1 + 3 + 4.5), 1e-12);
  near(g.pdf(1.5), 4 * 1.5 * 1.5 * Math.exp(-3), 1e-12);
  near(D.make('gamma', { shape: 3, scale: 0.5 }).cdf(1.5), g.cdf(1.5), 1e-14);
  near(D.make('gamma', { shape: 0.5, rate: 1 }).cdf(1), D.special.erf(1), 1e-12);
  const e = D.make('exponential', { rate: 2 });
  near(e.sf(30), Math.exp(-60), 1e-12);
  near(e.quantile(0.5), Math.LN2 / 2, 1e-13);
  assert.equal(e.cdf(-1), 0);
  near(D.make('uniform', { a: 2, b: 6 }).cdf(3), 0.25);
  near(D.make('lognormal', { meanlog: 1, sdlog: 2 }).cdf(Math.E), 0.5);
  near(D.make('lognormal', { meanlog: 0, sdlog: 1 }).mean, Math.exp(0.5));
});

test('discrete distributions against direct sums', () => {
  const b = D.make('binomial', { n: 20, p: 0.3 });
  const term = (k) => choose(20, k) * 0.3 ** k * 0.7 ** (20 - k);
  for (const k of [0, 3, 6, 19, 20]) near(b.pmf(k), term(k), 1e-12, 'pmf ' + k);
  near(b.cdf(5), [0, 1, 2, 3, 4, 5].reduce((s, k) => s + term(k), 0), 1e-12);
  near(b.sf(17), term(18) + term(19) + term(20), 1e-11);
  near(b.cdf(5.9), b.cdf(5));
  near(b.cdfLeft(5), b.cdf(4));
  near(b.sfLeft(5), b.sf(4));
  const p = D.make('poisson', { lambda: 4 });
  near(p.pmf(7), Math.exp(-4) * 4 ** 7 / fact(7), 1e-12);
  near(p.cdf(2), Math.exp(-4) * 13, 1e-12);
  near(p.sf(30), Array.from({ length: 30 }, (_, i) => Math.exp(-4) * 4 ** (31 + i) / fact(31 + i)).reduce((a, c) => a + c), 1e-9);
  const h = D.make('hypergeometric', { N: 50, K: 5, n: 10 });
  const ht = (k) => choose(5, k) * choose(45, 10 - k) / choose(50, 10);
  for (const k of [0, 1, 5]) near(h.pmf(k), ht(k), 1e-11);
  near(h.cdf(1), ht(0) + ht(1), 1e-11);
  near(h.sf(3), ht(4) + ht(5), 1e-11);
  near(h.mean, 1);
  const trials = D.make('geometric', { p: 0.2 }, { convention: 'trials' });
  const fails = D.make('geometric', { p: 0.2 }, { convention: 'failures' });
  near(trials.pmf(3), 0.8 * 0.8 * 0.2);
  near(fails.pmf(2), 0.8 * 0.8 * 0.2);
  near(trials.cdf(3), 1 - 0.8 ** 3);
  near(trials.mean, 5);
  near(fails.mean, 4);
  assert.equal(trials.pmf(0), 0);
  const nb = D.make('negative-binomial', { r: 3, p: 0.4 });
  const nt = (k) => choose(k + 2, k) * 0.4 ** 3 * 0.6 ** k;
  for (const k of [0, 1, 7]) near(nb.pmf(k), nt(k), 1e-12);
  near(nb.cdf(3), nt(0) + nt(1) + nt(2) + nt(3), 1e-12);
  near(D.make('negative-binomial', { r: 3, p: 0.4 }, { convention: 'trials' }).pmf(10), nt(7), 1e-12);
  near(D.make('bernoulli', { p: 0.3 }).cdf(0), 0.7);
  near(D.make('discrete-uniform', { a: 1, b: 6 }).variance, 35 / 12);
  const tab = D.make('table', { values: [5, 1, 2.5], weights: [1, 2, 1] });
  near(tab.cdf(2.5), 0.75);
  near(tab.sfLeft(2.5), 0.5);
  near(tab.mean, 2.375);
  assert.equal(tab.quantile(0.5), 1);
  assert.equal(tab.quantile(0.51), 2.5);
});

test('large and extreme parameters', () => {
  const b = D.make('binomial', { n: 1e6, p: 0.5 });
  // Stirling: C(2m, m) / 4^m = (1 − 1/(8m) + …) / sqrt(pi m)
  near(b.pmf(5e5), (1 - 1 / 4e6) / Math.sqrt(Math.PI * 5e5), 1e-11);
  near(b.cdf(5e5 - 1) + b.pmf(5e5) / 2, 0.5, 1e-10);
  near(b.cdf(501000), D.special.normalPQ(2.001)[0], 1e-5);
  const p = D.make('poisson', { lambda: 1e6 });
  assert.ok(Math.abs(p.cdf(1e6) - 0.500265962) < 1e-6);
  near(D.make('binomial', { n: 100, p: 0.01 }).sf(20), Array.from({ length: 30 }, (_, i) => choose(100, 21 + i) * 0.01 ** (21 + i) * 0.99 ** (79 - i)).reduce((a, c) => a + c), 1e-9);
  assert.ok(D.make('binomial', { n: 1000, p: 0.5 }).pmf(0) > 0);
  near(D.make('binomial', { n: 1000, p: 0.5 }).pmf(0), 2 ** -1000, 1e-10);
});

test('quantile round trips', () => {
  const cont = [['normal', { mean: 3, sd: 2 }], ['gamma', { shape: 0.3, rate: 1 }], ['gamma', { shape: 400, rate: 2 }],
    ['beta', { alpha: 0.5, beta: 8 }], ['chi-square', { df: 1 }], ['t', { df: 1.5 }], ['f', { df1: 3, df2: 7 }],
    ['lognormal', { meanlog: 0, sdlog: 1 }], ['exponential', { scale: 5 }]];
  for (const [name, params] of cont) {
    const d = D.make(name, params);
    for (const q of [1e-8, 0.01, 0.3, 0.5, 0.9, 0.999999]) near(d.cdf(d.quantile(q)), q, 1e-8, `${name} ${q}`);
    near(d.sf(d.quantile(1 - 1e-7)), 1 - (1 - 1e-7), 1e-6, name);
  }
  const disc = [['binomial', { n: 37, p: 0.41 }], ['poisson', { lambda: 250 }], ['geometric', { p: 0.001 }],
    ['hypergeometric', { N: 1000, K: 300, n: 100 }], ['negative-binomial', { r: 2.5, p: 0.1 }], ['discrete-uniform', { a: -3, b: 9 }]];
  for (const [name, params] of disc) {
    const d = D.make(name, params);
    for (const q of [0.001, 0.25, 0.5, 0.75, 0.999]) {
      const k = d.quantile(q);
      assert.ok(d.cdf(k) >= q - 1e-9 && d.cdfLeft(k) < q + 1e-9, `${name} ${q} ${k}`);
    }
    const k = d.quantile(0.5);
    assert.equal(d.quantile(d.cdf(k)), k, name);
  }
});

test('undefined and infinite moments', () => {
  assert.ok(Number.isNaN(D.make('t', { df: 1 }).mean));
  assert.equal(D.make('t', { df: 2 }).variance, Infinity);
  assert.equal(D.make('f', { df1: 3, df2: 2 }).mean, Infinity);
  near(D.make('f', { df1: 3, df2: 10 }).mean, 1.25);
});

test('queries and continuity correction', () => {
  const b = D.make('binomial', { n: 10, p: 0.5 });
  near(D.prob(b, { type: 'between', a: 4, b: 6 }), 672 / 1024, 1e-12);
  near(D.prob(b, { type: 'lt', a: 3 }), 56 / 1024, 1e-12);
  near(D.prob(b, { type: 'ge', a: 8 }), 56 / 1024, 1e-12);
  near(D.prob(b, { type: 'gt', a: 8 }), 11 / 1024, 1e-12);
  assert.equal(D.prob(b, { type: 'between', a: 6, b: 4 }), 0);
  const n = D.make('normal', { mean: 5, sd: Math.sqrt(2.5) });
  near(D.prob(n, { type: 'ge', a: 8 }, true), D.special.normalPQ(2.5 / Math.sqrt(2.5))[1], 1e-12);
  near(D.prob(n, { type: 'lt', a: 3 }, true), n.cdf(2.5), 1e-12);
  near(D.prob(D.make('normal', { mean: 0, sd: 1 }), { type: 'between', a: 8, b: 9 }), 6.219832e-16, 1e-5);
});

test('seeded sampling and histogram', () => {
  const d = D.make('normal', { mean: 10, sd: 3 });
  assert.deepEqual([...D.sample(d, 5, 42)], [...D.sample(d, 5, 42)]);
  assert.notDeepEqual([...D.sample(d, 5, 42)], [...D.sample(d, 5, 43)]);
  const stats = (v) => { const m = v.reduce((a, b) => a + b) / v.length; return [m, v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length]; };
  const cases = [['normal', { mean: 10, sd: 3 }], ['gamma', { shape: 0.5, rate: 2 }], ['beta', { alpha: 2, beta: 5 }], ['chi-square', { df: 4 }],
    ['exponential', { rate: 3 }], ['lognormal', { meanlog: 0, sdlog: 0.5 }], ['uniform', { a: 1, b: 2 }], ['t', { df: 12 }], ['f', { df1: 6, df2: 30 }],
    ['binomial', { n: 30, p: 0.2 }], ['poisson', { lambda: 3 }], ['geometric', { p: 0.3 }], ['hypergeometric', { N: 40, K: 15, n: 8 }],
    ['negative-binomial', { r: 4, p: 0.6 }], ['table', { values: [0, 1, 5], probs: [0.5, 0.3, 0.2] }]];
  for (const [name, params] of cases) {
    const x = D.make(name, params);
    const [m, v] = stats(D.sample(x, 20000, 1));
    assert.ok(Math.abs(m - x.mean) < 5 * x.sd / Math.sqrt(20000), `${name} mean ${m} ${x.mean}`);
    near(v, x.variance, 0.15, name + ' variance');
  }
  const [m, v] = stats(D.sampleMeans(D.make('exponential', { rate: 1 }), 4000, 25, 5));
  near(m, 1, 0.02);
  near(v, 1 / 25, 0.12);
  const h = D.histogram([0, 0.5, 1, 1.5, 2, 9], 0, 1, 2);
  assert.deepEqual([...h.counts], [2, 3]);
  assert.equal(h.outside, 1);
  near(h.bars[0].density, 2 / 6);
});

test('validation and formatting', () => {
  assert.deepEqual([...D.validate('poisson', { lambda: 2 })], []);
  for (const [name, params] of [['nope', {}], ['binomial', { n: 2.5 }], ['binomial', { p: 2 }], ['poisson', { lambda: 0 }],
    ['uniform', { a: 1, b: 1 }], ['gamma', { rate: 1, scale: 1 }], ['hypergeometric', { N: 5, K: 9 }], ['normal', { sigma: 1 }],
    ['table', { values: [1, 2], probs: [0.5, 0.6] }], ['exponential', { rate: 'x' }]]) {
    assert.ok(D.validate(name, params).length > 0, name + JSON.stringify(params));
  }
  assert.throws(() => D.make('normal', { sd: -1 }));
  assert.equal(D.format(NaN), 'undefined');
  assert.equal(D.format(-2), '−2');
  assert.equal(D.format(3.2e-12), '3.2×10⁻¹²');
  assert.equal(D.format(0.123456), '0.1235');
});

test('a loaded value names parameters and the question, in any spelling', () => {
  const read = (v) => JSON.parse(JSON.stringify(D.readLoad(v, ['a', 'b'])));
  assert.deepEqual(read({ b: '8', a: 5, query: { type: 'le', a: 6 } }), { params: { a: 5, b: 8 }, query: { type: 'le', a: 6 } });
  assert.deepEqual(read({ params: { a: 5 }, queryType: 'gt', queryA: '6.5' }), { params: { a: 5 }, query: { type: 'gt', a: 6.5 } });
  assert.deepEqual(read({ queryP: 0.9 }), { params: {}, query: { p: 0.9 } });
  assert.equal(D.readLoad({ other: 1 }, ['a']), null);
});
