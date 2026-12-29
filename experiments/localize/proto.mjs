// Prototype of the localize.md procedure, to check it on the E1 cache. Scratch code.
import { parse, parseFragment } from '../e1/node_modules/parse5/dist/index.js';
import * as csstree from '../e1/node_modules/css-tree/lib/index.js';
import { findCssUrls } from './cssfind.mjs';
import crypto from 'node:crypto';

const WS = /[\t\n\f\r ]/;
const UNRESERVED = /^[A-Za-z0-9\-._~]$/;
function tidy(part) {
  return part.replace(/%(?![0-9A-Fa-f]{2})/g, '%25').replace(/%([0-9A-Fa-f]{2})/g, (_, hex) => { const c = String.fromCharCode(parseInt(hex, 16)); return UNRESERVED.test(c) ? c : `%${hex.toUpperCase()}`; }).replace(/[^\x21-\x7E]/gu, (c) => encodeURIComponent(c)).replace(/\^/g, '%5E');
}
export function normalise(text, base) {
  const trimmed = text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '').replace(/[\t\n\r]/g, '');
  const scheme = /^([A-Za-z][A-Za-z0-9+.\-]*):/.exec(trimmed)?.[1];
  if (scheme !== undefined && !/^https?$/i.test(scheme)) return { error: 'bad-scheme' };
  let p; try { p = new URL(trimmed, base); } catch { return { error: 'bad-url' }; }
  if (p.protocol !== 'http:' && p.protocol !== 'https:') return { error: 'bad-scheme' };
  if (p.username !== '' || p.password !== '') return { error: 'credentials' };
  const url = `${p.protocol}//${p.host}${tidy(p.pathname)}${tidy(p.search)}`;
  return url.length > 2000 ? { error: 'too-long' } : { url, fragment: p.hash, writtenAbsolute: /^https?:\/\//i.test(trimmed) };
}

export function valueSpan(src, loc) {
  const raw = src.slice(loc.startOffset, loc.endOffset);
  const eq = raw.indexOf('=', 1);
  if (eq < 0) return { none: true };
  let i = eq + 1;
  while (i < raw.length && WS.test(raw[i])) i++;
  const q = raw[i];
  if (q === '"' || q === "'") {
    if (raw.length - 1 <= i || raw[raw.length - 1] !== q) return { bad: true };
    return { start: loc.startOffset + i + 1, end: loc.endOffset - 1, quote: q };
  }
  if (i >= raw.length) return { none: true };
  return { start: loc.startOffset + i, end: loc.endOffset, quote: '' };
}
export const asParser = (real) => parseFragment('<a x="' + real.replaceAll('"', '&quot;') + '">').childNodes[0].attrs[0].value;
export function realValue(src, span, parserValue, charset) {
  const raw = src.slice(span.start, span.end);
  if (!/[^\x00-\x7f]/.test(raw)) return parserValue;
  return asParser(new TextDecoder(charset).decode(Buffer.from(raw, 'latin1')));
}
export function escAttr(v, q) {
  const quote = q === "'" ? "'" : '"';
  const s = v.replace(/&/g, '&amp;').replaceAll(quote, quote === "'" ? '&#39;' : '&quot;').replace(/\r/g, '&#13;').replace(/[^\x00-\x7e]/gu, (c) => '&#x' + c.codePointAt(0).toString(16).toUpperCase() + ';');
  return q === '' ? `"${s}"` : s;
}
export const cssString = (u, q) => q + u.replace(/\\/g, '\\\\').replaceAll(q, '\\' + q) + q;

export function parseSrcset(v) {
  const out = []; let i = 0; const n = v.length;
  while (i < n) {
    while (i < n && (WS.test(v[i]) || v[i] === ',')) i++;
    if (i >= n) break;
    let j = i; while (j < n && !WS.test(v[j])) j++;
    let end = j;
    if (v[end - 1] === ',') { while (end > i && v[end - 1] === ',') end--; }
    else { let depth = 0; while (j < n) { const c = v[j]; if (c === '(') depth++; else if (c === ')' && depth > 0) depth--; else if (c === ',' && depth === 0) break; j++; } }
    if (end > i) out.push({ start: i, end });
    i = j;
  }
  return out;
}
export function parseRefresh(v) {
  let i = 0; const n = v.length; const ws = () => { while (i < n && WS.test(v[i])) i++; };
  ws(); const t0 = i; while (i < n && /[0-9]/.test(v[i])) i++;
  if (i === t0 && v[i] !== '.') return null;
  while (i < n && /[0-9.]/.test(v[i])) i++;
  if (i >= n) return null;
  if (!(v[i] === ';' || v[i] === ',' || WS.test(v[i]))) return null;
  ws(); if (v[i] === ';' || v[i] === ',') i++; ws();
  if (i >= n) return null;
  const m = /^url[\t\n\f\r ]*=[\t\n\f\r ]*/i.exec(v.slice(i));
  if (m) i += m[0].length;
  let end = n;
  if (v[i] === '"' || v[i] === "'") { const q = v[i]; i++; const k = v.indexOf(q, i); if (k >= 0) end = k; }
  return i < end ? { start: i, end } : null;
}
export function relative(from, to) {
  const f = from.split('/'); const t = to.split('/'); f.pop();
  let i = 0; while (i < f.length && i < t.length - 1 && f[i] === t[i]) i++;
  const enc = (s) => Array.from(Buffer.from(s, 'utf8'), (b) => (/[A-Za-z0-9\-._~@=]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : '%' + b.toString(16).toUpperCase().padStart(2, '0'))).join('');
  return [...Array(f.length - i).fill('..'), ...t.slice(i).map(enc)].join('/');
}

const HINT_REL = new Set(['dns-prefetch', 'preconnect']);
const BG = new Set(['body', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th']);
const SVG = 'http://www.w3.org/2000/svg', HTML = 'http://www.w3.org/1999/xhtml';
const tokens = (s) => (s || '').toLowerCase().split(/[\t\n\f\r ]+/).filter(Boolean);

// Plan for one HTML document. resolve(normalisedUrl) -> local path or null.
export function planHtml(buf, docUrl, charset, resolve, ownPath) {
  let off = 0; if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) off = 3;
  const src = buf.toString('latin1').slice(off);
  const doc = parse(src, { sourceCodeLocationInfo: true });
  const stats = { sites: 0, edits: 0, bad: 0, dup: 0, noLoc: 0 };
  const edits = [];
  const expect = new Map();
  const styleExpect = new Map();
  const seen = new Set();
  let base = docUrl;
  const all = []; const walk = (n) => { if (n.tagName) all.push(n); for (const c of n.childNodes || []) walk(c); if (n.content) walk(n.content); }; walk(doc);
  const attrOf = (n, name) => n.attrs.find((a) => (a.prefix ? a.prefix + ':' + a.name : a.name) === name);
  const firstBase = all.find((n) => n.tagName === 'base' && n.namespaceURI === HTML && attrOf(n, 'href'));
  if (firstBase) { try { const u = new URL(attrOf(firstBase, 'href').value.trim(), docUrl); if (u.protocol !== 'data:' && u.protocol !== 'javascript:') base = u.href; } catch {} }
  const baseDiffers = normalise(base, undefined).url !== normalise(docUrl, undefined).url;
  const outcome = (text) => {
    const t = text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
    if (t === '') return null;
    if (t.startsWith('#') && !baseDiffers) return null;
    const r = normalise(text, base);
    if (r.error) return null;
    const p = resolve(r.url);
    if (p) return relative(ownPath, p) + r.fragment;
    return r.writtenAbsolute ? null : r.url + r.fragment;
  };
  const apply = (s, list) => { let out = s; for (const e of [...list].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end); return out; };
  const cssEdits = (css, q, decode) => {
    const out = [];
    for (const u of findCssUrls(css)) {
      stats.sites++;
      const rep = outcome(decode(u));
      if (rep === null) continue;
      out.push({ start: u.start, end: u.end, text: u.form === 'url' ? `url(${cssString(rep, q)})` : cssString(rep, q) });
    }
    return out;
  };
  for (const n of all) {
    if (!n.sourceCodeLocation) { stats.dup++; continue; }
    const locs = n.sourceCodeLocation.attrs;
    const dup = seen.has(n.attrs); seen.add(n.attrs);
    if (dup) { stats.dup++; continue; }
    const ns = n.namespaceURI, tag = n.tagName;
    const val = (name) => attrOf(n, name)?.value;
    const site = (name, mode) => {
      const a = attrOf(n, name); if (!a) return;
      const loc = locs?.[name]; if (!loc) { stats.noLoc++; return; }
      const span = valueSpan(src, loc); if (span.none) return; if (span.bad) { stats.bad++; return; }
      if (dup) { stats.dup++; return; }
      const real = realValue(src, span, a.value, charset);
      let next = null;
      if (mode === 'url') { stats.sites++; next = outcome(real); }
      else if (mode === 'srcset') { const list = []; for (const c of parseSrcset(real)) { stats.sites++; const rep = outcome(real.slice(c.start, c.end)); if (rep !== null) list.push({ ...c, text: rep.replace(/,+$/, (m) => '%2C'.repeat(m.length)) }); } if (list.length) next = apply(real, list); }
      else if (mode === 'style') { const list = cssEdits(real, span.quote === "'" ? '"' : "'", (u) => u.value); if (list.length) next = apply(real, list); }
      else if (mode === 'refresh') { const r = parseRefresh(real); if (r) { stats.sites++; const rep = outcome(real.slice(r.start, r.end)); if (rep !== null) next = apply(real, [{ ...r, text: rep }]); } }
      if (next === null || next === real) return;
      edits.push({ start: off + span.start, end: off + span.end, text: escAttr(next, span.quote) });
      a.value = next;
    };
    const remove = (name) => {
      const loc = locs?.[name]; if (!loc || dup) return;
      const s = WS.test(src[loc.startOffset - 1] || '') ? loc.startOffset - 1 : loc.startOffset;
      edits.push({ start: off + s, end: off + loc.endOffset, text: '' });
      n.attrs.splice(n.attrs.indexOf(attrOf(n, name)), 1);
    };
    if (ns === HTML) {
      if (tag === 'a' || tag === 'area') site('href', 'url');
      if (tag === 'link') {
        const rel = tokens(val('rel'));
        if (!(rel.length && rel.every((t) => HINT_REL.has(t)))) site('href', 'url');
        if (rel.includes('preload')) site('imagesrcset', 'srcset');
      }
      if (['img', 'source', 'video', 'audio', 'track', 'embed', 'script', 'iframe', 'frame'].includes(tag)) site('src', 'url');
      if (tag === 'input' && (val('type') || '').toLowerCase() === 'image') site('src', 'url');
      if (tag === 'img' || tag === 'source') site('srcset', 'srcset');
      if (tag === 'video') site('poster', 'url');
      if (tag === 'object') site('data', 'url');
      if (tag === 'form') site('action', 'url');
      if (tag === 'button' || tag === 'input') site('formaction', 'url');
      if (BG.has(tag)) site('background', 'url');
      if (tag === 'meta' && (val('http-equiv') || '').toLowerCase() === 'refresh') site('content', 'refresh');
      if (tag === 'meta' && (val('http-equiv') || '').toLowerCase() === 'content-security-policy') remove('http-equiv');
      if (tag === 'base') remove('href');
    }
    if (ns === SVG) { site('href', 'url'); site('xlink:href', 'url'); }
    if (ns === HTML || ns === SVG) {
      remove('integrity'); remove('crossorigin');
      for (const a of n.attrs) {
        if (a.prefix || !a.name.startsWith('data-')) continue;
        if (a.name === 'data-src' || a.name === 'data-image') site(a.name, 'url');
        else if (a.name === 'data-srcset') site(a.name, 'srcset');
        else if (/^[\t\n\f\r ]*https?:\/\//i.test(a.value)) site(a.name, 'url');
      }
      if (attrOf(n, 'style')) site('style', 'style');
      if (tag === 'style' && !dup) for (const c of n.childNodes) {
        const l = c.sourceCodeLocation; if (c.nodeName !== '#text' || !l) continue;
        const raw = src.slice(l.startOffset, l.endOffset);
        const list = cssEdits(raw, '"', (u) => { const t = new TextDecoder(charset).decode(Buffer.from(raw.slice(u.start, u.end), 'latin1')); return u.form === 'url' ? csstree.url.decode(t) : csstree.string.decode(t); });
        for (const e of list) edits.push({ start: off + l.startOffset + e.start, end: off + l.startOffset + e.end, text: e.text });
        if (list.length) c.value = apply(raw, list).replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd');
      }
    }
  }
  stats.edits = edits.length;
  return { edits, expect, styleExpect, doc, off, stats };
}
export function splice(buf, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const parts = []; let pos = 0;
  for (const e of sorted) {
    if (e.start < pos) return null;
    if (!/^[\x00-\x7f]*$/.test(e.text)) throw new Error('non-ASCII replacement');
    parts.push(buf.subarray(pos, e.start), Buffer.from(e.text, 'latin1')); pos = e.end;
  }
  parts.push(buf.subarray(pos));
  return Buffer.concat(parts);
}
// Strict check: the output parses to the tree of the plan (the original tree with the planned changes applied).
export function verify(plan, out) {
  const doc2 = parse(out.toString('latin1').slice(plan.off), { sourceCodeLocationInfo: true });
  const flat = (doc) => { const list = []; const w = (n) => { list.push(n); for (const c of n.childNodes || []) w(c); if (n.content) w(n.content); }; w(doc); return list; };
  const a = flat(plan.doc), b = flat(doc2);
  if (a.length !== b.length) return 'node count ' + a.length + ' vs ' + b.length;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.nodeName !== y.nodeName || x.namespaceURI !== y.namespaceURI) return 'node ' + i + ' ' + x.nodeName + ' vs ' + y.nodeName;
    if (x.nodeName === '#text') { if (y.value !== x.value) return 'text ' + i; }
    else if (x.nodeName === '#comment') { if (x.data !== y.data) return 'comment ' + i; }
    else if (x.nodeName === '#documentType') { if (x.name !== y.name || x.publicId !== y.publicId || x.systemId !== y.systemId) return 'doctype'; }
    else if (x.tagName) {
      const f = (n) => JSON.stringify(n.attrs.map((at) => [at.prefix || '', at.name, at.value]));
      if (f(x) !== f(y)) return 'attrs of <' + x.tagName + '> ' + f(x).slice(0, 300) + ' vs ' + f(y).slice(0, 300);
    }
  }
  return null;
}
export const fakeResolve = (salt) => (url) => { const h = crypto.createHash('sha1').update(salt + url).digest(); if (h[0] & 1) return null; const ext = /\.([a-z0-9]{1,5})$/i.exec(new URL(url).pathname)?.[1] || 'html'; return `${new URL(url).host}/dir ${h[1] % 3}/t\u00ean %#&[${h.toString('hex').slice(0, 6)}]'+@=,.${ext}`; };
