import fs from 'node:fs'; import path from 'node:path';
import { planHtml, splice, verify, fakeResolve } from './proto.mjs';
const root = '../e1/out/spike';
const tot = { files: 0, runs: 0, sites: 0, edits: 0, bad: 0, dup: 0, noLoc: 0, overlap: 0, verifyFail: 0, ms: 0, bytes: 0 };
const fails = [];
for (const site of fs.readdirSync(root)) {
  const st = path.join(root, site, '.state'); if (!fs.existsSync(st)) continue;
  for (const f of fs.readdirSync(st)) {
    if (!f.endsWith('.json')) continue;
    const rec = JSON.parse(fs.readFileSync(path.join(st, f), 'utf8'));
    if (rec.status !== 200 || !(rec.headers?.['content-type'] || '').toLowerCase().startsWith('text/html')) continue;
    const buf = fs.readFileSync(path.join(st, f.replace(/\.json$/, '.body')));
    tot.files++; tot.bytes += buf.length;
    const t0 = performance.now();
    for (const salt of ['a', 'b']) {
      const plan = planHtml(buf, rec.url, 'utf-8', fakeResolve(salt), 'example.com/some/dir/page.html');
      const out = splice(buf, plan.edits);
      tot.runs++; for (const k of ['sites', 'edits', 'bad', 'dup', 'noLoc']) tot[k] += plan.stats[k];
      if (!out) { tot.overlap++; continue; }
      const v = verify(plan, out);
      if (v) { tot.verifyFail++; if (fails.length < 8) fails.push(site + ' ' + f.slice(0, 8) + ' ' + v); }
    }
    tot.ms += performance.now() - t0;
  }
}
tot.ms = Math.round(tot.ms);
console.log(tot); console.log(fails.join('\n'));
