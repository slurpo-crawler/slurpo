// Collects the E1 numbers from out/ into one JSON summary on standard output. No site addresses.
import fs from 'node:fs';
import path from 'node:path';
import { OUT, isHtmlType } from './lib.mjs';
const read = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
const pct = (list, p) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const out = {};
for (const site of ['A', 'B', 'C', 'D', 'E']) {
  const dir = path.join(OUT, 'spike', site);
  const recs = fs.readdirSync(path.join(dir, '.state')).filter((f) => f.endsWith('.json')).map((f) => read(path.join(dir, '.state', f)));
  const log = read(path.join(dir, 'fetch-log.json'));
  const inLog = new Set(log.map((l) => l.url));
  const used = recs.filter((r) => inLog.has(r.url) || r.tag === 'page' || r.tag === 'asset');
  const pages = used.filter((r) => r.status === 200 && isHtmlType(r.headers?.['content-type']) && r.tag === 'page');
  const assets = used.filter((r) => r.status === 200 && r.tag === 'asset');
  const has = (list, h) => list.filter((r) => r.headers?.[h]).length;
  const status = {};
  for (const r of recs) status[r.status ?? r.error] = (status[r.status ?? r.error] || 0) + 1;
  const cc = {};
  for (const r of pages) { const k = r.headers['cache-control'] || '(none)'; cc[k] = (cc[k] || 0) + 1; }
  const robots = log.filter((l) => /^robots-blocked/.test(l.result));
  const robotsRules = {};
  for (const l of robots) { const k = l.result; robotsRules[k] = (robotsRules[k] || 0) + 1; }
  const s = {
    sample: (() => { const x = read(path.join(OUT, `sample-${site}.json`)); return { listing: x.listing.length, pages: x.pages.length }; })(),
    requestsCached: recs.length, statusAll: status,
    pages: { ok: pages.length, etag: has(pages, 'etag'), lastModified: has(pages, 'last-modified'), cacheControl: cc, server: [...new Set(pages.map((r) => r.headers.server))], cfCacheStatus: [...new Set(pages.map((r) => r.headers['cf-cache-status'] || '-'))], medianMs: pct(pages.map((r) => r.totalMs), 0.5), p90Ms: pct(pages.map((r) => r.totalMs), 0.9), maxMs: pct(pages.map((r) => r.totalMs), 1), medianBytes: pct(pages.map((r) => r.bytes), 0.5) },
    assets: { ok: assets.length, etag: has(assets, 'etag'), lastModified: has(assets, 'last-modified'), medianMs: pct(assets.map((r) => r.totalMs), 0.5), hosts: new Set(assets.map((r) => new URL(r.url).host)).size, bytes: assets.reduce((a, r) => a + (r.bytes || 0), 0) },
    assetStatus: (() => { const c = {}; for (const l of log.filter((l) => l.role === 'asset')) { const k = l.result.split(' ')[0]; c[k] = (c[k] || 0) + 1; } return c; })(),
    robotsBlocked: robotsRules,
    challenges: recs.filter((r) => r.challenge).length,
    backoffs: read(path.join(dir, 'backoff-log.json')),
    conditional: (read(path.join(dir, 'cond.json')) || []).map((c) => `${c.validators}${c.answer ? '->' + c.answer : ''}`),
    localize: (() => { const { perPage, ...rest } = read(path.join(dir, 'localize-stats.json')); return rest; })(),
    verifySpike: read(path.join(OUT, `verify-${site}-spike.json`))?.totals,
    verifyWget: read(path.join(OUT, `verify-${site}-wget.json`))?.totals,
    wget: (() => { const m = read(path.join(OUT, 'wget', site, 'manifest.json')); const e = read(path.join(OUT, 'wget', site, 'errors.json')); if (!m) return null; const c = {}; for (const x of e) c[x.status] = (c[x.status] || 0) + 1; return { files: Object.keys(m).length, errors: c }; })(),
  };
  out[site] = s;
}
const first = read(path.join(OUT, 'spike', 'A', 'fetch-log-first-run.json'));
out.A.firstRunAtOnePerSecond = { pagesOk: first.filter((l) => /^200/.test(l.result)).length, pages429: first.filter((l) => /^429/.test(l.result)).length };
console.log(JSON.stringify(out, null, 1));
