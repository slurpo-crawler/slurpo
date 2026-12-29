import fs from 'node:fs';
import path from 'node:path';
import { findCssUrls } from './cssfind.mjs';
import { cssRefs } from '../e1/extract.mjs';
import { parse } from '../e1/node_modules/parse5/dist/index.js';
const root = '../e1/out/spike';
let files = 0, same = 0, diff = 0, parserUrls = 0, tokUrls = 0, bytes = 0, tTok = 0, tParse = 0, styleBlocks = 0, styleAttrs = 0, htmlBytes = 0, tHtml = 0, pages = 0;
const diffs = [];
function compare(label, css, context) {
  let t0 = performance.now();
  const a = cssRefs(css, context).refs.map((r) => r.value).filter((v) => true);
  tParse += performance.now() - t0; t0 = performance.now();
  const b = findCssUrls(css).map((r) => r.value);
  tTok += performance.now() - t0;
  parserUrls += a.length; tokUrls += b.length;
  const ka = [...a].sort().join('\n'), kb = [...b].sort().join('\n');
  if (ka === kb) same++; else { diff++; const sa = new Set(a), sb = new Set(b); diffs.push({ label, onlyParser: a.filter((x) => !sb.has(x)).slice(0, 5), onlyTok: b.filter((x) => !sa.has(x)).slice(0, 5), na: a.length, nb: b.length }); }
}
for (const site of fs.readdirSync(root)) {
  const st = path.join(root, site, '.state');
  if (!fs.existsSync(st)) continue;
  for (const f of fs.readdirSync(st)) {
    if (!f.endsWith('.json')) continue;
    const rec = JSON.parse(fs.readFileSync(path.join(st, f), 'utf8'));
    const type = (rec.headers?.['content-type'] || '').toLowerCase();
    const bodyFile = path.join(st, f.replace(/\.json$/, '.body'));
    if (!fs.existsSync(bodyFile) || rec.status !== 200) continue;
    const src = fs.readFileSync(bodyFile).toString('latin1');
    if (type.startsWith('text/css')) { files++; bytes += src.length; compare(site + ':css:' + f.slice(0, 8), src, 'stylesheet'); }
    else if (type.startsWith('text/html')) {
      pages++; htmlBytes += src.length;
      const t0 = performance.now();
      const doc = parse(src, { sourceCodeLocationInfo: true });
      tHtml += performance.now() - t0;
      const visit = (n) => {
        if (n.tagName === 'style') for (const c of n.childNodes) if (c.nodeName === '#text') { styleBlocks++; compare(site + ':style:' + f.slice(0, 8), c.value, 'stylesheet'); }
        for (const a of n.attrs || []) if (a.name === 'style' && /url\(|image-set/i.test(a.value)) { styleAttrs++; compare(site + ':attr:' + f.slice(0, 8), a.value, 'declarationList'); }
        for (const c of n.childNodes || []) visit(c);
        if (n.content) visit(n.content);
      };
      visit(doc);
    }
  }
}
console.log({ files, bytes, styleBlocks, styleAttrs, same, diff, parserUrls, tokUrls, tTokMs: Math.round(tTok), tParseMs: Math.round(tParse), pages, htmlBytes, tHtmlMs: Math.round(tHtml), htmlMBperS: (htmlBytes / 1e6 / (tHtml / 1000)).toFixed(1) });
console.log(JSON.stringify(diffs.slice(0, 20), null, 1));
