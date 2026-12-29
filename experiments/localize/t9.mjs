import fs from 'node:fs'; import path from 'node:path';
import { parse } from '../e1/node_modules/parse5/dist/index.js';
const root = '../e1/out/spike';
const NEED = new Set(['stylesheet', 'icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon', 'manifest', 'preload', 'modulepreload']);
for (const site of fs.readdirSync(root)) {
  const st = path.join(root, site, '.state'); if (!fs.existsSync(st)) continue;
  let pages = 0, refs = 0, hints = 0, needed = 0, pg = 0, nos = 0, frames = 0, forms = 0, post = 0; const rels = {};
  for (const f of fs.readdirSync(st)) {
    if (!f.endsWith('.json')) continue;
    const rec = JSON.parse(fs.readFileSync(path.join(st, f), 'utf8'));
    if (rec.status !== 200 || !(rec.headers?.['content-type'] || '').toLowerCase().startsWith('text/html')) continue;
    pages++;
    const doc = parse(fs.readFileSync(path.join(st, f.replace(/\.json$/, '.body'))).toString('latin1'));
    const w = (n) => {
      if (n.tagName === 'noscript') nos++;
      if (n.tagName === 'iframe') frames++;
      if (n.tagName === 'form') { forms++; if ((n.attrs.find((a) => a.name === 'method')?.value || '').toLowerCase() === 'post') post++; }
      if (n.tagName === 'link' && n.attrs.some((a) => a.name === 'href')) {
        const rel = (n.attrs.find((a) => a.name === 'rel')?.value || '').toLowerCase().split(/\s+/).filter(Boolean);
        if (rel.some((t) => NEED.has(t))) needed++;
        else if (rel.some((t) => ['next', 'prev', 'previous'].includes(t))) pg++;
        else if (rel.length && rel.every((t) => t === 'dns-prefetch' || t === 'preconnect')) hints++;
        else { refs++; rels[rel.join(' ')] = (rels[rel.join(' ')] || 0) + 1; }
      }
      for (const c of n.childNodes || []) w(c); if (n.content) w(n.content);
    };
    w(doc);
  }
  console.log(site, { pages, referencesPerPage: (refs / pages).toFixed(1), neededPerPage: (needed / pages).toFixed(1), relPage: pg, hints, noscript: nos, iframes: frames, forms, post }, JSON.stringify(rels));
}
