// Prints grouped detail from a verify result. Usage: node summarize.mjs <site> <tool>
import fs from 'node:fs';
const [site, tool] = process.argv.slice(2);
const { results } = JSON.parse(fs.readFileSync(`out/verify-${site}-${tool}.json`, 'utf8'));
const gen = (u) => u.replace(/\?.*$/, '?…').replace(/[0-9a-f]{16,}/g, 'H').replace(/\d+/g, 'N').slice(0, 120);
const group = (key) => { const c = {}; for (const r of results) for (const u of r[key]) { const k = gen(u); c[k] = (c[k] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1]); };
for (const key of ['sameSiteUrls', 'localFailedUrls', 'liveSavedUrls']) { console.log('==', key); for (const [k, v] of group(key).slice(0, 25)) console.log(String(v).padStart(4), k); }
const third = {}; for (const r of results) for (const u of r.externalUrls) { try { const h = new URL(u.split(' ')[1]).host; third[h] = (third[h] || 0) + 1; } catch {} }
console.log('== external hosts (first 40 per page)', third);
