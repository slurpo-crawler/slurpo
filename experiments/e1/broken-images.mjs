// Lists the images a mirrored page fails to show, with what the saved file really is. Usage: node broken-images.mjs <site> <tool> <page index>
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { OUT, urlKey } from './lib.mjs';
const [site, tool, idx] = process.argv.slice(2);
const root = path.join(OUT, tool, site, 'mirror');
const sample = JSON.parse(fs.readFileSync(path.join(OUT, `sample-${site}.json`), 'utf8'));
const url = [sample.home, ...sample.listing, ...sample.pages][Number(idx)];
const raw = JSON.parse(fs.readFileSync(path.join(OUT, tool, site, 'manifest.json'), 'utf8'));
const file = raw[urlKey(url)] ?? raw[url];
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
await page.goto(origin + '/' + file.split('/').map(encodeURIComponent).join('/'), { waitUntil: 'load' });
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(1500);
const bad = await page.evaluate(() => [...document.images].filter((i) => (i.currentSrc || i.getAttribute('src')) && !(i.complete && i.naturalWidth > 0)).map((i) => ({ src: i.currentSrc || i.src, loading: i.loading, complete: i.complete })));
for (const b of bad) {
  let kind = 'outside';
  if (b.src.startsWith(origin)) { const f = path.join(root, decodeURIComponent(new URL(b.src).pathname)); kind = fs.existsSync(f) ? execFileSync('file', ['-b', f], { encoding: 'utf8' }).trim().slice(0, 60) : 'missing'; }
  console.log(path.extname(new URL(b.src).pathname), '| loading', b.loading, '| complete', b.complete, '|', kind);
}
await browser.close(); server.close();
