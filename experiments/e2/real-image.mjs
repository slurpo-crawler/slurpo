// Experiment E2: the one ordinary <img> found inside a site A article. Fetch it through the E1 fetcher
// (slow pace, cache), run both OCR engines and print sizes and how far the two engines agree.
// There is no reference text for it, so this is not an accuracy figure.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Fetcher } from '../e1/lib.mjs';
import { cer, normalize } from './text.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const page = JSON.parse(fs.readFileSync(path.join(HERE, 'out', 'chapters-extra.json'), 'utf8'))[0].url;
const f = new Fetcher('A');
const html = f.body(page).toString('utf8');
const m = /<img[^>]*class="[^"]*wp-image-\d+[^"]*"[^>]*\ssrc="([^"]+)"/.exec(html.slice(html.indexOf('<div class="entry-content">')));
const r = await f.get(m[1], { referer: page, tag: 'e2-probe' });
const file = path.join(HERE, 'out', 'real-image' + path.extname(new URL(m[1]).pathname));
fs.writeFileSync(file, f.body(r.rec.url));
const dims = execFileSync('magick', ['identify', '-format', '%wx%h %m', file], { encoding: 'utf8' });
const t = execFileSync('tesseract', [file, 'stdout', '--tessdata-dir', path.join(HERE, 'out', 'tessdata'), '-l', 'vie', '--psm', '3'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const v = JSON.parse(execFileSync('swift', [path.join(HERE, 'vision-ocr.swift'), 'vi-VT', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[file];
fs.writeFileSync(path.join(HERE, 'out', 'real-image.tesseract.txt'), t);
fs.writeFileSync(path.join(HERE, 'out', 'real-image.vision.txt'), v);
const c = cer(v, t);
console.log({ status: r.rec.status, type: r.rec.headers['content-type'], bytes: r.rec.bytes, dims, tesseractChars: normalize(t).length, visionChars: normalize(v).length, disagreementPercent: +(100 * c.distance / Math.max(1, c.length)).toFixed(1) });
