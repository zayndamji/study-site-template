/* Open every page of built sites in a real browser: script errors, sideways scrolling and accessibility
   (axe, WCAG 2.1 AA) at desktop and phone width; then a few behaviours of the core.

     npm install --no-save playwright axe-core && npx playwright install chromium     (once)
     node tests/browser.cjs <built site folder> …

   With no folder it only tests the behaviours, on small sites it builds itself. */
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const AXE = fs.readFileSync(process.env.AXE_PATH || require.resolve('axe-core/axe.min.js'), 'utf8');

const STUDY = path.join(__dirname, '..', 'tools', 'study.py');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const study = (...args) => execFileSync('python3', [STUDY, ...args], { stdio: 'pipe' });

function serve(dir) {
  const server = http.createServer((req, res) => {
    fs.readFile(path.join(dir, decodeURIComponent(req.url.split('?')[0])), (err, body) => {
      res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(req.url.split('?')[0])] || 'application/octet-stream' });
      res.end(body);
    });
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

async function sweep(browser, dir) {
  const site = await serve(dir);
  const problems = [];
  const jobs = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) for (const view of [[1280, 'light'], [1280, 'dark'], [375, 'light'], [375, 'dark']]) jobs.push([file, ...view]);
  const total = jobs.length;
  async function worker() {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [file, width, colorScheme] = job;
      const say = (msg) => problems.push(`${file} at ${width}px, ${colorScheme}: ${msg}`);
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme });
      await context.route(/^https:/, (r) => r.abort());   // web fonts: not needed, and not always reachable
      const page = await context.newPage();
      page.on('pageerror', (e) => say(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/net::ERR_FAILED/.test(m.text())) say(m.text() + ' ' + (m.location().url || '')); });
      await page.goto(site.url + file);
      await page.waitForTimeout(250);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) say(`the page scrolls sideways by ${over}px`);
      await page.evaluate(AXE);
      const found = await page.evaluate(() => axe.run({ preload: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        // experimental: compares text letter by letter, so "hall = 1" on a control showing "hall 1" fails
        rules: { 'label-content-name-mismatch': { enabled: false } } }));
      found.violations.forEach((v) => say(`${v.id} (${v.nodes.length}×): ${v.nodes[0].html.slice(0, 140)}`));
      await context.close();
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, worker));
  site.close();
  console.log(`${dir}: ${total} views, ${problems.length} problem(s)`);
  problems.sort().forEach((p) => console.log('  ' + p));
  return problems.length;
}

async function behaviours(browser) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-browser-'));
  const root = path.join(dir, 'site');
  study('new', root, '--title', 'T', '--noun', 'Lecture');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'site.json')));
  Object.assign(config, {
    kinds: { lecture: { noun: 'Lecture' }, lab: { noun: 'Lab' } },
    pages: [{ id: '01', kind: 'lecture', title: 'About x86' }, { id: '86', kind: 'lecture', title: 'Other' },
      { id: '01', kind: 'lab', title: 'Lab one' }, { id: '07', kind: 'lab', title: 'Lab seven' }],
    packages: { 'page-search': {} },
  });
  fs.writeFileSync(path.join(root, 'site.json'), JSON.stringify(config));
  for (const f of ['lectures/01', 'lectures/86', 'labs/01', 'labs/07']) {
    const to = path.join(root, 'content', f + '.html');
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, `<section class="note" id="s1"><h2>First</h2><p>Only in ${f.replace('/', '')}.</p>
      <details class="reveal"><summary>Proof</summary><div class="body"><p id="fold">folded</p></div></details></section>
      <section class="note" id="s2"><h2>Second</h2></section>`);
  }
  study('build', root);
  const site = await serve(path.join(root, 'dist'));
  const page = await (await browser.newContext()).newPage();
  await page.route(/^https:/, (r) => r.abort());
  const progress = async (file) => { await page.goto(site.url + file); return page.textContent('.rail .progress .txt'); };

  // review progress is kept per kind, and old progress moves to its new key
  await page.goto(site.url + 'index.html');
  await page.evaluate(() => { localStorage.setItem('t:reviewed:07', '["s1"]'); localStorage.setItem('t:total:07', '2'); });
  assert.match(await progress('lab-07.html'), /^1 \/ 2/);
  await page.goto(site.url + 'lecture-01.html');
  await page.click('.review button');
  assert.match(await progress('lecture-01.html'), /^1 \/ 2/);
  assert.match(await progress('lab-01.html'), /^0 \/ 2/);

  // home search: numbers find pages, words that end in a number are words
  await page.goto(site.url + 'index.html');
  const search = async (q) => { await page.fill('#catalog-search', q); return page.$$eval('[data-search-row]:not([hidden]) .ttl', (e) => e.map((x) => x.textContent)); };
  assert.deepEqual(await search('x86'), ['About x86']);
  assert.deepEqual(await search('86'), ['Other']);
  assert.deepEqual(await search('lab 1'), ['Lab one']);
  assert.deepEqual(await search('1'), ['About x86', 'Lab one']);
  assert.deepEqual(await search('only in labs07'), []);
  await page.waitForSelector('.ps-list a');
  assert.deepEqual(await page.$$eval('.ps-list a', (e) => e.map((x) => x.getAttribute('href'))), ['lab-07.html#s1']);
  assert.equal(await page.isVisible('#empty-state'), false);

  // printing shows folded text
  await page.goto(site.url + 'lecture-01.html');
  const shown = () => page.$eval('#fold', (e) => e.checkVisibility({ contentVisibilityAuto: true }));
  assert.equal(await shown(), false);
  await page.emulateMedia({ media: 'print' });
  await page.waitForFunction(() => document.getElementById('fold').checkVisibility({ contentVisibilityAuto: true }), null, { timeout: 5000 });
  site.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('behaviours: OK');
}

(async () => {
  const browser = await chromium.launch();
  let bad = 0;
  try {
    await behaviours(browser);
    for (const dir of process.argv.slice(2)) bad += await sweep(browser, dir);
  } finally { await browser.close(); }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
