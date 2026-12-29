import { parse } from '../e1/node_modules/parse5/dist/index.js';
// (b) Latin-1 parse and real-decode parse give the same element structure for multi-byte sets with ASCII trail bytes.
const sig = (doc) => { const out = []; const w = (n) => { if (n.tagName) out.push((/[^\x00-\x7f]/.test(n.tagName) ? '?' : n.tagName) + '[' + n.attrs.map((a) => (/[^\x00-\x7f]/.test(a.name) ? '?' : a.name)).join(',') + ']'); else if (n.nodeName === '#text') out.push('#t'); else out.push(n.nodeName); for (const c of n.childNodes || []) w(c); if (n.content) w(n.content); }; w(doc); return out.join(' '); };
let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const ascii = ['<a href="', '<a href=', '">', '>', '</a>', '<p title=\'', '\'>', ' ', 'x', '&amp;', '<!--', '-->', '<img src="', '<style>', '</style>', '<script>', '</script>', '=', '/', '"', '\'', '<b>', '<td background="'];
for (const cs of ['shift_jis', 'big5', 'gbk', 'gb18030', 'euc-kr', 'euc-jp']) {
  const dec = new TextDecoder(cs);
  // collect valid two-byte chars whose trail byte is ASCII (or any trail for sets without)
  const chars = [];
  for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x30; b <= 0x7e; b++) { const s = dec.decode(Buffer.from([a, b])); if ([...s].length === 1 && s !== '\ufffd') chars.push(Buffer.from([a, b])); }
  if (!chars.length) for (let a = 0xa1; a <= 0xfe; a += 7) for (let b = 0xa1; b <= 0xfe; b += 11) chars.push(Buffer.from([a, b]));
  let diff = 0, n = 0;
  for (let k = 0; k < 4000; k++) {
    const parts = []; const len = 3 + Math.floor(rnd() * 12);
    for (let j = 0; j < len; j++) parts.push(rnd() < 0.45 ? chars[Math.floor(rnd() * chars.length)] : Buffer.from(ascii[Math.floor(rnd() * ascii.length)]));
    const buf = Buffer.concat(parts); n++;
    if (sig(parse(buf.toString('latin1'))) !== sig(parse(dec.decode(buf)))) diff++;
  }
  console.log(cs, { asciiTrailChars: chars.length, docs: n, structureDiffers: diff });
}
// (d) meta insertion points
const flat = (doc) => { const out = []; const w = (n) => { out.push(n.tagName ? n.tagName + '[' + n.attrs.map((a) => a.name + '=' + a.value).join(',') + ']' : n.nodeName + ':' + (n.value ?? n.data ?? n.name ?? '')); for (const c of n.childNodes || []) w(c); }; w(doc); return out; };
const META = '<meta charset="windows-1258" data-slurpo="charset">';
for (const html of ['<!DOCTYPE html><html lang="vi"><head>\n<title>t</title></head><body>x', '<!DOCTYPE html><html lang="vi">\n <title>t</title><p>x', '<!DOCTYPE html>\n<title>t</title><p>x', '<!DOCTYPE html>\n<!-- c -->\n<title>t</title><p>x', '<html>\n<!-- c -->\n<body class="b">x', '<title>t</title><p>x', '  \n<p>x', 'text first<p>x', '<!-- c --><!DOCTYPE html><html><body>x', '\n\n<html>\n<frameset><frame src="a.html"></frameset>', '', '<!DOCTYPE html>', '<html>', '<table><tr><td>x', '<script>var a;</script><p>x', '</p>x']) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const html0 = doc.childNodes.find((n) => n.tagName === 'html'); const head = html0.childNodes.find((n) => n.tagName === 'head');
  let at, how;
  if (head.sourceCodeLocation?.startTag) { at = head.sourceCodeLocation.startTag.endOffset; how = 'after <head>'; }
  else {
    let first = Infinity; const w = (n) => { if ((n.tagName || n.nodeName === '#text') && n.sourceCodeLocation) first = Math.min(first, n.sourceCodeLocation.startOffset); for (const c of n.childNodes || []) w(c); if (n.content) w(n.content); };
    for (const c of html0.childNodes) w(c);
    if (first !== Infinity) { at = first; how = 'before first'; } else { at = html.length; how = 'at end'; }
  }
  const out = html.slice(0, at) + META + html.slice(at);
  const a = flat(doc); const b = flat(parse(out));
  const expected = [...a.slice(0, a.indexOf('head[]') + 1), 'meta[charset=windows-1258,data-slurpo=charset]', ...a.slice(a.indexOf('head[]') + 1)];
  console.log(how.padEnd(14), JSON.stringify(expected) === JSON.stringify(b) ? 'ok' : 'DIFFERENT: ' + JSON.stringify(b).slice(0, 300), JSON.stringify(html.slice(0, 44)));
}
