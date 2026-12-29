import { planHtml, splice, verify, relative, parseSrcset, parseRefresh, escAttr, asParser } from './proto.mjs';
import { parse } from '../e1/node_modules/parse5/dist/index.js';
const all = (url) => { const u = new URL(url); return u.host + (u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname) + (u.search ? '@' + u.search.slice(1) : ''); };
const none = () => null;
function run(label, buf, charset = 'utf-8', resolve = all, show = true) {
  if (typeof buf === 'string') buf = Buffer.from(buf, 'utf8');
  const plan = planHtml(buf, 'https://example.com/docs/page.html', charset, resolve, 'example.com/docs/page.html');
  const out = splice(buf, plan.edits);
  const v = out ? verify(plan, out) : 'OVERLAP';
  if (show) console.log(`== ${label}: ${v ?? 'ok'} ${JSON.stringify(plan.stats)}\n   ${new TextDecoder(charset).decode(out).replace(/\n/g, '\\n')}`);
  return v;
}
run('quotes', `<a href="a b.html#x">1</a><a href='c.html?q=1&amp;r=2'>2</a><a href=d.html>3</a><a href=e/>4</a><img src = "f.png" alt=x>`);
run('not saved', `<a href="a.html#x">1</a><a href="//cdn.example.net/x.js">2</a><a href="https://Other.example/A?b=1&amp;c=2">3</a><a href="mailto:a@b.c">4</a><a href="#top">5</a><a href="">6</a><a href>7</a><a href="javascript:void(0)">8</a>`, 'utf-8', none);
run('srcset', `<img srcset=" a.png 1x,\n b.png 2x , c,d.png 3x,e.png, " src="a.png"><source srcset='https://cdn.example.net/w_300,h_200/a.jpg 300w, x.jpg'><img srcset=one.png>`);
run('style attr', `<div style="background:url(a.png) no-repeat">1</div><div style='background:url("b.png")'>2</div><div style="background:url(&quot;c.png&quot;);font-family:'Tên'">3</div><div style=background:url(d.png)>4</div><div style="background-image:image-set('e.png' 1x, url(f.png) 2x)">5</div>`);
run('style block', `<style>@import "a.css";@import url(b.css) screen;p{background:url( c.png )}q{background:url('d.png')}@font-face{src:url(e.woff2) format("woff2")}@namespace url(http://www.w3.org/1999/xhtml);/* url(no.png) */r{content:"url(no2.png)";b:url(#f);c:url(data:,x)}:root{--x:url(g.png)}</style>`);
run('refresh', `<meta http-equiv="refresh" content="0; url=next.html"><meta http-equiv=Refresh content="5;URL='two.html'"><meta http-equiv="refresh" content="30"><meta http-equiv="refresh" content="3,three.html">`);
run('base', `<base href="/other/dir/" target="_top"><a href="a.html">1</a><a href="#frag">2</a><img src="../i.png"><base href="/second/">`);
run('integrity', `<link rel="stylesheet" href="a.css" integrity="sha384-x" crossorigin="anonymous"><script src=a.js integrity=sha384-y crossorigin></script><img crossorigin src="i.png"><meta http-equiv="Content-Security-Policy" content="default-src 'self'">`);
run('link rels', `<link rel="canonical" href="/docs/page.html"><link rel="alternate" type="application/rss+xml" href="/feed/"><link rel="dns-prefetch" href="//fonts.example.net"><link rel="preload" as="image" href="hero.jpg" imagesrcset="hero.jpg 1x, hero2.jpg 2x"><link rel="shortcut icon" href="/favicon.ico">`);
run('data', `<img data-src="lazy.jpg" data-srcset="l1.jpg 1x, l2.jpg 2x" data-lazy-src="https://example.com/img/z.jpg" data-href="https://example.com/post/1" data-json='{"u":"https://example.com/x"}' data-id="42">`);
run('svg', `<svg><image href="a.png" xlink:href="b.png"/><use href="sprite.svg#i"/><use href="#local"/><a xlink:href="p.html"><text>x</text></a></svg>`);
run('malformed', `<p><a href="x.html">one<p>two</a>three<table><a href="f.html">x</a><tr><td background="b.png">y</td></tr></table><a href="one.html" href="two.html">d</a><a href="a.html""b>q</a><a href='c.html'class="k">y</a><IMG SRC=UP.PNG><image src="im.png"><b><i>mis</b>nested</i><a href="last.html" title="unterminated`);
run('entities', `<a href="caf&eacute;.html">1</a><a href="café.html">2</a><a href="a?x=1&copy=2&amp;y=3">3</a><a href="a\r\nb.html">4</a><img srcset="é.png 1x, b&amp;c.png 2x">`);
run('bom', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<!DOCTYPE html><html><head><link rel=stylesheet href=a.css></head><body><a href="b.html">x</a>')]));
// windows-1258: "truyện" = t r u y ê(0xEA) combining dot below (0xF2) n ; use a simpler byte: é = 0xE9 in 1258
run('windows-1258', Buffer.concat([Buffer.from('<meta charset="windows-1258"><a href="caf'), Buffer.from([0xe9]), Buffer.from('.html">caf'), Buffer.from([0xe9]), Buffer.from('</a><img srcset="'), Buffer.from([0xe9]), Buffer.from('.png 1x, b.png 2x"><div style="font-family:\'T'), Buffer.from([0xea]), Buffer.from('n\';background:url(a.png)">x</div>')]), 'windows-1258');
// Shift_JIS page: trail byte 0x5C inside attribute and text; tree equivalence latin1 vs real
const sj = Buffer.concat([Buffer.from('<meta charset="shift_jis"><a href="'), Buffer.from([0x83, 0x5c]), Buffer.from('.html" title="'), Buffer.from([0x95, 0x5c, 0x83, 0x7b]), Buffer.from('">'), Buffer.from([0x94, 0x5c]), Buffer.from('</a><img src="b.png">')]);
run('shift_jis', sj, 'shift_jis');
// relative()
for (const [f, t] of [['example.com/a/b/index.html', 'example.com/a/b/index.html'], ['example.com/a/b/index.html', 'example.com/a/c.html'], ['example.com/index.html', 'cdn.example.net/x/100%.css'], ['example.com/a/b/c/d.html', 'example.com/x.png'], ['example.com/a/index.html', 'example.com/a/b/c.png'], ['example.com/docs/p.html', 'example.com/docs_/p.html'], ['a.example/x.html', '_slurpo/ocr/a.example/img/a.png.txt']]) {
  const rel = relative(f, t);
  const back = decodeURIComponent(new URL(rel, 'file:///m/' + f.split('/').map(encodeURIComponent).join('/')).pathname).slice(3);
  console.log(f, '->', t, '=', rel, back === t ? 'ok' : 'MISMATCH ' + back);
}
console.log(JSON.stringify(parseRefresh('0;url=a.html')), JSON.stringify(parseRefresh(' 5 ; URL = "a b.html" x')), JSON.stringify(parseRefresh('5')), JSON.stringify(parseRefresh('5x;url=a')), JSON.stringify(parseRefresh('.5 a.html')), JSON.stringify(parseRefresh('1;url')), JSON.stringify(parseRefresh("2; 'q.html'")));
// fuzz
const bits = ['<a href="', '<a href=\'', '<a href=', '<img src="', '<img srcset="', '<div style="background:url(', '<style>', '</style>', '<script>', '</script>', '<!--', '-->', '">', '\'>', '>', ' ', 'a.html', 'b c.png', ' 1x, ', 'x.png 2x', ')', '"', '\'', '&amp;', '&quot;', '&eacute;', '&', '=', '/', '<p>', '</a>', '<table>', '<td background="', '<base href="/b/">', '<meta http-equiv="refresh" content="1;url=', 'é', '\u00a0', '\r\n', '\0', '<svg>', '<image href="', '</svg>', '<template>', '<noscript>', '<textarea>', '</textarea>', '<title>', 'integrity="x" ', 'crossorigin ', '<link rel="stylesheet" href="', '<script src="', '\\', '@import "', 'url(', '`', '<', '<![CDATA[', ']]>', '<body background="', '<html lang="x">', '<select>', '<option>', '<math>', '<mi xlink:href="', '<frameset>', '<frame src="', '<plaintext>'];
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
let fail = 0, thrown = 0, n = 0, edits = 0, bad = 0; const samples = [];
for (let k = 0; k < 30000; k++) {
  let s = ''; const len = 2 + Math.floor(rnd() * 14);
  for (let j = 0; j < len; j++) s += bits[Math.floor(rnd() * bits.length)];
  n++;
  try {
    const buf = Buffer.from(s, 'utf8');
    const plan = planHtml(buf, 'https://example.com/docs/page.html', 'utf-8', k % 2 ? all : none, 'example.com/docs/page.html');
    edits += plan.edits.length; bad += plan.stats.bad;
    const out = splice(buf, plan.edits);
    const v = out ? verify(plan, out) : 'OVERLAP';
    if (v) { fail++; if (samples.length < 6) samples.push(JSON.stringify(s) + ' => ' + v + ' => ' + JSON.stringify(out?.toString('utf8'))); }
  } catch (e) { thrown++; if (samples.length < 6) samples.push(JSON.stringify(s) + ' THROW ' + e.message); }
}
console.log({ n, edits, fail, thrown, bad }); console.log(samples.join('\n'));
