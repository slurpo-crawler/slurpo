// Experiment E1 spike: find links in HTML and CSS with byte offsets, so they can be rewritten by
// splicing into the original bytes. The trick: decode the bytes as latin1, so every string offset
// is a byte offset. HTML and CSS syntax is ASCII, so the parsers see the same structure; values are
// decoded again with the page's real character set before they are used as URLs.
import { parse } from 'parse5';
import * as csstree from 'css-tree';

const decoders = new Map();
function decoder(charset) {
  if (!decoders.has(charset)) {
    let d;
    try { d = new TextDecoder(charset); } catch { d = new TextDecoder('utf-8'); }
    decoders.set(charset, d);
  }
  return decoders.get(charset);
}

// Turn a latin1-misread string back into real text. Characters above U+00FF came from character
// references and are kept as they are.
export function relatin(s, charset = 'utf-8') {
  if (!/[\x80-\xff]/.test(s)) return s;
  return s.replace(/[\x00-\xff]+/g, (run) => decoder(charset).decode(Buffer.from(run, 'latin1')));
}

export function detectCharset(buf, contentType) {
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '');
  if (m) return m[1].toLowerCase();
  const head = buf.subarray(0, 2048).toString('latin1');
  const m2 = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head);
  return m2 ? m2[1].toLowerCase() : 'utf-8';
}

function resolveUrl(value, base) {
  const v = value.trim();
  if (!v || v.startsWith('#')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:/i.test(v)) return null;
  try {
    const u = new URL(v, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const hash = u.hash;
    u.hash = '';
    return { abs: u.href, hash };
  } catch { return null; }
}

// ---------- CSS ----------
// Returns [{ start, end, value, form }] with offsets into `text`.
export function cssRefs(text, context = 'stylesheet') {
  const out = [];
  let errors = 0;
  let ast;
  try { ast = csstree.parse(text, { positions: true, context, onParseError() { errors++; } }); }
  catch { return { refs: out, errors: errors + 1 }; }
  csstree.walk(ast, (node) => {
    if (node.type === 'Url' && node.loc) out.push({ start: node.loc.start.offset, end: node.loc.end.offset, value: node.value, form: 'url' });
    else if (node.type === 'Atrule' && node.name.toLowerCase() === 'import' && node.prelude?.children) {
      const first = node.prelude.children.first;
      if (first?.type === 'String' && first.loc) out.push({ start: first.loc.start.offset, end: first.loc.end.offset, value: first.value, form: 'string' });
    }
  });
  return { refs: out, errors };
}
const cssQuote = (u) => '"' + u.replace(/\\/g, '%5C').replace(/"/g, '%22').replace(/\n/g, '%0A') + '"';
const cssRender = (form, u) => (form === 'url' ? `url(${cssQuote(u)})` : cssQuote(u));

// Scan a CSS file. Result: { edits: [{start,end,render(resolve)}], urls: [{abs,kind}], errors }
export function scanCss(buf, baseUrl, charset = 'utf-8') {
  const src = buf.toString('latin1');
  const { refs, errors } = cssRefs(src);
  const edits = [];
  const urls = [];
  for (const r of refs) {
    const t = resolveUrl(relatin(r.value, charset), baseUrl);
    if (!t) continue;
    urls.push({ abs: t.abs, kind: 'req' });
    edits.push({ start: r.start, end: r.end, render: (resolve) => cssRender(r.form, (resolve(t.abs) ?? t.abs) + t.hash) });
  }
  return { edits, urls, errors };
}

// ---------- HTML ----------
const ATTRS = {
  a: [['href', 'link']], area: [['href', 'link']], form: [['action', 'link']],
  img: [['src', 'req']], script: [['src', 'req']], source: [['src', 'req']],
  video: [['src', 'req'], ['poster', 'req']], audio: [['src', 'req']], track: [['src', 'req']],
  embed: [['src', 'req']], object: [['data', 'req']], input: [['src', 'req']], body: [['background', 'req']],
  iframe: [['src', 'frame']], frame: [['src', 'frame']], image: [['href', 'req'], ['xlink:href', 'req']],
};
const ANY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-image', 'data-bg'];
const SRCSET_ATTRS = ['srcset', 'data-srcset', 'data-lazy-srcset'];
const REQ_REL = /(^|\s)(stylesheet|icon|apple-touch-icon|apple-touch-icon-precomposed|mask-icon|preload|modulepreload|manifest)(\s|$)/i;

function attrValueSpan(src, loc) {
  const raw = src.slice(loc.startOffset, loc.endOffset);
  const eq = raw.indexOf('=');
  if (eq < 0) return null;
  let i = eq + 1;
  while (i < raw.length && /\s/.test(raw[i])) i++;
  const q = raw[i];
  if (q === '"' || q === "'") {
    if (raw.length - 1 <= i || raw[raw.length - 1] !== q) return null;
    return { start: loc.startOffset + i + 1, end: loc.endOffset - 1, quote: q };
  }
  return { start: loc.startOffset + i, end: loc.endOffset, quote: '' };
}
const esc = (v, q) => (q === "'" ? v.replace(/&/g, '&amp;').replace(/'/g, '&#39;') : v.replace(/&/g, '&amp;').replace(/"/g, '&quot;'));
const wrap = (v, q) => (q === '' ? `"${esc(v, '"')}"` : esc(v, q));

// srcset per the HTML standard, simplified: a URL is a run of non-space characters; trailing commas end it.
function parseSrcset(value) {
  const out = [];
  let i = 0;
  const n = value.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(value[i])) i++;
    if (i >= n) break;
    let j = i;
    while (j < n && !/\s/.test(value[j])) j++;
    let url = value.slice(i, j);
    let desc = '';
    if (url.endsWith(',')) url = url.replace(/,+$/, '');
    else {
      let k = j;
      while (k < n && value[k] !== ',') k++;
      desc = value.slice(j, k).trim();
      j = k;
    }
    out.push({ url, desc });
    i = j + 1;
  }
  return out;
}

// Result: { edits, urls, parseErrors, base, signature, oddSpans }
export function scanHtml(buf, pageUrl, charset = 'utf-8') {
  const src = buf.toString('latin1');
  const parseErrors = {};
  const doc = parse(src, { sourceCodeLocationInfo: true, onParseError(e) { parseErrors[e.code] = (parseErrors[e.code] || 0) + 1; } });
  const edits = [];
  const urls = [];
  const sig = [];
  let base = pageUrl;
  let baseSeen = null;
  let oddSpans = 0;
  let cssErrors = 0;
  const real = (s) => relatin(s, charset);

  const urlEdit = (span, value, kind) => {
    const t = resolveUrl(real(value), base);
    if (!t) return;
    urls.push({ abs: t.abs, kind });
    edits.push({ start: span.start, end: span.end, render: (resolve) => wrap((resolve(t.abs) ?? t.abs) + t.hash, span.quote) });
  };

  const visit = (node) => {
    if (node.tagName) {
      const tag = node.tagName;
      const locs = node.sourceCodeLocation?.attrs || {};
      const attrs = new Map();
      for (const a of node.attrs || []) attrs.set(a.prefix ? `${a.prefix}:${a.name}` : a.name, a.value);
      sig.push(tag + '[' + [...attrs.keys()].filter((k) => k !== 'integrity' && k !== 'crossorigin').sort().join(',') + ']');
      const span = (name) => {
        if (!locs[name]) return null;
        const s = attrValueSpan(src, locs[name]);
        // An attribute with no "=" (for example a bare `href`) has no value to rewrite; that is not odd.
        if (!s && src.slice(locs[name].startOffset, locs[name].endOffset).includes('=')) oddSpans++;
        return s;
      };
      if (tag === 'base' && attrs.has('href') && !baseSeen) {
        const t = resolveUrl(real(attrs.get('href')), pageUrl);
        if (t) { base = t.abs; baseSeen = t.abs; }
        if (locs.href) edits.push({ start: locs.href.startOffset, end: locs.href.endOffset, render: () => '' });
      }
      const table = ATTRS[tag] || [];
      for (const [name, kind] of table) {
        if (!attrs.has(name)) continue;
        const s = span(name);
        if (s) urlEdit(s, attrs.get(name), kind);
      }
      for (const name of ANY_ATTRS) {
        if (!attrs.has(name)) continue;
        const s = span(name);
        if (s) urlEdit(s, attrs.get(name), tag === 'iframe' ? 'frame' : 'req');
      }
      for (const name of SRCSET_ATTRS) {
        if (!attrs.has(name)) continue;
        const s = span(name);
        if (!s) continue;
        const cands = parseSrcset(real(attrs.get(name))).map((c) => ({ ...c, t: resolveUrl(c.url, base) }));
        if (!cands.some((c) => c.t)) continue;
        for (const c of cands) if (c.t) urls.push({ abs: c.t.abs, kind: 'req' });
        edits.push({
          start: s.start, end: s.end,
          render: (resolve) => wrap(cands.map((c) => (c.t ? (resolve(c.t.abs) ?? c.t.abs) + c.t.hash : c.url) + (c.desc ? ' ' + c.desc : '')).join(', '), s.quote),
        });
      }
      if (tag === 'link' && attrs.has('href')) {
        const s = span('href');
        if (s) urlEdit(s, attrs.get('href'), REQ_REL.test(attrs.get('rel') || '') ? 'req' : 'link');
      }
      if (tag === 'link' || tag === 'script') {
        for (const name of ['integrity', 'crossorigin']) {
          const l = locs[name];
          if (!l) continue;
          const start = /\s/.test(src[l.startOffset - 1] || '') ? l.startOffset - 1 : l.startOffset;
          edits.push({ start, end: l.endOffset, render: () => '' });
        }
      }
      if (tag === 'meta' && /^refresh$/i.test(attrs.get('http-equiv') || '') && attrs.has('content')) {
        const s = span('content');
        const m = /^(\s*[\d.]+\s*[;,]\s*url\s*=\s*)(['"]?)(.*?)\2\s*$/i.exec(real(attrs.get('content')));
        const t = m && resolveUrl(m[3], base);
        if (s && t) {
          urls.push({ abs: t.abs, kind: 'link' });
          edits.push({ start: s.start, end: s.end, render: (resolve) => wrap(m[1] + (resolve(t.abs) ?? t.abs) + t.hash, s.quote) });
        }
      }
      if (attrs.has('style') && /url\(/i.test(attrs.get('style'))) {
        const s = span('style');
        const css = real(attrs.get('style'));
        const { refs, errors } = cssRefs(css, 'declarationList');
        cssErrors += errors;
        const items = refs.map((r) => ({ ...r, t: resolveUrl(r.value, base) })).filter((r) => r.t);
        if (s && items.length) {
          for (const r of items) urls.push({ abs: r.t.abs, kind: 'req' });
          edits.push({
            start: s.start, end: s.end,
            render: (resolve) => {
              let out = css;
              for (const r of [...items].sort((a, b) => b.start - a.start)) {
                out = out.slice(0, r.start) + cssRender(r.form, (resolve(r.t.abs) ?? r.t.abs) + r.t.hash) + out.slice(r.end);
              }
              return wrap(out, s.quote);
            },
          });
        }
      }
      if (tag === 'style') {
        for (const child of node.childNodes || []) {
          const l = child.sourceCodeLocation;
          if (child.nodeName !== '#text' || !l) continue;
          const raw = src.slice(l.startOffset, l.endOffset);
          const { refs, errors } = cssRefs(raw);
          cssErrors += errors;
          for (const r of refs) {
            const t = resolveUrl(real(r.value), base);
            if (!t) continue;
            urls.push({ abs: t.abs, kind: 'req' });
            edits.push({ start: l.startOffset + r.start, end: l.startOffset + r.end, render: (resolve) => cssRender(r.form, (resolve(t.abs) ?? t.abs) + t.hash) });
          }
        }
      }
    } else if (node.nodeName === '#text' && node.parentNode?.tagName !== 'style') {
      sig.push('#' + node.value.length);
    }
    for (const c of node.childNodes || []) visit(c);
    if (node.content) visit(node.content);
  };
  visit(doc);
  return { edits, urls, parseErrors, base: baseSeen, signature: sig.join('\n'), oddSpans, cssErrors };
}

// Apply edits to the original bytes. Overlapping edits are dropped and counted.
export function splice(buf, edits, resolve) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const parts = [];
  let pos = 0;
  let dropped = 0;
  let changed = 0;
  for (const e of sorted) {
    if (e.start < pos) { dropped++; continue; }
    const text = e.render(resolve);
    const piece = Buffer.from(text, 'utf8');
    if (!piece.equals(buf.subarray(e.start, e.end))) changed++;
    parts.push(buf.subarray(pos, e.start), piece);
    pos = e.end;
  }
  parts.push(buf.subarray(pos));
  return { out: Buffer.concat(parts), dropped, changed, total: sorted.length };
}
