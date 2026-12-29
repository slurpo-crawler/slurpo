// Experiment E2 helpers: article text from saved HTML, text normalising, edit distance.
import { parse } from '../e1/node_modules/parse5/dist/index.js';

// Text of the first element with the given class, block elements separated by newlines.
export function articleText(html, cls = 'entry-content') {
  const doc = parse(html);
  let root = null;
  const find = (n) => { if (root) return; if (n.attrs?.some((a) => a.name === 'class' && a.value.split(/\s+/).includes(cls))) { root = n; return; } for (const c of n.childNodes || []) find(c); };
  find(doc);
  if (!root) return null;
  const BLOCK = new Set(['p', 'div', 'br', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'tr']);
  const SKIP = new Set(['script', 'style', 'form', 'input', 'select', 'textarea', 'nav', 'noscript']);
  let out = '';
  const walk = (n) => {
    if (n.nodeName === '#text') { out += n.value; return; }
    if (SKIP.has(n.tagName)) return;
    if (BLOCK.has(n.tagName)) out += '\n';
    for (const c of n.childNodes || []) walk(c);
    if (BLOCK.has(n.tagName)) out += '\n';
  };
  walk(root);
  return out;
}

// Comparison form: Unicode NFC, straight quotes, one space between words, no line structure.
export function normalize(s) {
  return s.normalize('NFC').replace(/[\u2018\u2019\u201A\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"').replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2026/g, '...').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

// Levenshtein distance over Unicode code points.
export function editDistance(a, b) {
  const s = [...a], t = [...b];
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = new Uint32Array(t.length + 1), cur = new Uint32Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;
  for (let i = 1; i <= s.length; i++) {
    cur[0] = i;
    const si = s[i - 1];
    for (let j = 1; j <= t.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (si === t[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[t.length];
}
export const cer = (reference, hypothesis) => { const r = normalize(reference), h = normalize(hypothesis); return { distance: editDistance(r, h), length: [...r].length }; };
// Strip Vietnamese tone and vowel marks, to see how many of the errors are only wrong marks.
export const stripMarks = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

// Count of each element name inside the first element with the given class, plus the img elements' attributes.
export function articleTags(html, cls = 'entry-content') {
  const doc = parse(html);
  let root = null;
  const find = (n) => { if (root) return; if (n.attrs?.some((a) => a.name === 'class' && a.value.split(/\s+/).includes(cls))) { root = n; return; } for (const c of n.childNodes || []) find(c); };
  find(doc);
  if (!root) return null;
  const tags = {};
  const imgs = [];
  const walk = (n) => { for (const c of n.childNodes || []) { if (c.tagName) { tags[c.tagName] = (tags[c.tagName] || 0) + 1; if (c.tagName === 'img') imgs.push(Object.fromEntries(c.attrs.map((a) => [a.name, a.value]))); walk(c); } } };
  walk(root);
  return { tags, imgs };
}
