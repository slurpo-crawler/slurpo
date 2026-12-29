// The places in CSS: every row of the finder's table, and where it runs.
// docs/spec/localize.md, section 5.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cssValue, findCssUrls } from "../../src/core/extract/css.ts";
import { readCss } from "../../src/core/extract/extract.ts";
import { list, UTF8 } from "./read.ts";

/** `code token value` for every URL. */
const find = (css: string): string[] =>
  findCssUrls(css).map(({ start, end, form, code }) => {
    const token = css.slice(start, end);
    assert.equal(form, /^["']/.test(token) ? "css-string" : "css-bare", token);
    return `${code} ${token} ${cssValue(token, form)}`;
  });

function check(rows: [css: string, ...found: string[]][]): void {
  for (const [css, ...found] of rows) assert.deepEqual(find(css), found, css);
}

describe("the finder", () => {
  test("a url-token", () => {
    check([
      ["a{b:url(a.png)}", "30 url(a.png) a.png"],
      ["a{b:URL( a.png )}", "30 URL( a.png ) a.png"],
      ["a{b:url(\\61 b.png)}", "30 url(\\61 b.png) ab.png"],
      ["a{b:url(a\\)b.png)}", "30 url(a\\)b.png) a)b.png"],
      ["a{b:url()}", "30 url() "],
      ["a{b:url(a.png", "30 url(a.png a.png"],
      // In a hack, in a custom property, and in a declaration that is no declaration.
      ["a{*b:url(a.png);_c:url(b.png)}", "30 url(a.png) a.png", "30 url(b.png) b.png"],
      [":root{--x:url(a.png)}", "30 url(a.png) a.png"],
      ["}}) url(a.png)", "30 url(a.png) a.png"],
    ]);
  });

  test("the function url with a string", () => {
    check([
      ["a{b:url('a.png')}", "30 'a.png' a.png"],
      ['a{b:url( \n"a.png" )}', '30 "a.png" a.png'],
      ['a{b:url("a\\"b.png")}', '30 "a\\"b.png" a"b.png'],
      ['a{b:url("a\\\nb.png")}', '30 "a\\\nb.png" ab.png'],
      // Names are compared after their escapes are undone.
      ['a{b:\\75 rl("a.png")}', '30 "a.png" a.png'],
      ['a{b:url("a.png" "b.png")}', '30 "a.png" a.png'],
      ['a{b:url-prefix("a.png")}'],
    ]);
  });

  test("an import", () => {
    check([
      ['@import "a.css";', '31 "a.css" a.css'],
      ["@IMPORT/* c */ 'a.css' screen;", "31 'a.css' a.css"],
      ["@\\69mport 'a.css';", "31 'a.css' a.css"],
      ["@import url(a.css) screen;", "31 url(a.css) a.css"],
      ['@import url("a.css");', '31 "a.css" a.css'],
      // Only what comes first is the import.
      ["@import url(a.css) supports(background:url(b.png));", "31 url(a.css) a.css", "30 url(b.png) b.png"],
      ['@import screen "a.css";'],
      ['@import; a{b:url("c.png")}', '30 "c.png" c.png'],
    ]);
  });

  test("a string directly inside an image-set", () => {
    check([
      ['a{b:image-set("a.png" 1x, "b.png" 2x)}', '30 "a.png" a.png', '30 "b.png" b.png'],
      ["a{b:-WebKit-Image-Set('a.png' 1x)}", "30 'a.png' a.png"],
      ['a{b:image-set("a.png" type("image/png") 1x, url("b.png") 2x, url(c.png) 3x, "d.png")}', '30 "a.png" a.png', '30 "b.png" b.png', "30 url(c.png) c.png", '30 "d.png" d.png'],
      ['a{b:image-set(("a.png"))} c{d:"e"}'],
      ['a{b:x(image-set("a.png") "b.png")}', '30 "a.png" a.png'],
    ]);
  });

  test("the preludes of namespace and document rules", () => {
    check([
      ["@namespace url(http://www.w3.org/1999/xhtml); a{b:url(c.png)}", "30 url(c.png) c.png"],
      ['@NAMESPACE svg "http://www.w3.org/2000/svg"; a{b:url(c.png)}', "30 url(c.png) c.png"],
      ['@document url(http://a/), domain("b") { a{b:url(c.png)} }', "30 url(c.png) c.png"],
      ["@-moz-document url(http://a/) { a{b:url(c.png)} }", "30 url(c.png) c.png"],
      ['@namespace url(x); @import "a.css";', '31 "a.css" a.css'],
    ]);
  });

  test("bad tokens, and everything else that holds a URL", () => {
    check([
      ["a{b:url(a b.png)} c{d:url(e.png)}", "30 url(e.png) e.png"],
      ['a{b:url(a"b.png)}'],
      ['a{b:url("a\nb.png)} c{d:url(e.png)}', "30 url(e.png) e.png"],
      ["/* url(a.png) */ a{content:'url(b.png)'}"],
      ['a{b:src("a.png");c:attr("d");filter:progid:X.Y(src=\'e.png\');f:expression("g")}'],
      ["/*# sourceMappingURL=a.css.map */"],
      ['a{b:"c"}'],
    ]);
  });

  test("200,000 open functions", () => {
    assert.deepEqual(find("f(".repeat(200_000)), []);
  });
});

describe("where the finder runs", () => {
  test("a stylesheet: bytes first, escapes second", () => {
    const read = readCss(Buffer.from('@import "é\\e9.css";a{b:url(#f)}'), UTF8);
    assert.deepEqual(read.places, [
      { seq: 0, kind: "needed", code: 31, text: "éé.css", fragment: "", source: "link", rel: [], carriesUrl: true, form: "css-string", part: { start: 8, end: 19 } },
      { seq: 1, kind: "needed", code: 30, text: "#f", fragment: "#f", source: "link", rel: [], carriesUrl: false, form: "css-bare", part: { start: 24, end: 31 } },
    ]);
  });

  test("a NUL is a replacement character, as it is to a browser", () => {
    assert.equal(readCss(Buffer.from("a{b:url('c\0.png')}"), UTF8).places[0]?.text, "c\ufffd.png");
    assert.deepEqual(list("<style>a{b:url(c\0.png)}</style>"), ["30 c\ufffd.png"]);
  });

  test("a byte order mark inside a page is part of a name, not of the encoding", () => {
    assert.deepEqual(list("<style>\ufeffurl('a.png') url(b.png)</style>"), ["30 b.png"]);
    assert.deepEqual(list("<p style=\"\ufeffurl('a.png') url(b.png)\">"), ["30 b.png"]);
  });

  test("a style element, whose text is raw", () => {
    assert.deepEqual(list("<style>a{b:url('é&amp;\\e9')}</style>"), ["30 é&amp;é"]);
  });

  test("a style attribute, whose text is real text first", () => {
    assert.deepEqual(list('<p style="b:url(&quot;é&amp;&eacute;\\e9&quot;)">'), ["30 é&éé"]);
  });
});
