// Experiment E1 spike localizer. Usage: node localize.mjs <site letter>
// Reads the cached answers of the fetch stage and writes a browsable copy to out/spike/<site>/mirror.
// HTML and CSS are rewritten by splicing new link values into the original bytes; everything else is
// copied. Repeatable: it only reads the cache. Also measures how safe the splicing was.
import fs from 'node:fs';
import path from 'node:path';
import { Fetcher, Namer, urlKey, relativeLink, OUT, isHtmlType, isCssType } from './lib.mjs';
import { scanHtml, scanCss, splice, detectCharset } from './extract.mjs';

const site = process.argv[2];
const dir = path.join(OUT, 'spike', site);
const fetcher = new Fetcher(site);
const log = JSON.parse(fs.readFileSync(path.join(dir, 'fetch-log.json'), 'utf8'));
const mirror = path.join(dir, 'mirror');
fs.rmSync(mirror, { recursive: true, force: true });

// Follow cached redirects from a requested URL to the record that holds the body.
function finalRecord(url) {
  let rec = fetcher.cached(url);
  for (let i = 0; i < 10 && rec?.headers?.location && rec.status >= 300 && rec.status < 400; i++) rec = fetcher.cached(new URL(rec.headers.location, rec.url).href);
  return rec?.status === 200 && fs.existsSync(fetcher.bodyPath(rec.url)) ? rec : null;
}

const namer = new Namer();
const fileOf = new Map(); // urlKey of a requested or final URL -> local path
const saved = new Map(); // local path -> record
for (const entry of log) {
  const rec = finalRecord(entry.url);
  if (!rec) continue;
  const file = namer.assign(urlKey(rec.url), rec.headers['content-type']);
  fileOf.set(urlKey(entry.url), file);
  fileOf.set(urlKey(rec.url), file);
  saved.set(file, { rec, role: entry.role });
}

const stats = {
  site, files: saved.size, htmlPages: 0, cssFiles: 0, nameCollisions: namer.collisions,
  edits: 0, editsChanged: 0, editsDropped: 0, oddAttributeSpans: 0, pagesWithOddSpans: 0,
  pagesStructureChanged: 0, pagesWithBase: 0, pagesNotUtf8: 0, cssParseErrors: 0, parseErrors: {}, perPage: [],
};
for (const [file, { rec, role }] of saved) {
  const type = rec.headers['content-type'];
  const src = fetcher.body(rec.url);
  const resolve = (abs) => (fileOf.has(urlKey(abs)) ? relativeLink(file, fileOf.get(urlKey(abs))) : null);
  let out = src;
  if (isHtmlType(type)) {
    const charset = detectCharset(src, type);
    const scan = scanHtml(src, rec.url, charset);
    const r = splice(src, scan.edits, resolve);
    out = r.out;
    const after = scanHtml(out, rec.url, charset);
    const structureSame = after.signature === scan.signature;
    stats.htmlPages++;
    stats.edits += r.total; stats.editsChanged += r.changed; stats.editsDropped += r.dropped;
    stats.oddAttributeSpans += scan.oddSpans; if (scan.oddSpans) stats.pagesWithOddSpans++;
    if (!structureSame) stats.pagesStructureChanged++;
    if (scan.base) stats.pagesWithBase++;
    if (!/^utf-?8$/i.test(charset)) stats.pagesNotUtf8++;
    stats.cssParseErrors += scan.cssErrors;
    for (const [code, n] of Object.entries(scan.parseErrors)) if (code !== 'control-character-in-input-stream') stats.parseErrors[code] = (stats.parseErrors[code] || 0) + n;
    stats.perPage.push({ file, role, bytes: src.length, edits: r.total, dropped: r.dropped, odd: scan.oddSpans, structureSame });
  } else if (isCssType(type)) {
    const scan = scanCss(src, rec.url);
    const r = splice(src, scan.edits, resolve);
    out = r.out;
    stats.cssFiles++;
    stats.cssParseErrors += scan.errors;
    stats.edits += r.total; stats.editsChanged += r.changed; stats.editsDropped += r.dropped;
  }
  const target = path.join(mirror, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out);
}
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(Object.fromEntries(fileOf), null, 1));
fs.writeFileSync(path.join(dir, 'localize-stats.json'), JSON.stringify(stats, null, 1));
const { perPage, ...summary } = stats;
console.log(summary);
