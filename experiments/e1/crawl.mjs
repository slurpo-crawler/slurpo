// Experiment E1 spike crawler. Usage: node crawl.mjs <site letter> <stage>
//   home    robots.txt and the home page; prints the shapes of the links found
//   sample  picks the fixed sample (home, 2 listing pages, 20 story or chapter pages) using
//           sample-rules.local.yaml and writes out/sample-<site>.json
//   fetch   fetches the sample pages and everything they need, one request per second
//   cond    repeats a few requests with validators to see whether the server answers 304
// Every answer is cached under out/spike/<site>/.state, so a stage never repeats a request.
import fs from 'node:fs';
import path from 'node:path';
import { Fetcher, loadSites, loadEnvFile, urlKey, OUT, ROOT, isHtmlType, isCssType } from './lib.mjs';
import { scanHtml, scanCss, detectCharset } from './extract.mjs';

const [site, stage] = process.argv.slice(2);
const sites = loadSites();
if (!sites[site] || !stage) { console.error('usage: node crawl.mjs <A-E> <home|sample|fetch|cond>'); process.exit(2); }
loadEnvFile();
const start = sites[site];
const fetcher = new Fetcher(site, { basicAuthHost: site === 'B' ? new URL(start).host : null });
const PAGE_ACCEPT = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8';
const samplePath = path.join(OUT, `sample-${site}.json`);
const bare = (h) => h.replace(/^www\./, '');

async function page(url, referer) {
  const r = await fetcher.get(url, { accept: PAGE_ACCEPT, referer, tag: 'page' });
  if (!r.rec || r.rec.status !== 200 || !isHtmlType(r.rec.headers['content-type'])) return { ...r, scan: null };
  const buf = fetcher.body(r.rec.url);
  return { ...r, scan: scanHtml(buf, r.finalUrl, detectCharset(buf, r.rec.headers['content-type'])) };
}
const describe = (r) => r.robotsBlocked ? `robots-blocked (${r.robotsBlocked})` : r.rec ? `${r.rec.status ?? r.rec.error}${r.rec.challenge ? ' CHALLENGE' : ''} ${r.rec.headers?.['content-type'] ?? ''} ${r.rec.bytes ?? 0}B ${r.rec.totalMs}ms` : r.error;
const siteLinks = (p, host) => [...new Set(p.scan.urls.filter((u) => u.kind === 'link' && bare(new URL(u.abs).host) === host).map((u) => u.abs))];

async function home() {
  const h = await page(start);
  const robots = await fetcher.robotsFor(start);
  console.log(`site ${site}: robots.txt ${robots.status}, ${robots.ruleCount} rules for us, crawl-delay ${robots.crawlDelay}, sitemaps ${robots.sitemaps.length}`);
  console.log(`home: ${describe(h)}; redirects ${h.chain.length - 1}`);
  return h;
}

if (stage === 'home') {
  const h = await home();
  if (h.scan) {
    const host = bare(new URL(h.finalUrl).host);
    const links = siteLinks(h, host);
    const firstCount = {};
    for (const l of links) { const s = new URL(l).pathname.split('/')[1] || ''; firstCount[s] = (firstCount[s] || 0) + 1; }
    const shapes = {};
    for (const l of links) {
      const u = new URL(l);
      const segs = u.pathname.split('/').slice(1);
      const shape = '/' + segs.map((s, i) => (s === '' ? '' : i === 0 && firstCount[s] >= 3 ? s : /^\d+$/.test(s) ? 'N' : s.replace(/[^-./]+/g, (w) => (/^\d+$/.test(w) ? 'N' : 'w')).replace(/(w-)+w/g, 'slug'))).join('/') + (u.search ? '?…' : '');
      (shapes[shape] ||= []).push(l);
    }
    const kinds = {};
    for (const u of h.scan.urls) kinds[u.kind] = (kinds[u.kind] || 0) + 1;
    console.log('refs by kind:', kinds, 'base:', h.scan.base, 'parse errors:', h.scan.parseErrors);
    for (const [shape, list] of Object.entries(shapes).sort((a, b) => b[1].length - a[1].length)) console.log(String(list.length).padStart(4), shape, ' e.g.', list.slice(0, 2).join('  '));
  }
}

if (stage === 'sample') {
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'sample-rules.local.yaml'), 'utf8'))[site];
  const h = await home();
  if (!h.scan) { console.error('home page not usable'); process.exit(1); }
  if (rules.sameAs) {
    // A static copy of another site: take the same pages, so the two can be compared.
    const other = JSON.parse(fs.readFileSync(path.join(OUT, `sample-${rules.sameAs}.json`), 'utf8'));
    const map = (u) => new URL(new URL(u).pathname.replace(/\/$/, '/index.html'), h.finalUrl).href;
    // Keep the pages that exist in the copy, then fill up from the copy's own listing pages.
    const host = bare(new URL(h.finalUrl).host);
    const taken = new Set();
    const pages = [];
    for (const u of other.pages.map(map)) { const p = await page(u, h.finalUrl); if (p.scan) { pages.push(u); taken.add(urlKey(u)); } }
    const shared = pages.length;
    const listing = rules.listingUrls.map((p) => new URL(p, h.finalUrl).href);
    for (const l of listing) {
      taken.add(urlKey(l));
      const p = await page(l, h.finalUrl);
      console.log('listing', describe(p));
      for (const x of p.scan ? siteLinks(p, host) : []) {
        if (pages.length >= 20 || taken.has(urlKey(x)) || !new RegExp(rules.page).test(new URL(x).pathname)) continue;
        taken.add(urlKey(x)); pages.push(x);
      }
    }
    fs.writeFileSync(samplePath, JSON.stringify({ site, home: h.finalUrl, listing, pages, sharedWithOther: shared }, null, 2));
    console.log(`sample for ${site}: ${shared} pages shared with ${rules.sameAs}, ${pages.length} pages in all`);
    process.exit(0);
  }
  const host = bare(new URL(h.finalUrl).host);
  const homeKey = urlKey(h.finalUrl);
  const pick = (links, re, n, taken) => {
    const out = [];
    for (const l of links) {
      if (out.length >= n) break;
      if (!new RegExp(re).test(new URL(l).pathname + new URL(l).search) || taken.has(urlKey(l)) || urlKey(l) === homeKey) continue;
      taken.add(urlKey(l));
      out.push(l);
    }
    return out;
  };
  const taken = new Set();
  // listingUrls: explicit paths, for a site whose home page does not link its listings.
  const listing = rules.listingUrls ? rules.listingUrls.map((p) => new URL(p, h.finalUrl).href) : pick(siteLinks(h, host), rules.listing, 2, taken);
  for (const l of listing) taken.add(urlKey(l));
  const pool = rules.poolFrom === 'listing' ? [] : [...siteLinks(h, host)];
  const listingPages = [];
  for (const l of listing) { const p = await page(l, h.finalUrl); listingPages.push(p); console.log('listing', describe(p)); if (p.scan) pool.push(...siteLinks(p, host)); }
  let pages = [];
  if (rules.story && rules.chapter) {
    // Sites with a story index page and separate chapter pages: some stories, then chapters of each.
    const stories = pick(pool, rules.story, rules.stories ?? 4, taken);
    pages.push(...stories);
    const per = Math.ceil((20 - stories.length) / stories.length);
    for (const s of stories) {
      const p = await page(s, h.finalUrl);
      console.log('story', describe(p));
      if (p.scan) pages.push(...pick(siteLinks(p, host), rules.chapter, Math.min(per, 20 - pages.length), taken));
    }
    if (pages.length < 20) pages.push(...pick(pool, rules.chapter, 20 - pages.length, taken));
  } else pages = pick(pool, rules.page, 20, taken);
  const sample = { site, home: h.finalUrl, listing, pages: pages.slice(0, 20) };
  fs.writeFileSync(samplePath, JSON.stringify(sample, null, 2));
  console.log(`sample for ${site}: home + ${listing.length} listing + ${sample.pages.length} pages; requests so far ${fetcher.requests}`);
}

if (stage === 'fetch') {
  const sample = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  const pages = [sample.home, ...sample.listing, ...sample.pages];
  const queue = [];
  const seen = new Set();
  const stats = { pages: 0, pageFail: 0, assets: 0, assetFail: 0, robotsBlocked: 0 };
  const log = [];
  const addAssets = (scan, from, depth) => {
    for (const u of scan.urls) {
      if (u.kind !== 'req' || seen.has(urlKey(u.abs))) continue;
      seen.add(urlKey(u.abs));
      queue.push({ url: u.abs, from, depth });
    }
  };
  for (const url of pages) {
    seen.add(urlKey(url));
    const p = await page(url, sample.home);
    log.push({ url, role: 'page', result: describe(p) });
    if (p.scan) { stats.pages++; addAssets(p.scan, p.finalUrl, 1); } else stats.pageFail++;
    if (fetcher.stopped) break;
  }
  console.log(`pages done: ${stats.pages} ok, ${stats.pageFail} failed; ${queue.length} assets queued`);
  while (queue.length && !fetcher.stopped) {
    const item = queue.shift();
    const r = await fetcher.get(item.url, { referer: item.from, tag: 'asset' });
    log.push({ url: item.url, role: 'asset', from: item.from, result: describe(r) });
    if (r.robotsBlocked) { stats.robotsBlocked++; continue; }
    if (!r.rec || r.rec.status !== 200) { stats.assetFail++; continue; }
    stats.assets++;
    if (isCssType(r.rec.headers['content-type']) && item.depth < 4) addAssets(scanCss(fetcher.body(r.rec.url), r.finalUrl), r.finalUrl, item.depth + 1);
  }
  fs.writeFileSync(path.join(OUT, 'spike', site, 'fetch-log.json'), JSON.stringify(log, null, 1));
  console.log(`site ${site} fetch done:`, stats, `new requests ${fetcher.requests}`, `back-offs ${fetcher.backoffs.length}`, fetcher.stopped ? `STOPPED: ${fetcher.stopped}` : '');
}

if (stage === 'cond') {
  const sample = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  const log = JSON.parse(fs.readFileSync(path.join(OUT, 'spike', site, 'fetch-log.json'), 'utf8'));
  const targets = [sample.home, ...sample.pages.slice(0, 4), ...log.filter((l) => l.role === 'asset' && /^200 /.test(l.result)).slice(0, 4).map((l) => l.url)];
  const out = [];
  for (const url of targets) {
    let rec = fetcher.cached(url);
    for (let i = 0; i < 5 && rec?.headers?.location && rec.status >= 300 && rec.status < 400; i++) rec = fetcher.cached(new URL(rec.headers.location, rec.url).href);
    if (!rec?.headers || rec.status !== 200) continue;
    const etag = rec.headers.etag, lastModified = rec.headers['last-modified'];
    if (!etag && !lastModified) { out.push({ url: rec.url, validators: 'none' }); continue; }
    const again = await fetcher.one(rec.url, { conditional: { etag, lastModified }, accept: PAGE_ACCEPT });
    out.push({ url: rec.url, validators: [etag && 'etag', lastModified && 'last-modified'].filter(Boolean).join('+'), answer: again.status ?? again.error, etagSame: again.headers?.etag === etag });
  }
  fs.writeFileSync(path.join(OUT, 'spike', site, 'cond.json'), JSON.stringify(out, null, 1));
  console.log(out.map((o) => `${o.validators} -> ${o.answer ?? '-'}`).join('\n'));
}
