// Every row of the tables of docs/spec/localize.md, section 4, and the rules
// of section 6 that say which places carry a URL.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { extract } from "../../src/core/extract/extract.ts";
import { list, placesOf, read, URL_OF_PAGE, UTF8 } from "./read.ts";

/** A page, and `code text` of each of its places. */
type Row = [html: string, ...places: string[]];

function check(rows: Row[]): void {
  for (const [html, ...places] of rows) assert.deepEqual(list(html), places, html);
}

describe("the table of places in HTML", () => {
  test("anchors, frames, forms and refreshes are pages", () => {
    check([
      ['<a href="a.html" download>', "1 a.html"],
      ['<map><area href="b.html"></map>', "1 b.html"],
      ['<iframe src="c.html"></iframe>', "2 c.html"],
      ['<frameset><frame src="d.html"></frameset>', "2 d.html"],
      ['<iframe data-src="e.html"></iframe>', "2 e.html"],
      ['<frameset><frame data-src="f.html"></frameset>', "2 f.html"],
      ['<form action="g"></form>', "3 g"],
      ['<form method="GET" action="h"></form>', "3 h"],
      ['<form method="post" action="i"></form>', "0 i"],
      ['<form method="dialog" action="j"></form>', "0 j"],
      ['<meta http-equiv="Refresh" content="0; url=k.html">', "4 k.html"],
      ['<meta name="x" content="0; url=k.html">'],
    ]);
  });

  test("images, media, scripts and embeds are needed files", () => {
    check([
      ['<img src="a.png">', "20 a.png"],
      ['<image src="b.png">', "20 b.png"],
      ['<img srcset="c.png 1x, d.png 2x">', "21 c.png", "21 d.png"],
      ['<picture><source srcset="e.png"></picture>', "21 e.png"],
      ['<input type="IMAGE" src="f.png">', "20 f.png"],
      ['<input type="text" src="f.png"><input src="f.png">'],
      ['<video poster="g.png" src="g.mp4"></video>', "20 g.png", "22 g.mp4"],
      ['<audio src="h.mp3"><source src="i.mp3"><track src="j.vtt"></audio>', "22 h.mp3", "22 i.mp3", "22 j.vtt"],
      ['<script src="k.js"></script>', "23 k.js"],
      ['<embed src="l.swf">', "28 l.swf"],
      ['<object data="m.swf"></object>', "28 m.swf"],
      ['<link rel="preload" imagesrcset="n.png 1x, o.png 2x">', "21 n.png", "21 o.png"],
      ['<link rel="stylesheet" imagesrcset="n.png 1x">'],
    ]);
  });

  test("a background, on each of the eight elements that have one", () => {
    const table =
      '<body background="1"><table background="2"><thead background="3"><tr background="4"><th background="5"><tbody background="6"><tr><td background="7"><tfoot background="8"></table><div background="no">';
    check([[table, ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `20 ${n}`)]]);
  });

  test("a formaction is a reference", () => {
    check([
      ['<button formaction="a"></button>', "0 a"],
      ['<input type="submit" formaction="b">', "0 b"],
    ]);
  });

  test("SVG, with and without the xlink prefix", () => {
    check([
      ['<svg><a href="a.html" xlink:href="b.html"></a></svg>', "1 a.html", "1 b.html"],
      ['<svg><image href="c.png" xlink:href="d.png"/></svg>', "20 c.png", "20 d.png"],
      ['<svg><script href="e.js"/><script xlink:href="f.js"/></svg>', "23 e.js", "23 f.js"],
      ['<svg><use href="g.svg#i"/><filter><feImage xlink:href="h.png"/></filter></svg>', "29 g.svg#i", "29 h.png"],
      // Neither prefix nor name counts outside SVG, and SVG names do not count as HTML ones.
      ['<a xlink:href="no"></a><div href="no"></div><svg><rect src="no" fill="url(no.png)"/></svg><math><mi href="no" xlink:href="no" data-src="no" style="a:url(no)"></math>'],
    ]);
  });

  test("lazy images, on any HTML or SVG element but a frame", () => {
    check([
      ['<div data-src="a.png" data-image="b.png" data-srcset="c.png 1x, d.png 2x"></div>', "20 a.png", "20 b.png", "21 c.png", "21 d.png"],
      ['<svg><g data-src="e.png" data-srcset="f.png"/></svg>', "20 e.png", "21 f.png"],
      ['<iframe data-src="g.html" data-image="h.png" data-srcset="i.png"></iframe>', "2 g.html", "21 i.png"],
      ['<iframe data-image="https://example.com/j.png"></iframe>', "32 https://example.com/j.png"],
    ]);
  });

  test("any other data attribute, only when it is an absolute URL, by its extension", () => {
    check([
      ['<p data-a="https://example.com/post/1">', "6 https://example.com/post/1"],
      ['<p data-a=" \n HTTP://example.com/A.PNG?x=1#y">', "32  \n HTTP://example.com/A.PNG?x=1#y"],
      ['<p data-a="https://example.com/a?b=c.png">', "6 https://example.com/a?b=c.png"],
      ['<p data-a="https://example.com/a.p%6Eg">', "32 https://example.com/a.p%6Eg"],
      ['<p data-a="https://example.com/a.png/">', "6 https://example.com/a.png/"],
      ['<p data-a="http://">', "6 http://"],
      ['<svg><g data-a="https://example.com/a.js"/></svg>', "32 https://example.com/a.js"],
      // Relative, protocol-relative, inside JSON, and an attribute that only looks like one.
      ["<p data-a=\"a.png\" data-b=\"//example.com/a.png\" data-c='{\"u\":\"https://example.com/a.png\"}' datab=\"https://example.com/a.png\">"],
    ]);
    const needed = "png jpg jpeg gif webp avif svg bmp ico mp4 m4v webm ogv ogg oga mp3 m4a wav flac woff woff2 ttf otf eot css js mjs".split(" ");
    assert.equal(needed.length, 27);
    for (const extension of needed) check([[`<p data-a="https://example.com/a.${extension}">`, `32 https://example.com/a.${extension}`]]);
    for (const extension of ["html", "php", "pdf", "json", "xpng"]) check([[`<p data-a="https://example.com/a.${extension}">`, `6 https://example.com/a.${extension}`]]);
  });

  test("style attributes and style elements", () => {
    check([
      ['<p style="background:url(a.png)">', "30 a.png"],
      ['<svg><g style="fill:url(#b)"/></svg>', "30 #b"],
      ['<style>@import "c.css"; p{background:url(d.png)}</style>', "31 c.css", "30 d.png"],
      ["<svg><style>p{background:url(e.png)}<!-- url(no.png) -->q{background:url(f.png)}</style></svg>", "30 e.png", "30 f.png"],
      // References count inside an SVG style element, except in a CDATA section, and never in an HTML one.
      ["<svg><style>p{background:url(g?a&amp;b)}</style></svg>", "30 g?a&b"],
      ["<svg><style><![CDATA[p{background:url(g?a&amp;b)}]]></style></svg>", "30 g?a&amp;b"],
      ["<style>p{background:url(g?a&amp;b)}</style>", "30 g?a&amp;b"],
    ]);
  });

  test("base is not a place", () => check([['<base href="/a/">']]));

  test("the second table: what a link element is, by its rel", () => {
    const code = (rel: string): string | undefined => list(`<link ${rel} href="x">`)[0]?.split(" ")[0];
    const rows: [code: string | undefined, ...rels: string[]][] = [
      ["24", "rel=stylesheet", 'rel="alternate stylesheet"', "rel=StyleSheet", 'rel="icon stylesheet"'],
      ["25", "rel=icon", 'rel="shortcut icon"', "rel=apple-touch-icon", "rel=apple-touch-icon-precomposed", "rel=mask-icon"],
      ["26", "rel=manifest"],
      ["27", "rel=preload", "rel=modulepreload", 'rel="next preload"'],
      ["5", "rel=next", "rel=prev", "rel=previous", 'rel="\n next\tcanonical"'],
      [undefined, "rel=dns-prefetch", "rel=preconnect", 'rel="dns-prefetch preconnect"'],
      ["0", "rel=canonical", "rel=alternate", "rel=shortlink", "rel=EditURI", "rel=prefetch", "rel=search", 'rel="preconnect prefetch"', 'rel=""', "rel", ""],
      // The Kelvin sign is not a K.
      ["0", "rel=mas\u212a-icon"],
    ];
    for (const [expected, ...rels] of rows) for (const rel of rels) assert.equal(code(rel), expected, rel);
  });

  test("what is not read", () => {
    check([
      ['<script>var a = "https://example.com/a.js"; b = \'<img src="b.png">\'</script>'],
      ['<script type="application/ld+json">{"url":"https://example.com/"}</script>'],
      ['<noscript><img src="a.png"></noscript><p>'],
      ['<!-- <a href="a.html"> --><!--[if IE]><link rel="stylesheet" href="ie.css"><![endif]-->'],
      ["<iframe srcdoc=\"<img src='a.png'>\"></iframe>"],
      ['<a ping="https://example.com/ping">'],
      ['<blockquote cite="a"></blockquote><img longdesc="b" usemap="#c"><object codebase="d" classid="e" archive="f"></object><p itemid="g" itemtype="h">'],
      ['<meta property="og:image" content="https://example.com/a.png">'],
      ["<textarea><img src=a.png></textarea><title><img src=a.png></title>"],
    ]);
  });
});

describe("which elements and attributes count", () => {
  test("the content of a template is read", () => {
    check([['<template><img src="a.png"><template><a href="b.html"></a></template></template><a href="c.html">', "20 a.png", "1 b.html", "1 c.html"]]);
  });

  test("an element that the parser copied adds no place", () => {
    check([
      ['<p><a href="x">one<p>two</a>', "1 x"],
      ['<b data-src="a.png"><p>one</b>two<p>three', "20 a.png"],
      ['<a href="x"><table><tr><td>cell</table><p>after', "1 x"],
    ]);
  });

  test("the first of two attributes with one name counts", () => {
    check([['<a href="one.html" HREF="two.html">', "1 one.html"]]);
  });

  test("an attribute without a value is no place, an empty one is", () => {
    check([["<a href></a><a href=></a><a href = ></a><img srcset>"], ['<a href=""></a>', "1 "], ['<img srcset=" , ">'], ['<p style="color:red">']]);
  });

  test("places are numbered in the order of their bytes, not of the tree", () => {
    const html = '<table><tr><td background="1"></td></tr><a href="2">x</a><tr><td><img srcset="3, 4" src="5"></table><p style="a:url(6);b:url(7)" data-src="8">';
    const places = placesOf(read(html));
    assert.deepEqual(places.map((place) => [place.seq, place.text]), ["1", "2", "3", "4", "5", "6", "7", "8"].map((text, i) => [i, text]));
  });
});

describe("the base URL", () => {
  const base = (html: string): string => read(html).base;

  test("the first base element with an href sets it", () => {
    assert.equal(base("<p>"), URL_OF_PAGE);
    assert.equal(base('<base href="/b/">'), "https://example.com/b/");
    assert.equal(base('<p><base target="_top"><base href="//other.example/c"><base href="/d/">'), "https://other.example/c");
    assert.equal(base('<base href="caf&eacute;/">'), "https://example.com/docs/caf%C3%A9/");
    assert.equal(base('<base href="café/">'), "https://example.com/docs/caf%C3%A9/");
  });

  test("one that cannot be a base leaves the document's own URL, and the next one does not count", () => {
    for (const href of ["data:text/plain,x", "javascript:x", "http://"]) assert.equal(base(`<base href="${href}"><base href="/d/">`), URL_OF_PAGE, href);
    assert.equal(base('<base href=""><base href="/d/">'), URL_OF_PAGE);
    assert.equal(base('<base href><base href="/d/">'), URL_OF_PAGE);
  });

  test("one inside a template does not count", () => {
    assert.equal(base('<template><base href="/t/"></template><base href="/b/">'), "https://example.com/b/");
  });
});

describe("what is reported with a place", () => {
  const one = (html: string) => {
    const [place] = placesOf(read(html));
    assert.ok(place, html);
    return place;
  };

  test("whether it carries a URL", () => {
    const carries = (text: string, before = ""): boolean => one(`${before}<a href="${text}">`).carriesUrl;
    for (const text of ["", " \t\n ", "&#1;", "#top", " #top", "#"]) assert.equal(carries(text), false, JSON.stringify(text));
    for (const text of ["a", "?", ".", "page.html#top", "javascript:x", "mailto:a@example.com", "data:,x"]) assert.equal(carries(text), true, text);
    // A base that names the document itself does not move anything.
    assert.equal(carries("#top", '<base href="https://EXAMPLE.com:443/docs/page.html#x">'), false);
    assert.equal(carries("#top", '<base href="/other/">'), true);
    assert.equal(carries("", '<base href="/other/">'), false);
    assert.equal(one('<p style="fill:url(#f)">').carriesUrl, false);
  });

  test("the fragment, in ASCII", () => {
    const fragment = (text: string): string => one(`<a href="${text}">`).fragment;
    assert.equal(fragment("a.html"), "");
    assert.equal(fragment("a.html#"), "");
    assert.equal(fragment(" a.html#b c "), "#b%20c");
    assert.equal(fragment("a.html#mục"), "#m%E1%BB%A5c");
    assert.equal(fragment("#top"), "#top");
    assert.equal(fragment("http://#x"), "");
  });

  test("the rel of anchors, areas and forms, and of nothing else", () => {
    assert.deepEqual(one('<a rel=" NoFollow\tugc " href="a">').rel, ["nofollow", "ugc"]);
    assert.deepEqual(one('<area rel="nofollow" href="a">').rel, ["nofollow"]);
    assert.deepEqual(one('<form rel="nofollow" action="a">').rel, ["nofollow"]);
    assert.deepEqual(one('<svg><a rel="nofollow" href="a"/></svg>').rel, ["nofollow"]);
    assert.deepEqual(one('<a href="a">').rel, []);
    assert.deepEqual(one('<link rel="next" href="a">').rel, []);
    assert.deepEqual(one('<iframe rel="nofollow" src="a">').rel, []);
  });

  test("the kind and the source", () => {
    const kinds = (html: string): string => `${one(html).kind} ${one(html).source}`;
    assert.equal(kinds('<a href="a">'), "page link");
    assert.equal(kinds('<img src="a">'), "needed link");
    assert.equal(kinds('<link href="a">'), "reference link");
    assert.equal(kinds('<meta http-equiv=refresh content="0;a">'), "page refresh");
  });

  test("the robots elements, in order", () => {
    const html = '<meta name="ROBOTS" content="noindex, nofollow"><meta name="description" content="x"><meta name="slurpo" content="caf&eacute; é"><meta name=robots>';
    assert.deepEqual(read(html).robots, [
      { name: "robots", content: "noindex, nofollow" },
      { name: "slurpo", content: "café é" },
      { name: "robots", content: "" },
    ]);
  });

  test("extract gives exactly the fields of the specification", () => {
    const extraction = extract(Buffer.from('<base href="/b/"><a rel="nofollow" href="a.html#x">'), { as: "html", ...UTF8 });
    assert.deepEqual(extraction, {
      charset: "utf-8",
      base: "https://example.com/b/",
      places: [{ seq: 0, kind: "page", code: 1, text: "a.html#x", fragment: "#x", source: "link", rel: ["nofollow"], carriesUrl: true }],
      robots: [],
    });
  });
});
