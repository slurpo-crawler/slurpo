// Experiment E1 spike (docs/plan.md section 7). Throwaway code: never imported by src/.
// Shared pieces: site list, polite fetcher with an on-disk cache, robots.txt, file naming.
import { fetch as undiciFetch } from 'undici';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const OUT = path.join(ROOT, 'out');
export const UA = 'slurpo-e1-spike/0.1 (experimental website mirroring tool; one request per second)';
// One request per second unless SLURPO_E1_DELAY_MS asks for a slower pace. A 429 or 503 with Retry-After
// makes the fetcher wait as long as the server asked and doubles the delay for the rest of the run.
const BASE_DELAY_MS = Math.max(1000, Number(process.env.SLURPO_E1_DELAY_MS || 1000));
const MAX_BYTES = 20 * 1024 * 1024;

export function loadSites() {
  const text = fs.readFileSync(path.join(ROOT, '..', 'sites.local.yaml'), 'utf8');
  const sites = {};
  for (const m of text.matchAll(/^\s+([A-Z]):\s+(\S+)/gm)) sites[m[1]] = m[2];
  return sites;
}

// Loads KEY=VALUE lines into process.env. Values are never printed.
export function loadEnvFile(file = path.join(OUT, 'site-b.env')) {
  if (!fs.existsSync(file)) return false;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    process.env[m[1]] = v;
  }
  return true;
}

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Identity of a URL: http and https share one entry, fragments are dropped.
export function urlKey(u) {
  const x = new URL(u);
  return `//${x.host}${x.pathname}${x.search}`;
}

// ---------- robots.txt (wildcards * and $, longest match wins, allow wins ties) ----------
export function parseRobots(text) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  const sitemaps = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [], crawlDelay: null }; groups.push(cur); }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (field === 'sitemap') { sitemaps.push(value); continue; }
    if (!cur) continue;
    if (field === 'allow' || field === 'disallow') { if (value) cur.rules.push({ allow: field === 'allow', pattern: value }); }
    else if (field === 'crawl-delay') cur.crawlDelay = Number(value);
  }
  const named = groups.filter((g) => g.agents.some((a) => a.startsWith('slurpo')));
  const star = groups.filter((g) => g.agents.includes('*'));
  const use = named.length ? named : star;
  const toRe = (pattern) => {
    const anchored = pattern.endsWith('$');
    const p = anchored ? pattern.slice(0, -1) : pattern;
    return new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  };
  const rules = use.flatMap((g) => g.rules).map((r) => ({ ...r, re: toRe(r.pattern) }));
  const crawlDelay = use.map((g) => g.crawlDelay).find((d) => d != null) ?? null;
  return {
    sitemaps, crawlDelay, ruleCount: rules.length,
    allowed(pathAndQuery) {
      let best = null;
      for (const r of rules) {
        if (!r.re.test(pathAndQuery)) continue;
        if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
      }
      return best ? { ok: best.allow, rule: best.pattern } : { ok: true, rule: null };
    },
  };
}

// ---------- fetcher: one request per second for the whole site crawl, everything cached on disk ----------
export class Fetcher {
  constructor(site, { basicAuthHost = null } = {}) {
    this.site = site;
    this.dir = path.join(OUT, 'spike', site, '.state');
    fs.mkdirSync(this.dir, { recursive: true });
    this.last = 0;
    this.delay = BASE_DELAY_MS;
    this.backoffs = [];
    this.robots = new Map();
    this.basicAuthHost = basicAuthHost;
    this.consecutiveBlocks = 0;
    this.stopped = null;
    this.requests = 0;
  }
  metaPath(url) { return path.join(this.dir, sha1(url) + '.json'); }
  bodyPath(url) { return path.join(this.dir, sha1(url) + '.body'); }
  cached(url) { const p = this.metaPath(url); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; }

  // One HTTP request, no redirect following. Returns the stored record.
  async one(url, opts = {}) {
    let rec = await this.attempt(url, opts);
    // Rate limited: wait as long as the server asked (at most two minutes), slow down, try once more.
    if ((rec.status === 429 || rec.status === 503) && !rec.challenge && !this.stopped && !opts.conditional) {
      const ra = Number(rec.headers?.['retry-after']);
      const waitMs = Math.min(120, Number.isFinite(ra) && ra > 0 ? ra + 5 : 30) * 1000;
      this.delay = Math.min(this.delay * 2, 16000);
      this.backoffs.push({ at: rec.fetchedAt, status: rec.status, retryAfter: rec.headers?.['retry-after'] ?? null, waitedMs: waitMs, newDelayMs: this.delay });
      fs.writeFileSync(path.join(this.dir, '..', 'backoff-log.json'), JSON.stringify(this.backoffs, null, 1));
      await sleep(waitMs);
      rec = await this.attempt(url, opts);
    }
    return rec;
  }

  async attempt(url, { referer, accept = '*/*', conditional = null, tag = null } = {}) {
    if (!conditional) { const c = this.cached(url); if (c && c.status !== 429) return c; }
    if (this.stopped) return { url, error: 'site-stopped: ' + this.stopped };
    const wait = this.last + this.delay - Date.now();
    if (wait > 0) await sleep(wait);
    this.last = Date.now();
    this.requests++;
    const headers = { 'user-agent': UA, accept, 'accept-language': 'vi,en;q=0.8' };
    if (referer) headers.referer = referer;
    const host = new URL(url).host;
    if (this.basicAuthHost === host && process.env.SLURPO_SITE_B_USER) {
      headers.authorization = 'Basic ' + Buffer.from(`${process.env.SLURPO_SITE_B_USER}:${process.env.SLURPO_SITE_B_PASSWORD}`).toString('base64');
    }
    if (conditional?.etag) headers['if-none-match'] = conditional.etag;
    if (conditional?.lastModified) headers['if-modified-since'] = conditional.lastModified;
    const rec = { url, tag, fetchedAt: new Date().toISOString() };
    const t0 = performance.now();
    try {
      const res = await undiciFetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(60000) });
      rec.status = res.status;
      rec.headers = Object.fromEntries(res.headers);
      rec.ttfbMs = Math.round(performance.now() - t0);
      const len = Number(res.headers.get('content-length') || 0);
      if (len > MAX_BYTES) { rec.error = 'too-large'; await res.body?.cancel(); }
      else {
        const buf = Buffer.from(await res.arrayBuffer());
        rec.bytes = buf.length;
        rec.totalMs = Math.round(performance.now() - t0);
        const head = buf.subarray(0, 4000).toString('latin1');
        rec.challenge = Boolean(res.headers.get('cf-mitigated')) ||
          ((res.status === 403 || res.status === 503) && /challenge-platform|Just a moment|cf-chl/i.test(head));
        if (!conditional) fs.writeFileSync(this.bodyPath(url), buf);
      }
    } catch (e) {
      rec.error = String(e?.cause?.code || e?.name || e).slice(0, 200);
      rec.totalMs = Math.round(performance.now() - t0);
    }
    if (rec.challenge || rec.status === 429) {
      this.consecutiveBlocks++;
      if (this.consecutiveBlocks >= 3) this.stopped = `three blocked answers in a row (last: ${rec.status} ${url.slice(0, 60)})`;
    } else if (rec.status) this.consecutiveBlocks = 0;
    if (conditional) return rec;
    fs.writeFileSync(this.metaPath(url), JSON.stringify(rec));
    return rec;
  }

  async robotsFor(url) {
    const u = new URL(url);
    if (this.robots.has(u.host)) return this.robots.get(u.host);
    const rec = await this.one(`${u.protocol}//${u.host}/robots.txt`, { tag: 'robots' });
    let parsed;
    if (rec.status === 200 && fs.existsSync(this.bodyPath(rec.url)) && !/text\/html/.test(rec.headers?.['content-type'] || '')) {
      parsed = parseRobots(fs.readFileSync(this.bodyPath(rec.url), 'utf8'));
    } else parsed = { sitemaps: [], crawlDelay: null, ruleCount: 0, allowed: () => ({ ok: true, rule: null }) };
    parsed.status = rec.status ?? rec.error;
    this.robots.set(u.host, parsed);
    return parsed;
  }

  // Fetch with robots check and manual redirects. Result: { url, finalUrl, rec, chain, robotsBlocked }
  async get(url, opts = {}) {
    const chain = [];
    let cur = url;
    for (let hop = 0; hop < 10; hop++) {
      const robots = await this.robotsFor(cur);
      const u = new URL(cur);
      const verdict = robots.allowed(u.pathname + u.search);
      if (!verdict.ok) return { url, finalUrl: cur, chain, robotsBlocked: verdict.rule };
      const rec = await this.one(cur, opts);
      chain.push(rec);
      const loc = rec.headers?.location;
      if (rec.status >= 300 && rec.status < 400 && loc) { cur = new URL(loc, cur).href; continue; }
      return { url, finalUrl: cur, rec, chain };
    }
    return { url, finalUrl: cur, chain, error: 'too-many-redirects' };
  }
  body(url) { return fs.readFileSync(this.bodyPath(url)); }
}

// ---------- file naming (a simplified form of plan section 3) ----------
const EXT_BY_TYPE = {
  'text/html': '.html', 'application/xhtml+xml': '.html', 'text/css': '.css',
  'application/javascript': '.js', 'text/javascript': '.js', 'application/x-javascript': '.js',
  'application/json': '.json', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif',
  'image/webp': '.webp', 'image/avif': '.avif', 'image/svg+xml': '.svg', 'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico', 'font/woff2': '.woff2', 'font/woff': '.woff', 'font/ttf': '.ttf',
  'application/font-woff2': '.woff2', 'application/font-woff': '.woff', 'application/xml': '.xml', 'text/xml': '.xml',
  'application/manifest+json': '.json', 'text/plain': '.txt',
};
const SAME = [['.jpg', '.jpeg', '.jpe'], ['.html', '.htm'], ['.js', '.mjs'], ['.json', '.webmanifest', '.map']];
const sanitize = (s) => s.replace(/[<>:"\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_');
const decodeSeg = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export class Namer {
  constructor() { this.byKey = new Map(); this.used = new Map(); this.dirs = new Set(); this.collisions = 0; }
  assign(key, contentType) {
    if (this.byKey.has(key)) return this.byKey.get(key);
    const u = new URL('http:' + key);
    const type = (contentType || '').split(';')[0].trim().toLowerCase();
    const isHtml = type === 'text/html' || type === 'application/xhtml+xml';
    const segs = u.pathname.split('/').slice(1).map(decodeSeg).map((s) => sanitize(s.replace(/\//g, '_')));
    let name = segs.pop();
    const dirs = [sanitize(u.host.replace(':', '_')), ...segs.map((s) => s || '_')];
    const typeExt = EXT_BY_TYPE[type];
    if (name === '') name = 'index' + (typeExt || '.html');
    else {
      const ext = path.posix.extname(name).toLowerCase();
      const same = (a, b) => a === b || SAME.some((g) => g.includes(a) && g.includes(b));
      if (isHtml) { if (!same(ext, '.html')) name += '.html'; }
      else if (typeExt && !same(ext, typeExt)) name += typeExt;
    }
    if (u.search.length > 1) {
      const ext = path.posix.extname(name);
      let q = sanitize(decodeSeg(u.search.slice(1)).replace(/\//g, '_'));
      if (q.length > 80) q = sha1(u.search).slice(0, 10);
      name = name.slice(0, name.length - ext.length) + '~' + q + ext;
    }
    if (Buffer.byteLength(name) > 200) {
      const ext = path.posix.extname(name).slice(0, 12);
      name = Buffer.from(name).subarray(0, 150).toString('utf8').replace(/\uFFFD+$/, '') + '~' + sha1(key).slice(0, 10) + ext;
    }
    let rel = [...dirs, name].join('/');
    const clash = () => (this.used.has(rel.toLowerCase()) && this.used.get(rel.toLowerCase()) !== key) || this.dirs.has(rel.toLowerCase());
    if (clash()) {
      this.collisions++;
      const ext = path.posix.extname(rel);
      rel = rel.slice(0, rel.length - ext.length) + '~' + sha1(key).slice(0, 6) + ext;
    }
    this.used.set(rel.toLowerCase(), key);
    for (let i = 1; i <= dirs.length; i++) this.dirs.add(dirs.slice(0, i).join('/').toLowerCase());
    this.byKey.set(key, rel);
    return rel;
  }
}

export function relativeLink(fromFile, toFile) {
  const rel = path.posix.relative(path.posix.dirname(fromFile), toFile);
  return rel.split('/').map((s) => (s === '..' ? s : encodeURIComponent(s))).join('/');
}

export const isHtmlType = (ct) => /^(text\/html|application\/xhtml\+xml)/i.test(ct || '');
export const isCssType = (ct) => /^text\/css/i.test(ct || '');
