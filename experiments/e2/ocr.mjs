// Experiment E2: run Tesseract (Vietnamese data) and macOS text recognition over the samples and
// measure the character error rate against the exact reference text. Usage: node ocr.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cer, stripMarks, normalize } from './text.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, 'out', 'samples');
const tessdata = path.join(HERE, 'out', 'tessdata');
const samples = JSON.parse(fs.readFileSync(path.join(dir, 'samples.json'), 'utf8'));
const up = path.join(HERE, 'out', 'upscaled');
fs.mkdirSync(up, { recursive: true });
for (const s of samples) execFileSync('magick', [path.join(dir, `${s.id}.png`), '-filter', 'Lanczos', '-resize', '200%', path.join(up, `${s.id}.png`)]);

// Harder cases, in case real images are smaller or compressed: shrunk to 70% (about 12.6 px text),
// that shrunk image upscaled 2x again, and the original saved as a low-quality JPEG.
const hard = path.join(HERE, 'out', 'harder');
fs.mkdirSync(hard, { recursive: true });
for (const s of samples) {
  execFileSync('magick', [path.join(dir, `${s.id}.png`), '-filter', 'Lanczos', '-resize', '70%', path.join(hard, `${s.id}-small.png`)]);
  execFileSync('magick', [path.join(hard, `${s.id}-small.png`), '-filter', 'Lanczos', '-resize', '200%', path.join(hard, `${s.id}-small-up.png`)]);
  execFileSync('magick', [path.join(dir, `${s.id}.png`), '-quality', '40', path.join(hard, `${s.id}-q40.jpg`)]);
}
const image = { '1x': (id) => path.join(dir, `${id}.png`), '2x-upscaled': (id) => path.join(up, `${id}.png`), '2x-native': (id) => path.join(dir, `${id}@2x.png`), small: (id) => path.join(hard, `${id}-small.png`), 'small-up': (id) => path.join(hard, `${id}-small-up.png`), q40: (id) => path.join(hard, `${id}-q40.jpg`) };
const tess = (lang) => (file) => execFileSync('tesseract', [file, 'stdout', '--tessdata-dir', tessdata, '-l', lang, '--psm', '6'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const variants = [
  { name: 'Tesseract vie, original size', img: '1x', run: tess('vie') },
  { name: 'Tesseract vie, 2x upscaled', img: '2x-upscaled', run: tess('vie') },
  { name: 'Tesseract vie+eng, 2x upscaled', img: '2x-upscaled', run: tess('vie+eng') },
  { name: 'Tesseract vie, drawn at 2x', img: '2x-native', run: tess('vie') },
  { name: 'macOS Vision vi, original size', img: '1x', vision: true },
  { name: 'macOS Vision vi, 2x upscaled', img: '2x-upscaled', vision: true },
  { name: 'macOS Vision vi, drawn at 2x', img: '2x-native', vision: true },
  { name: 'Tesseract vie, shrunk to 70%', img: 'small', run: tess('vie') },
  { name: 'Tesseract vie, shrunk to 70% then 2x upscaled', img: 'small-up', run: tess('vie') },
  { name: 'Tesseract vie, JPEG quality 40', img: 'q40', run: tess('vie') },
  { name: 'macOS Vision vi, shrunk to 70%', img: 'small', vision: true },
  { name: 'macOS Vision vi, shrunk to 70% then 2x upscaled', img: 'small-up', vision: true },
  { name: 'macOS Vision vi, JPEG quality 40', img: 'q40', vision: true },
];
const results = [];
for (const v of variants) {
  const t0 = Date.now();
  let texts;
  if (v.vision) {
    const files = samples.map((s) => image[v.img](s.id));
    const json = JSON.parse(execFileSync('swift', [path.join(HERE, 'vision-ocr.swift'), 'vi-VT', ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }));
    texts = files.map((f) => json[f] ?? '');
  } else texts = samples.map((s) => v.run(image[v.img](s.id)));
  const ms = Date.now() - t0;
  const out = path.join(HERE, 'out', 'ocr', v.name.replace(/[^\w]+/g, '-'));
  fs.mkdirSync(out, { recursive: true });
  let dist = 0, len = 0, distNoMarks = 0;
  const per = [];
  samples.forEach((s, i) => {
    const ref = fs.readFileSync(path.join(dir, `${s.id}.txt`), 'utf8');
    fs.writeFileSync(path.join(out, `${s.id}.txt`), texts[i]);
    const c = cer(ref, texts[i]);
    const c2 = cer(stripMarks(normalize(ref)), stripMarks(normalize(texts[i])));
    dist += c.distance; len += c.length; distNoMarks += c2.distance;
    per.push(+(100 * c.distance / c.length).toFixed(2));
  });
  const sorted = [...per].sort((a, b) => a - b);
  results.push({ variant: v.name, cerPercent: +(100 * dist / len).toFixed(2), cerIgnoringMarksPercent: +(100 * distNoMarks / len).toFixed(2), errors: dist, characters: len, medianSamplePercent: sorted[Math.floor(sorted.length / 2)], worstSamplePercent: sorted.at(-1), samplesOver2Percent: per.filter((p) => p > 2).length, secondsTotal: +(ms / 1000).toFixed(1), perSample: per });
}
fs.writeFileSync(path.join(HERE, 'out', 'ocr-results.json'), JSON.stringify(results, null, 1));
console.table(results.map(({ perSample, ...r }) => r));
