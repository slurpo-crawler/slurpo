// Experiment E2 (docs/plan.md section 7): open site A chapters in the installed Chrome and record how
// the article is put on screen. Usage: node live.mjs <first index> <count> [pause seconds]
// Indexes are into out/chapters.json. Files already in the E1 spike cache are answered from it, so the
// site only gets the page itself and whatever the spike had not fetched. Prints structure, not story text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../e1/node_modules/playwright-core/index.mjs';
import { Fetcher, urlKey, isHtmlType } from '../e1/lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');
const [first = '0', count = '1', pause = '25'] = process.argv.slice(2);
// E2_LIST picks another list file in out/; E2_MOBILE=1 uses a phone-sized touch viewport (the user agent is not changed).
const chapters = JSON.parse(fs.readFileSync(path.join(OUT, process.env.E2_LIST || 'chapters.json'), 'utf8')).slice(Number(first), Number(first) + Number(count));
const mobile = process.env.E2_MOBILE === '1';
const cache = new Fetcher('A');
fs.mkdirSync(path.join(OUT, 'live'), { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, locale: 'vi-VN' } : { viewport: { width: 1280, height: 900 }, locale: 'vi-VN' });
const reports = [];
for (const ch of chapters) {
  const page = await context.newPage();
  const net = [];
  await page.route('**/*', (route) => {
    const req = route.request();
    const c = req.resourceType() !== 'document' && req.method() === 'GET' ? cache.cached(req.url()) : null;
    if (c?.status === 200 && !isHtmlType(c.headers['content-type']) && fs.existsSync(cache.bodyPath(req.url()))) {
      net.push({ type: req.resourceType(), host: new URL(req.url()).host, from: 'cache' });
      return route.fulfill({ status: 200, contentType: c.headers['content-type'], body: cache.body(req.url()) });
    }
    return route.continue();
  });
  page.on('response', (res) => {
    const req = res.request();
    if (/^(data|blob):/.test(req.url())) return;
    net.push({ type: req.resourceType(), host: new URL(req.url()).host, path: new URL(req.url()).pathname.slice(0, 70), status: res.status(), ct: res.headers()['content-type'], from: 'network' });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)));
  const report = { id: ch.id + (mobile ? '-mobile' : ''), errors };
  try {
    const res = await page.goto(ch.url, { waitUntil: 'load', timeout: 45000 });
    report.status = res.status();
    report.challenge = Boolean(res.headers()['cf-mitigated']);
    await page.waitForTimeout(4000);
    // Scroll through the article so anything that waits for visibility gets its chance.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < height; y += 700) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(150); }
    // Behave a little like a reader: move the pointer, select a paragraph, wait.
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.mouse.move(400, 300); await page.mouse.move(500, 420, { steps: 8 });
    await page.locator('.entry-content p').first().click({ clickCount: 3, timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(6000);
    report.mobile = mobile;
    report.dom = await page.evaluate(() => {
      const root = document.querySelector('.entry-content');
      if (!root) return { missing: true, title: document.title.slice(0, 60) };
      const all = [...root.querySelectorAll('*')];
      const tags = {};
      for (const e of all) tags[e.tagName.toLowerCase()] = (tags[e.tagName.toLowerCase()] || 0) + 1;
      const cs = (e, p) => getComputedStyle(e)[p];
      const withBg = all.filter((e) => cs(e, 'backgroundImage') !== 'none');
      const pseudo = all.filter((e) => ['::before', '::after'].some((p) => { const c = getComputedStyle(e, p).content; return c && c !== 'none' && c !== 'normal' && c !== '""'; }));
      return {
        textLength: root.innerText.length,
        tags,
        imgs: [...root.querySelectorAll('img')].map((i) => ({ scheme: (i.currentSrc || i.src).split(':')[0], head: (i.currentSrc || i.src).slice(0, 50), w: i.naturalWidth, h: i.naturalHeight, shownW: i.clientWidth, shownH: i.clientHeight, cls: i.className, alt: (i.alt || '').length, parent: i.parentElement.tagName.toLowerCase() + '.' + i.parentElement.className })),
        canvases: [...root.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, shownW: c.clientWidth, shownH: c.clientHeight, cls: c.className, parent: c.parentElement.tagName.toLowerCase() + '.' + c.parentElement.className })),
        svgs: root.querySelectorAll('svg').length,
        backgroundImages: withBg.map((e) => ({ tag: e.tagName.toLowerCase(), cls: e.className, head: cs(e, 'backgroundImage').slice(0, 40) })).slice(0, 10),
        pseudoContent: pseudo.length,
        shadowRoots: all.filter((e) => e.shadowRoot).length,
        fonts: [...new Set(all.filter((e) => e.tagName === 'P' || e.tagName === 'SPAN' || e.tagName === 'DIV').map((e) => cs(e, 'fontFamily')))].slice(0, 6),
        loadedFonts: [...document.fonts].map((f) => `${f.family} ${f.status}`).slice(0, 12),
        userSelect: cs(root, 'userSelect'),
        classes: [...new Set(all.flatMap((e) => [...e.classList]))].slice(0, 40),
        rootAttrs: [...root.attributes].map((a) => a.name),
      };
    });
    // The same block in the HTML the server sent (from the spike cache), for comparison.
    const staticHtml = cache.cached(ch.url) ? cache.body(ch.url).toString('utf8') : '';
    const m = /<div class="entry-content">([\s\S]*?)<div class="chapter-nav-wrap/.exec(staticHtml);
    report.static = m ? { textLength: m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').length, imgs: (m[1].match(/<img\b/g) || []).length } : null;
    // Save what the article shows as pictures.
    const dir = path.join(OUT, 'live', report.id);
    fs.mkdirSync(dir, { recursive: true });
    const pics = await page.evaluate(async () => {
      const root = document.querySelector('.entry-content');
      const out = [];
      if (!root) return out;
      for (const c of root.querySelectorAll('canvas')) { try { out.push({ kind: 'canvas', data: c.toDataURL('image/png') }); } catch (e) { out.push({ kind: 'canvas', error: String(e) }); } }
      for (const i of root.querySelectorAll('img')) {
        const src = i.currentSrc || i.src;
        if (/^(data|blob):/.test(src)) {
          try { const b = await (await fetch(src)).blob(); const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); out.push({ kind: src.split(':')[0], data }); } catch (e) { out.push({ kind: 'img', error: String(e) }); }
        } else out.push({ kind: 'url', url: src });
      }
      return out;
    });
    report.pictures = pics.map((p) => p.kind + (p.error ? ' error' : ''));
    pics.forEach((p, n) => {
      if (!p.data) return;
      const mm = /^data:image\/(\w+);base64,(.*)$/.exec(p.data);
      if (mm) fs.writeFileSync(path.join(dir, `${String(n).padStart(3, '0')}-${p.kind}.${mm[1] === 'jpeg' ? 'jpg' : mm[1]}`), Buffer.from(mm[2], 'base64'));
    });
    const box = await page.locator('.entry-content').first().boundingBox().catch(() => null);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(dir, 'page-top.png') });
    if (box) await page.locator('.entry-content').first().screenshot({ path: path.join(dir, 'article.png') }).catch((e) => { report.shotError = String(e).slice(0, 100); });
    fs.writeFileSync(path.join(dir, 'rendered.html'), await page.content());
  } catch (e) { report.error = String(e).slice(0, 200); }
  const byHost = {};
  for (const n of net) { const k = `${n.from} ${n.host} ${n.type}${n.status && n.status !== 200 ? ' ' + n.status : ''}`; byHost[k] = (byHost[k] || 0) + 1; }
  report.network = byHost;
  report.networkOther = net.filter((n) => n.from === 'network' && (n.type === 'xhr' || n.type === 'fetch' || n.type === 'image')).map((n) => `${n.type} ${n.host}${n.path} ${n.status} ${n.ct}`).slice(0, 15);
  reports.push(report);
  fs.mkdirSync(path.join(OUT, 'live', report.id), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'live', report.id, 'report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  await page.close();
  if (ch !== chapters.at(-1)) await new Promise((r) => setTimeout(r, Number(pause) * 1000));
}
await browser.close();
