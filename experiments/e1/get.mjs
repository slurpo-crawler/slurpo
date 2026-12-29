// Polite single fetch through the spike's fetcher (robots, 1 request/second, cache). Prints a summary.
import { Fetcher, loadSites, loadEnvFile } from './lib.mjs';
const [site, url, n = '1500'] = process.argv.slice(2);
loadEnvFile();
const f = new Fetcher(site, { basicAuthHost: site === 'B' ? new URL(loadSites()[site]).host : null });
const r = await f.get(new URL(url, loadSites()[site]).href, { tag: 'probe' });
if (r.robotsBlocked) console.log('robots-blocked by', r.robotsBlocked);
else { console.log(r.rec.status, r.rec.headers?.['content-type'], r.rec.bytes, 'bytes', r.rec.totalMs, 'ms', 'final', r.finalUrl); if (r.rec.status === 200) console.log(f.body(r.rec.url).subarray(0, Number(n)).toString('utf8')); }
