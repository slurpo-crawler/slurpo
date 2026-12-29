// Experiment E2: make text-image samples with exact reference text. Site A turned out to serve its
// article text as ordinary text, so there are no script-made images to save. Instead this renders
// paragraphs of the mirrored site A chapters in Chrome, with the site's own stylesheet, and saves each
// as a picture (what a script drawing the text would produce) next to its exact text. No network: the
// pages come from the E1 spike mirror and every non-local request is blocked.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from '../e1/node_modules/playwright-core/index.mjs';
import { urlKey } from '../e1/lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(HERE, '..', 'e1', 'out', 'spike', 'A', 'mirror');
const manifest = JSON.parse(fs.readFileSync(path.join(root, '..', 'manifest.json'), 'utf8'));
const chapters = JSON.parse(fs.readFileSync(path.join(HERE, 'out', 'chapters.json'), 'utf8'));
const dir = path.join(HERE, 'out', 'samples');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const want = 20;
const picked = [];
for (const scale of [1, 2]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: scale });
  await context.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  let n = 0;
  for (const ch of chapters) {
    const file = manifest[urlKey(ch.url)];
    const page = await context.newPage();
    await page.goto(origin + '/' + file.split('/').map(encodeURIComponent).join('/'), { waitUntil: 'load' });
    const paras = page.locator('.entry-content p');
    const texts = await paras.evaluateAll((els) => els.map((e) => e.innerText));
    const usable = texts.map((t, i) => ({ t, i })).filter((x) => x.t.trim().length >= 250 && x.t.trim().length <= 1200);
    // Three paragraphs per chapter (four from long chapters), spread through it, until there are twenty.
    const spread = (k) => (usable.length <= k ? usable : Array.from({ length: k }, (_, j) => usable[Math.round((j * (usable.length - 1)) / (k - 1))]));
    const take = spread(usable.length >= 8 ? 4 : 3);
    for (const x of take) {
      if (n >= want) break;
      n++;
      const id = 's' + String(n).padStart(2, '0');
      const style = await paras.nth(x.i).evaluate((e) => { const c = getComputedStyle(e); return { font: c.fontFamily, size: c.fontSize, lineHeight: c.lineHeight, color: c.color, width: e.clientWidth }; });
      await paras.nth(x.i).screenshot({ path: path.join(dir, `${id}${scale === 2 ? '@2x' : ''}.png`) });
      if (scale === 1) { fs.writeFileSync(path.join(dir, `${id}.txt`), x.t); picked.push({ id, chapter: ch.id, chars: x.t.trim().length, style }); }
    }
    await page.close();
  }
  await context.close();
}
await browser.close();
server.close();
fs.writeFileSync(path.join(dir, 'samples.json'), JSON.stringify(picked, null, 1));
console.log(picked.length, 'samples;', picked.reduce((a, p) => a + p.chars, 0), 'reference characters; style', JSON.stringify(picked[0]?.style));
