// Prints the same-site link paths of a cached page, to help write sample rules. No network.
import { Fetcher, loadSites } from './lib.mjs';
import { scanHtml } from './extract.mjs';
const [site, url] = process.argv.slice(2);
const f = new Fetcher(site);
const u = url || loadSites()[site];
const s = scanHtml(f.body(u), u);
const host = new URL(u).host;
const seen = new Set();
for (const x of s.urls) { const y = new URL(x.abs); if (x.kind !== 'link' || y.host !== host) continue; const p = y.pathname + y.search; if (!seen.has(p)) { seen.add(p); } }
console.log([...seen].join('  '));
console.log('\nREQ:', [...new Set(s.urls.filter((x) => x.kind !== 'link').map((x) => x.kind + ' ' + new URL(x.abs).host + new URL(x.abs).pathname.slice(0, 60)))].join('\n'));
