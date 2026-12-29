// The spans: for every fixture, what a place says it stands in is cut out of
// the original bytes and compared with what the fixture has there. The
// expected values below are written by hand from the fixtures.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { detectCharset, extract, readCss, workingBytes } from "../../src/core/extract/extract.ts";
import { readDecodedHtml, readHtml } from "../../src/core/extract/html.ts";
import { page, sheet, WORDS } from "./make-fixtures.ts";
import { fixture, placesOf, URL_OF_PAGE } from "./read.ts";

/** The code of a place, the bytes it stands in, and its text when that differs from them. */
type Expected = [code: number, bytes: string, text?: string];

/** Reads a fixture. Checks each span against its surroundings, and gives what stands in it, decoded. */
function readFixture(name: string, header: string | null = null): { charset: string; found: Expected[]; base: string } {
  const as = name.endsWith(".css") ? "css" : "html";
  const stored = fixture(name);
  const charset = detectCharset(stored, header, as);
  const working = workingBytes(stored, charset);
  const o = { charset, url: URL_OF_PAGE };
  const cut = (start: number, end: number): string => new TextDecoder(working.charset, { ignoreBOM: true }).decode(working.bytes.subarray(start, end));
  const around = (start: number, end: number): string => Buffer.from(working.bytes.subarray(start, end)).toString("latin1");
  const isToken = (token: string): boolean => /^(?:url\([\s\S]*|"[\s\S]*"|'[\s\S]*')$/i.test(token);

  const found: Expected[] = [];
  if (as === "css") {
    const { places, shift, text } = readCss(working.bytes, o);
    for (const { code, part, text: value } of places) {
      const token = cut(shift + part.start, shift + part.end);
      assert.ok(isToken(token), token);
      assert.equal(text.slice(part.start, part.end), around(shift + part.start, shift + part.end));
      found.push([code, token, value]);
    }
  } else {
    const { sites } = readHtml(working.bytes, o);
    for (const site of sites) {
      assert.ok(site.bytes);
      const { start, end } = site.bytes;
      if (site.in === "attribute") {
        // Before the value stand the name, `=` and the quote; after it the quote, or what ends an unquoted value.
        const before = around(Math.max(0, start - 60), start);
        assert.match(before, new RegExp(`[\\s"'/]${site.name}\\s*=\\s*${site.quote}$`, "i"));
        assert.match(around(end, end + 1), site.quote === "" ? /^[\s>]$/ : new RegExp(`^${site.quote}$`));
        const raw = cut(start, end);
        assert.ok(site.quote === "" ? !/[\s>]/.test(raw) : !raw.includes(site.quote), raw);
        for (const place of site.places) {
          const text = site.text.slice(place.part.start, place.part.end);
          if (place.form.startsWith("css")) assert.ok(isToken(text), text);
          else assert.equal(place.text, text);
          found.push([place.code, raw, place.text]);
        }
      } else {
        for (const { code, part, text } of site.places) {
          const token = cut(start + part.start, start + part.end);
          assert.ok(isToken(token), token);
          assert.equal(site.text.slice(part.start, part.end), around(start + part.start, start + part.end));
          found.push([code, token, text]);
        }
      }
    }
    // The fallback's reading of the same page gives the same places, and no bytes.
    const decoded = readDecodedHtml(working.bytes, o);
    assert.ok(decoded.sites.every((site) => site.bytes === null));
    assert.deepEqual(placesOf(decoded).map(({ seq, code, text, fragment, rel }) => ({ seq, code, text, fragment, rel })), sites.flatMap((site) => site.places).map(({ seq, code, text, fragment, rel }) => ({ seq, code, text, fragment, rel })));
  }
  const extraction = extract(working.bytes, { as, ...o });
  assert.deepEqual(extraction.places.map(({ seq, code, text }) => [seq, code, text]), found.map(([code, , text], seq) => [seq, code, text]));
  assert.equal(extraction.charset, charset);
  return { charset, found, base: extraction.base };
}

function check(name: string, charset: string, expected: Expected[], header: string | null = null): void {
  const read = readFixture(name, header);
  assert.equal(read.charset, charset);
  assert.deepEqual(read.found, expected.map(([code, bytes, text = bytes]) => [code, bytes, text]));
}

describe("spans in hand-written fixtures", () => {
  test("malformed markup", () => {
    check("malformed.html", "utf-8", [
      [1, "copy.html"],
      [1, "one.html"],
      [1, "foo/"],
      [1, "c.html"],
      [1, "q.html"],
      [1, "UP.HTML"],
      [1, "a?x=1&copy=2&amp;y=3", "a?x=1&copy=2&y=3"],
      [1, "caf&eacute;.html", "café.html"],
      [1, "café.html"],
      [1, "line\r\nbreak.html", "line\nbreak.html"],
      [1, " spaced.html "],
      [20, "cell.png"],
      [1, "between-rows.html"],
      [20, "late.png"],
      [20, "image.png"],
      [1, "equals.html"],
      [1, "nul\0.html", "nul\ufffd.html"],
      [30, "url(open.png)", "open.png"],
      [30, 'background:url("single.png")', "single.png"],
      [30, "background:url(bare.png)", "bare.png"],
      [30, "background:url(&quot;entity.png&quot;)", "entity.png"],
    ]);
  });

  test("a base element", () => {
    check("base.html", "utf-8", [[1, "before.html"], [1, "a.html"], [1, "#frag"], [1, ""], [20, "../i.png"], [30, "background:url(#f)", "#f"]]);
    assert.equal(readFixture("base.html").base, "https://example.com/other/dir/");
  });

  test("a second body and a second html, whose attributes have no place in the bytes", () => {
    check("second-body.html", "utf-8", [[20, "first.png"], [20, "one.png"], [1, "a.html"], [1, "b.html"]]);
  });

  test("a byte order mark", () => {
    check("utf-8-bom.html", "utf-8", [
      [24, "tên.css"],
      [1, "caf&eacute;.html", "café.html"],
      [1, "café.html"],
      [30, "background:url(tên.png)", "tên.png"],
      [30, "url(é.png)", "é.png"],
    ]);
    check("utf-8-bom.css", "utf-8", [[31, '"tên.css"', "tên.css"], [30, "url(é.png)", "é.png"]]);
    // The parser must not see the mark: it would put it, and all of the head, into the body.
    const { document, shift } = readHtml(fixture("utf-8-bom.html"), { charset: "utf-8", url: URL_OF_PAGE });
    assert.equal(shift, 3);
    const html = document.childNodes.at(-1);
    const head = html && "childNodes" in html ? html.childNodes[0] : undefined;
    assert.equal(head && "childNodes" in head ? head.childNodes[0]?.nodeName : undefined, "link");
  });

  test("a stylesheet", () => {
    check("styles.css", "utf-8", [
      [31, '"a.css"', "a.css"],
      [31, "url(b.css)", "b.css"],
      [31, '"c.css"', "c.css"],
      [31, "'d.css'", "d.css"],
      [30, "url(in-document.png)", "in-document.png"],
      [30, "url(font.woff2)", "font.woff2"],
      [30, "'font.woff'", "font.woff"],
      [30, "url( spaced.png )", "spaced.png"],
      [30, "url(hack.png)", "hack.png"],
      [30, "url(custom.png)", "custom.png"],
      [30, "URL(\\61 bc.png)", "abc.png"],
      [30, "url(#f)", "#f"],
      [30, "url(data:,x)", "data:,x"],
      [30, '"one.png"', "one.png"],
      [30, '"two.png"', "two.png"],
      [30, "url(three.png)", "three.png"],
      [30, '"four.png"', "four.png"],
      [30, "'five.png'", "five.png"],
      [30, "url(a\\)b.png)", "a)b.png"],
      [30, "url(unclosed.png", "unclosed.png"],
    ]);
  });
});

describe("spans in every family of character sets", () => {
  for (const [charset, word] of Object.entries(WORDS)) {
    // A page cannot declare x-user-defined, only a header can.
    const header = charset === "x-user-defined" ? `text/html; charset=${charset}` : null;

    test(`a page in ${charset}`, () => {
      // The fixture is the page of make-fixtures.ts, so a damaged file does not pass.
      assert.equal(new TextDecoder(charset).decode(fixture(`${charset}.html`)), page(word, charset));
      const style = `font-family:'${word}';background:url('${word}.jpg')`;
      const list = `${word}.gif 1x, b.gif 2x`;
      check(
        `${charset}.html`,
        charset,
        [
          [24, `${word}.css`],
          [30, `"${word}.png"`, `${word}.png`],
          [30, "url(b.png)", "b.png"],
          [1, `${word}.html#${word}`],
          [1, `caf&eacute;-${word}.html`, `café-${word}.html`],
          [20, `${word}.gif`],
          [21, list, `${word}.gif`],
          [21, list, "b.gif"],
          [30, style, `${word}.jpg`],
        ],
        header,
      );
    });

    test(`a stylesheet in ${charset}`, () => {
      assert.equal(new TextDecoder(charset).decode(fixture(`${charset}.css`)), sheet(word, charset));
      check(`${charset}.css`, charset, [[31, `'${word}.css'`, `${word}.css`], [30, `"${word}.png"`, `${word}.png`], [30, "url(b.png)", "b.png"]], header);
    });
  }

  test("the words of the masked sets hold the bytes that masking is for", () => {
    for (const charset of ["shift_jis", "gbk", "gb18030"]) assert.match(fixture(`${charset}.css`).toString("latin1"), /[\x80-\xff]\\[\s\S]*[\x80-\xff]\}/, charset);
    assert.match(fixture("big5.css").toString("latin1"), /[\x80-\xff]\\/);
  });
});
