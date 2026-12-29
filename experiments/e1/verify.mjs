// Experiment E1 offline check. Usage: node verify.mjs <site letter> <spike|wget|sitesucker>
// Serves one mirror from a local static server, opens the sample pages in the installed Chrome through
// Playwright with every non-local request blocked, and counts what goes wrong.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { OUT, urlKey } from './lib.mjs';

const [site, tool] = process.argv.slice(2);
const dir = path.join(OUT, tool, site);
const root = path.join(dir, 'mirror');
const sample = JSON.parse(fs.readFileSync(path.join(OUT, `sample-${site}.json`), 'utf8'));
const pages = [sample.home, ...sample.listing, ...sample.pages];
const manifestRaw = fs.existsSync(path.join(dir, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) : {};
const manifest = new Map(Object.entries(manifestRaw).map(([k, v]) => [k.startsWith('//') ? k : urlKey(k), v]));

// Where a tool put a page. The spike and Wget have manifests; otherwise guess the usual names.
function localFile(url) {
  const hit = manifest.get(urlKey(url));
  const u = new URL(url);
  const p = decodeURIComponent(u.pathname);
  // Guessed names are only tried for URLs without a query string, so "/?s=x" is not mistaken for "/".
  const guesses = [hit, hit && hit + '.html', ...(u.search ? [] : [u.host + p + (p.endsWith('/') ? 'index.html' : ''), u.host + p + '.html', u.host + p + '/index.html', u.host + p])].filter(Boolean);
  return guesses.find((g) => fs.existsSync(path.join(root, g)) && fs.statSync(path.join(root, g)).isFile()) ?? null;
}

const TYPES = { '.html': 'text/html', '.htm': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.xml': 'application/xml', '.txt': 'text/plain' };
function sniff(file, buf) {
  const ext = path.extname(file).toLowerCase();
  if (TYPES[ext]) return TYPES[ext];
  const base = path.basename(file).toLowerCase();
  for (const e of Object.keys(TYPES)) if (base.includes(e + '?') || base.includes(e + '@') || base.includes(e + '%3f')) return TYPES[e];
  const head = buf.subarray(0, 200).toString('latin1').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') ? 'text/html' : 'application/octet-stream';
}
const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { rel = req.url; }
  let file = path.join(root, rel);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
  const buf = fs.readFileSync(file);
  res.writeHead(200, { 'content-type': sniff(file, buf), 'cache-control': 'no-store' }).end(buf);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const toUrl = (file) => origin + '/' + file.split('/').map(encodeURIComponent).join('/');

const sampleKeys = new Set(pages.map(urlKey));
// "Same site" = the mirrored site's own host or a subdomain of it; everything else is third party (ads, analytics, CDNs).
const siteHost = new URL(sample.home).host.replace(/^www\./, '');
const sameSite = (u) => { try { const h = new URL(u).host.replace(/^www\./, ''); return h === siteHost || h.endsWith('.' + siteHost); } catch { return false; } };
const shots = path.join(OUT, 'shots', site);
fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];
for (let i = 0; i < pages.length; i++) {
  const url = pages[i];
  const role = i === 0 ? 'home' : i <= sample.listing.length ? 'listing' : 'page';
  const file = localFile(url);
  const r = { n: i, role, saved: Boolean(file), localFailed: 0, externalBlocked: 0, externalByType: {}, consoleErrors: 0, pageErrors: 0, liveLinksToSample: 0, liveLinksToSaved: 0, brokenLocalLinks: 0, localLinks: 0, brokenImages: 0, images: 0, textLength: 0, externalSameSite: 0, sameSiteUrls: [], externalUrls: [], localFailedUrls: [], liveSavedUrls: [] };
  results.push(r);
  if (!file) continue;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const req = route.request();
    if (req.url().startsWith(origin) || req.url().startsWith('data:') || req.url().startsWith('blob:')) return route.continue();
    r.externalBlocked++;
    if (sameSite(req.url())) { r.externalSameSite++; r.sameSiteUrls.push(req.resourceType() + ' ' + req.url().slice(0, 140)); }
    if (r.externalUrls.length < 40) r.externalUrls.push(req.resourceType() + ' ' + req.url().slice(0, 140));
    r.externalByType[req.resourceType()] = (r.externalByType[req.resourceType()] || 0) + 1;
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) r.consoleErrors++; });
  page.on('pageerror', () => { r.pageErrors++; });
  page.on('response', (res) => { if (res.url().startsWith(origin) && res.status() >= 400) { r.localFailed++; r.localFailedUrls.push(res.url().slice(origin.length, origin.length + 140)); } });
  try {
    await page.goto(toUrl(file), { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.scrollTo(0, 0));
    const dom = await page.evaluate(() => ({
      links: [...document.querySelectorAll('a[href]')].map((a) => a.href),
      images: [...document.images].filter((im) => im.currentSrc || im.getAttribute('src')).map((im) => im.complete && im.naturalWidth > 0),
      textLength: (document.body?.innerText || '').length,
    }));
    r.images = dom.images.length;
    r.brokenImages = dom.images.filter((ok) => !ok).length;
    r.textLength = dom.textLength;
    for (const href of new Set(dom.links)) {
      if (href.startsWith(origin)) {
        r.localLinks++;
        let rel;
        try { rel = decodeURIComponent(new URL(href).pathname); } catch { rel = new URL(href).pathname; }
        const f = path.join(root, rel);
        if (!(fs.existsSync(f) && (fs.statSync(f).isFile() || fs.existsSync(path.join(f, 'index.html'))))) r.brokenLocalLinks++;
      } else if (/^https?:/.test(href)) {
        if (sampleKeys.has(urlKey(href))) r.liveLinksToSample++;
        if (localFile(href)) { r.liveLinksToSaved++; r.liveSavedUrls.push(href.slice(0, 140)); }
      }
    }
    await page.screenshot({ path: path.join(shots, `${String(i).padStart(2, '0')}-${tool}.jpg`), type: 'jpeg', quality: 60 });
  } catch (e) { r.error = String(e).slice(0, 200); }
  await context.close();
}
await browser.close();
server.close();
const sum = (k) => results.reduce((a, r) => a + r[k], 0);
const byType = {};
for (const r of results) for (const [t, n] of Object.entries(r.externalByType)) byType[t] = (byType[t] || 0) + n;
const totals = { site, tool, pages: results.length, pagesSaved: results.filter((r) => r.saved).length, pageLoadErrors: results.filter((r) => r.error).length };
const numeric = (r) => Object.fromEntries(Object.entries(r).filter(([, v]) => !Array.isArray(v)));
for (const k of ['localFailed', 'externalBlocked', 'externalSameSite', 'consoleErrors', 'pageErrors', 'liveLinksToSample', 'liveLinksToSaved', 'brokenLocalLinks', 'localLinks', 'brokenImages', 'images', 'textLength']) totals[k] = sum(k);
totals.externalByType = byType;
fs.writeFileSync(path.join(OUT, `verify-${site}-${tool}.json`), JSON.stringify({ totals, results }, null, 1));
console.log(JSON.stringify(totals));
