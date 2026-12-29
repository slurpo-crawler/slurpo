// Properties 7 to 10 of docs/spec/localize.md, section 13, and that nothing
// throws. The random numbers are the same in every run.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type DefaultTreeAdapterTypes, defaultTreeAdapter, parse, parseFragment } from "parse5";
import { finderText } from "../../src/core/extract/charset.ts";
import { extract } from "../../src/core/extract/extract.ts";
import { type ReadOptions, readDecodedHtml, readHtml } from "../../src/core/extract/html.ts";
import { latin1 } from "../../src/core/extract/places.ts";
import { decodeAttributeText, elementsOf, nodesOf, parseHtml, valueSpan } from "../../src/core/extract/tree.ts";
import { PARTS, placesOf, randomNumbers, randomPage, URL_OF_PAGE, UTF8 } from "./read.ts";

type Element = DefaultTreeAdapterTypes.Element;

/** The invariants of one reading, checked on the bytes and without the code that made them. */
function checkReading(bytes: Buffer, o: ReadOptions): number {
  const shown = JSON.stringify(bytes.toString("latin1"));
  const reading = readHtml(bytes, o);
  const places = placesOf(reading);
  const text = latin1(bytes);
  let last = -1;
  for (const site of reading.sites) {
    assert.ok(site.bytes, shown);
    const { start, end } = site.bytes;
    assert.ok(start > last && end >= start, shown);
    last = end;
    if (site.in === "style") {
      assert.equal(site.text, text.slice(start, end), shown);
      continue;
    }
    if (site.quote !== "") assert.ok(text[start - 1] === site.quote && text[end] === site.quote, shown);
    // Reading the bytes of the span as an attribute of their own gives the text again.
    const decoded = new TextDecoder(o.charset, { ignoreBOM: true }).decode(bytes.subarray(start, end));
    assert.equal(decodeAttributeText(decoded), site.text, shown);
  }
  assert.deepEqual(places.map((place) => place.seq), places.map((_, i) => i), shown);
  assert.deepEqual(extract(bytes, { as: "html", ...o }), extract(bytes, { as: "html", ...o }), shown);
  // The fallback's reading.
  const seen = (all: typeof places): unknown => all.map(({ code, text, fragment, carriesUrl, form }) => [code, text, fragment, carriesUrl, form]);
  assert.deepEqual(seen(placesOf(readDecodedHtml(bytes, o))), seen(places), shown);
  return places.length;
}

// One case is left out on purpose, and these numbers do not meet it: in an SVG
// `style` element a reference such as `&quot;` can stand where it changes the
// tokens. The bytes are read without decoding it, the tree has it decoded.
test("7: the same places every time, and in the fallback's reading, on random broken pages", () => {
  const random = randomNumbers(7);
  let places = 0;
  for (let i = 0; i < 20000; i++) places += checkReading(randomPage(random, PARTS), UTF8);
  assert.ok(places > 3000, `only ${places} places`);
});

test("8: a copy shares the attribute list of its original", () => {
  const all = [...nodesOf(parseHtml('<p><a href="x">one<p>two</a>'))].filter((node): node is Element => defaultTreeAdapter.isElementNode(node) && node.tagName === "a");
  assert.equal(all.length, 2);
  assert.equal(all[0]?.attrs, all[1]?.attrs);
  assert.equal([...elementsOf(parseHtml('<p><a href="x">one<p>two</a>'))].filter((element) => element.tagName === "a").length, 1);
});

test("9: the text of a value is what the parser reads, for random ASCII values", () => {
  const random = randomNumbers(9);
  const pieces = ["&amp;", "&amp", "&copy", "&copy=", "&eacute;", "&#x41;", "&#65", "&#0;", "&#x80;", "&", ";", "=", "a", "1", " ", "\t", "\r\n", "\r", "\n", "<", ">", "`", "\\", "/", "'"];
  for (let i = 0; i < 5000; i++) {
    const raw = Array.from({ length: Math.floor(random() * 8) }, () => (random() < 0.2 ? String.fromCharCode(Math.floor(random() * 0x80)) : (pieces[Math.floor(random() * pieces.length)] ?? "")))
      .join("")
      .replaceAll('"', "");
    const [anchor] = parseFragment(`<a href="${raw}">`, { sourceCodeLocationInfo: true }).childNodes as Element[];
    assert.equal(decodeAttributeText(raw), anchor?.attrs[0]?.value, JSON.stringify(raw));
  }
});

describe("10: the same structure in every multi-byte character set", () => {
  const structure = (html: string): string[] =>
    [...nodesOf(parse(html))].map((node) => {
      const name = (text: string): string => (/[^\0-\x7f]/.test(text) ? "?" : text);
      return defaultTreeAdapter.isElementNode(node) ? `${name(node.tagName)} ${node.attrs.map((attribute) => name(attribute.name))}` : node.nodeName;
    });
  const syntax = [
    '<a href="', "<a href=", '">', ">", "</a>", "<p title='", "'>", " ", "x", "&amp;", "<!--", "-->", '<img src="', '<img srcset="', " 1x, ", "<style>", "</style>",
    "<script>", "</script>", "=", "/", '"', "'", "<b>", '<td background="', "url(", ")", '<p style="a:url(', "a.png",
  ];

  for (const charset of ["shift_jis", "big5", "gbk", "gb18030", "euc-kr", "euc-jp"]) {
    test(charset, () => {
      const decoder = new TextDecoder(charset);
      // Every two-byte character whose second byte is ASCII, and a sample of the others.
      const characters: Buffer[] = [];
      for (let first = 0x81; first <= 0xfe; first++) {
        for (let second = 0x30; second <= 0xfe; second += second < 0x80 ? 1 : 11) {
          const bytes = Buffer.from([first, second]);
          const text = decoder.decode(bytes);
          if ([...text].length === 1 && text !== "\ufffd") characters.push(bytes);
        }
      }
      assert.ok(characters.length > 500);
      const random = randomNumbers(10);
      let places = 0;
      for (let i = 0; i < 2000; i++) {
        const bytes = randomPage(random, random() < 0.5 ? syntax : [...syntax, ...Array.from({ length: syntax.length }, () => characters[Math.floor(random() * characters.length)] ?? "")]);
        assert.deepEqual(structure(latin1(bytes)), structure(decoder.decode(bytes)), bytes.toString("hex"));
        places += checkReading(bytes, { charset, url: URL_OF_PAGE });
        assert.equal(finderText(bytes, charset).length, bytes.length);
      }
      assert.ok(places > 300, `only ${places} places`);
    });
  }
});

test("nothing throws on random bytes, in any character set", () => {
  const random = randomNumbers(11);
  const noise = PARTS.map((part) => Buffer.from(part, "utf8"));
  for (const charset of ["utf-8", "windows-1252", "windows-1258", "shift_jis", "gb18030", "big5", "euc-kr", "euc-jp", "gbk"]) {
    for (let i = 0; i < 400; i++) {
      const bytes = randomPage(random, [...noise, ...Array.from({ length: 40 }, () => Buffer.from([0x80 + Math.floor(random() * 0x80), Math.floor(random() * 0x100)]))]);
      const o = { charset, url: URL_OF_PAGE };
      for (const site of readHtml(bytes, o).sites) assert.ok(site.bytes && site.bytes.end <= bytes.length);
      extract(bytes, { as: "css", ...o });
      readDecodedHtml(bytes, o);
    }
  }
});

test("finding a value in the text of an attribute", () => {
  const rows: [raw: string, value: string | "none" | "unlocatable", quote?: string][] = [
    ['href="a"', "a", '"'],
    ["href='a'", "a", "'"],
    ["href=a", "a", ""],
    ["href \n=\t\f\r a", "a", ""],
    ['href=""', "", '"'],
    ['href="a=b"', "a=b", '"'],
    ["href=a\"", 'a"', ""],
    ["href", "none"],
    ["href=", "none"],
    ["href= ", "none"],
    ["=x", "none"],
    ["=x=y", "y", ""],
    // The parser never gives these, and a value that is not found must not be cut.
    ['href="', "unlocatable"],
    ['href="a', "unlocatable"],
    ["href=\"a'", "unlocatable"],
  ];
  for (const [raw, value, quote] of rows) {
    const span = valueSpan(raw);
    if (typeof span === "string") assert.equal(span, value, raw);
    else assert.deepEqual([raw.slice(span.start, span.end), span.quote], [value, quote], raw);
  }
});
