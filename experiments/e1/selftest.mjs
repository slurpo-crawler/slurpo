// Offline self-test of the scanner and splicer on a hand-made page. No network.
import { scanHtml, scanCss, splice } from './extract.mjs';
import { parseRobots, Namer, relativeLink } from './lib.mjs';
import assert from 'node:assert/strict';

const html = Buffer.from(`<!doctype html><html><head><meta charset=utf-8>
<link rel=stylesheet href=/a.css?ver=1&amp;x=2 integrity="sha384-xx" crossorigin>
<style>body{background:url(/bg.png)} @import "x.css";</style>
<script src='/js/app.js' crossorigin="anonymous"></script></head>
<body><p>Tiếng Việt có dấu — đọc truyện</p>
<a href="/truyện/chương-1/#top">một</a> <a href=/other>x</a> <A HREF = "page2.html" >y</A>
<img src="/i.png" srcset="/i.png 1x, /i@2x.png 2x" data-src="/lazy.png" alt="ảnh &quot;x&quot;">
<div style="color:red;background:url(&quot;/d.png&quot;)">k</div>
<p>unclosed <b>bold <i>mis</b>nested</i>
<a href="mailto:x@y.z">m</a><a href="javascript:void(0)">j</a><a href="#f">f</a>
</body></html>`, 'utf8');
const base = 'https://ex.test/dir/page.html';
const s = scanHtml(html, base);
const saved = new Map([['https://ex.test/a.css?ver=1&x=2', '../a~ver=1&x=2.css'], ['https://ex.test/i.png', '../i.png'],
  ['https://ex.test/truy%E1%BB%87n/ch%C6%B0%C6%A1ng-1/', '../truy%E1%BB%87n/ch%C6%B0%C6%A1ng-1/index.html'], ['https://ex.test/d.png', '../d.png'], ['https://ex.test/bg.png', '../bg.png']]);
const r = splice(html, s.edits, (u) => saved.get(u) ?? null);
const out = r.out.toString('utf8');
console.log(out);
console.log({ urls: s.urls.length, edits: r.total, changed: r.changed, dropped: r.dropped, parseErrors: s.parseErrors, odd: s.oddSpans });
assert.ok(out.includes('Tiếng Việt có dấu — đọc truyện'));
assert.ok(out.includes('href="../a~ver=1&amp;x=2.css"') && !out.includes('integrity') && !out.includes('crossorigin'));
assert.ok(out.includes('href="../truy%E1%BB%87n/ch%C6%B0%C6%A1ng-1/index.html#top"'));
assert.ok(out.includes('href="https://ex.test/other"') && out.includes('HREF = "https://ex.test/dir/page2.html"'));
assert.ok(out.includes('srcset="../i.png 1x, https://ex.test/i@2x.png 2x"'));
assert.ok(out.includes('style="color:red;background:url(&quot;../d.png&quot;)"'));
assert.ok(out.includes('url("../bg.png")') && out.includes('@import "https://ex.test/dir/x.css"'));
assert.ok(out.includes('mailto:x@y.z') && out.includes('href="#f"'));
const s2 = scanHtml(r.out, base);
assert.equal(s2.signature, s.signature, 'structure unchanged after splicing');

const css = Buffer.from(`@charset "utf-8"; @import url(b.css); .a{background:url( 'img/ả.png' )} @font-face{src:url(f.woff2) format("woff2"),url(data:font/x;base64,AA)}`);
const c = scanCss(css, 'https://ex.test/css/a.css');
console.log(splice(css, c.edits, (u) => (u.endsWith('f.woff2') ? 'f.woff2' : null)).out.toString(), c.urls.map((u) => u.abs));

const rb = parseRobots(`User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\nDisallow: /*?replytocom\nDisallow: /*.js$\nCrawl-delay: 2\nSitemap: https://ex.test/s.xml`);
assert.deepEqual([rb.allowed('/wp-admin/x').ok, rb.allowed('/wp-admin/admin-ajax.php').ok, rb.allowed('/p/?replytocom=3').ok, rb.allowed('/a/b.js').ok, rb.allowed('/a/b.js?v=1').ok, rb.allowed('/x').ok], [false, true, false, false, true, true]);
const n = new Namer();
console.log(['//ex.test/', '//ex.test/a/b', '//ex.test/a/b/', '//ex.test/s.css?ver=5.1', '//ex.test/A/B', '//ex.test/img?id=3', '//ex.test/x.php?a=1'].map((k, i) => n.assign(k, i < 3 || i === 4 || i === 6 ? 'text/html; charset=UTF-8' : i === 5 ? 'image/png' : 'text/css')));
console.log(relativeLink('ex.test/a/b.html', 'cdn.test/x y/z~v=1.css'));
console.log('selftest ok');
