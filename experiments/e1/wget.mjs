// Experiment E1 baseline. Usage: node wget.mjs <site letter>
// Gives Wget the same page URLs as the spike's sample (no recursion, as agreed with the owner, so it
// stays inside the fixed sample) and lets it fetch what those pages need, one request per second.
// Differences from the plan's command: --input-file replaces --mirror --level=2, and --span-hosts is
// added so page requisites on other hosts are fetched, as the spike does.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { OUT, loadSites, loadEnvFile } from './lib.mjs';

const site = process.argv[2];
const wait = process.argv[3] || '1'; // seconds between requests; site A needs 3 (it rate-limits at 1)
const sample = JSON.parse(fs.readFileSync(path.join(OUT, `sample-${site}.json`), 'utf8'));
const dir = path.join(OUT, 'wget', site);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'mirror'), { recursive: true });
fs.mkdirSync(path.join(dir, 'home'), { recursive: true });
fs.writeFileSync(path.join(dir, 'urls.txt'), [sample.home, ...sample.listing, ...sample.pages].join('\n') + '\n');

// Site B's password goes into a private .netrc in a throwaway HOME, so it is tied to that one host
// and never appears on a command line. The file is deleted when Wget ends.
const netrc = path.join(dir, 'home', '.netrc');
if (site === 'B') {
  loadEnvFile();
  const host = new URL(loadSites().B).host;
  fs.writeFileSync(netrc, `machine ${host} login ${process.env.SLURPO_SITE_B_USER} password ${process.env.SLURPO_SITE_B_PASSWORD}\n`, { mode: 0o600 });
}
const t0 = Date.now();
const r = spawnSync('wget', [
  '--input-file=../urls.txt', '--page-requisites', '--convert-links', '--adjust-extension', '--span-hosts',
  `--wait=${wait}`, '--force-directories', '--no-verbose', '--output-file=../wget.log', '--timeout=60', '--tries=2',
], { cwd: path.join(dir, 'mirror'), env: { PATH: process.env.PATH, HOME: path.join(dir, 'home'), LANG: 'en_US.UTF-8' }, stdio: 'inherit' });
fs.rmSync(netrc, { force: true });

const logText = fs.readFileSync(path.join(dir, 'wget.log'), 'utf8');
const manifest = {};
for (const m of logText.matchAll(/URL:(\S+) \[[^\]]*\] -> "([^"]+)" \[\d+\]/g)) manifest[m[1]] = m[2];
const errors = [...logText.matchAll(/^(https?:\S+):\n.*ERROR (\d+)/gm)].map((m) => ({ url: m[1], status: Number(m[2]) }));
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
fs.writeFileSync(path.join(dir, 'errors.json'), JSON.stringify(errors, null, 1));
const byStatus = {};
for (const e of errors) byStatus[e.status] = (byStatus[e.status] || 0) + 1;
console.log(`site ${site} wget: exit ${r.status}, ${Object.keys(manifest).length} files saved, errors`, byStatus, `, ${Math.round((Date.now() - t0) / 1000)}s`);
