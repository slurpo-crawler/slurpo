import { parse, parseFragment } from '../e1/node_modules/parse5/dist/index.js';
import * as ent from '../e1/node_modules/entities/dist/index.js';
import { findCssUrls } from './cssfind.mjs';
// a. labels
for (const l of ['utf-8', 'utf8', 'unicode-1-1-utf-8', 'windows-1258', 'cp1258', 'windows-1252', 'latin1', 'iso-8859-1', 'ascii', 'tcvn', 'viscii', 'shift_jis', 'sjis', 'x-sjis', 'big5', 'gbk', 'gb2312', 'gb18030', 'euc-kr', 'euc-jp', 'iso-2022-jp', 'utf-16', 'utf-16le', 'utf-16be', 'x-user-defined', 'iso-8859-8-i', 'koi8-r', 'ibm866', 'macintosh', 'x-mac-cyrillic', 'iso-2022-kr', 'hz-gb-2312', 'replacement', 'iso-8859-16', 'windows-874', 'none', 'utf-7']) {
  let r; try { r = new TextDecoder(l).encoding; } catch (e) { r = 'ERR ' + e.code; }
  console.log(l.padEnd(18), r);
}
// b. Shift_JIS trail byte 0x5C in CSS
const sj = Buffer.concat([Buffer.from('a{font-family:"'), Buffer.from([0x83, 0x5c]), Buffer.from('";background:url(bg.png)} b{c:url(d.png)}')]);
console.log('sjis decoded:', new TextDecoder('shift_jis').decode(sj));
console.log('latin1 tokens:', findCssUrls(sj.toString('latin1')).map((x) => x.value));
function mask(buf, charset) {
  const dec = new TextDecoder(charset);
  const out = Buffer.from(buf);
  for (let i = 0; i < buf.length;) {
    if (buf[i] < 0x80) { i++; continue; }
    let n = 2;
    if (charset === 'gb18030' && buf[i + 1] >= 0x30 && buf[i + 1] <= 0x39) n = 4;
    if (i + n <= buf.length) {
      const s = dec.decode(buf.subarray(i, i + n));
      if ([...s].length === 1 && s !== '\ufffd') { for (let k = i + 1; k < i + n; k++) if (out[k] < 0x80) out[k] = 0x80; i += n; continue; }
    }
    i++;
  }
  return out;
}
console.log('masked tokens:', findCssUrls(mask(sj, 'shift_jis').toString('latin1')).map((x) => x.value));
// half-width katakana (single byte) followed by backslash must stay a real backslash
const hk = Buffer.concat([Buffer.from('a{b:"'), Buffer.from([0xb1]), Buffer.from('\\"";c:url(e.png)}')]);
console.log('halfwidth masked equal:', mask(hk, 'shift_jis').equals(hk), [...new TextDecoder('shift_jis').decode(Buffer.from([0xb1, 0x5c]))].length);
// gb18030 four-byte
const gb = Buffer.from([0x81, 0x30, 0x81, 0x30, 0x41, 0x81, 0x40, 0x7b]);
console.log('gb18030:', JSON.stringify(new TextDecoder('gb18030').decode(gb)), mask(gb, 'gb18030'));
// invalid lead + ASCII in Shift_JIS: what does Node's decoder do?
for (const bytes of [[0x81, 0x22], [0x81, 0x5c], [0xfc, 0x5c], [0x85, 0x5c], [0xa0, 0x5c], [0x80, 0x5c], [0xfd, 0x5c]]) console.log('sjis', bytes.map((b) => b.toString(16)), JSON.stringify(new TextDecoder('shift_jis').decode(Buffer.from(bytes))));
// c. reference decoding: entities vs parse5 on ASCII
const viaParse5 = (raw) => parseFragment('<a x="' + raw.replaceAll('"', '&quot;') + '">').childNodes[0].attrs[0].value;
const pieces = ['&amp;', '&amp', '&', '&copy', '&copy;', '&copy=', '&copyx', '&not', '&notit;', '&notin;', '&#233;', '&#xE9;', '&#x80;', '&#0;', '&#x110000;', '&#xD800;', '&#', '&#x', '&#65', '&lt', '&ltx', '&gt;', 'a', '=', ' ', '?', ';', '1', '&NotEqualTilde;', '&nbsp;', '&nbsp', '&#13;', '\r\n', '\r', '&quot;', "'"];
let bad = 0, n = 0, bad2 = 0;
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (let k = 0; k < 20000; k++) {
  let s = ''; const len = 1 + Math.floor(rnd() * 6);
  for (let j = 0; j < len; j++) s += pieces[Math.floor(rnd() * pieces.length)];
  const direct = parse('<a x="' + s.replaceAll('"', '&quot;') + '">').childNodes[0].childNodes[1].childNodes[0].attrs[0].value;
  const e = ent.decodeHTMLAttribute(s).replace(/\r\n?/g, '\n');
  n++;
  if (e !== direct) { if (bad++ < 5) console.log('entities differs:', JSON.stringify(s), JSON.stringify(e), JSON.stringify(direct)); }
  if (viaParse5(s) !== direct) bad2++;
}
console.log({ n, entitiesMismatch: bad, fragmentTrickMismatch: bad2 });
// d. ambiguity
const page = Buffer.from('<a href="caf&eacute;.html">x</a><a href="caf\u00e9.html">y</a>', 'utf8');
const doc = parse(page.toString('latin1'));
const as = doc.childNodes[0].childNodes[1].childNodes;
const relatin = (s) => s.replace(/[\x00-\xff]+/g, (run) => new TextDecoder('utf-8').decode(Buffer.from(run, 'latin1')));
console.log('spike relatin:', as.map((a) => JSON.stringify(relatin(a.attrs[0].value))).join(' '), '<- first is wrong');
console.log('correct:', viaParse5(new TextDecoder('utf-8').decode(Buffer.from('caf&eacute;.html', 'latin1'))));
