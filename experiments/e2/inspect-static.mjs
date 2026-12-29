// Experiment E2: static look at a cached site A page. Prints structure, not story text.
// Usage: node inspect-static.mjs <site> <index into sample pages>
import fs from 'node:fs';
import path from 'node:path';
import { Fetcher, OUT } from '../e1/lib.mjs';
const [site, idx = '0'] = process.argv.slice(2);
const sample = JSON.parse(fs.readFileSync(path.join(OUT, `sample-${site}.json`), 'utf8'));
const url = sample.pages[Number(idx)];
const f = new Fetcher(site);
const html = f.body(url).toString('utf8');
const count = (re) => (html.match(re) || []).length;
console.log({ bytes: html.length, img: count(/<img\b/g), canvas: count(/<canvas\b/g), svg: count(/<svg\b/g), scriptsInline: count(/<script(?![^>]*\bsrc=)/g), scriptsSrc: count(/<script[^>]*\bsrc=/g), fontFace: count(/@font-face/g), dataUrls: count(/data:image/g), blob: count(/blob:/g), noscript: count(/<noscript/g) });
console.log('script srcs:', [...html.matchAll(/<script[^>]*\bsrc=["']?([^"' >]+)/g)].map((m) => m[1]));
for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) console.log('inline script', m[1].length, 'chars:', m[1].slice(0, 160).replace(/\s+/g, ' '));
// class names of blocks that hold the article
const classes = {};
for (const m of html.matchAll(/class=["']([^"']+)["']/g)) for (const c of m[1].split(/\s+/)) classes[c] = (classes[c] || 0) + 1;
console.log('classes:', Object.entries(classes).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([c, n]) => `${c}:${n}`).join(' '));
