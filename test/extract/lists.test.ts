// The steps of `srcset` and of the meta refresh. docs/spec/localize.md, section 4.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseRefresh, parseSrcset } from "../../src/core/extract/lists.ts";

const srcset = (value: string): string[] => parseSrcset(value).map(({ start, end }) => value.slice(start, end));
const refresh = (value: string): string | null => {
  const span = parseRefresh(value);
  return span && value.slice(span.start, span.end);
};

test("srcset lists", () => {
  const rows: [value: string, ...urls: string[]][] = [
    [""],
    [" , ,\n"],
    ["a.png", "a.png"],
    // Step 1: white space and commas before a candidate.
    [" ,, a.png 1x", "a.png"],
    // Step 2: a comma inside a URL belongs to it.
    ["/w_300,h_200/a.jpg 300w, x.jpg", "/w_300,h_200/a.jpg", "x.jpg"],
    ["a.png,b.png 2x", "a.png,b.png"],
    ["data:image/png;base64,AAAA 1x, b.png 2x", "data:image/png;base64,AAAA", "b.png"],
    // Step 3: commas at the end of a URL end the candidate.
    ["a.png, b.png,,, c.png", "a.png", "b.png", "c.png"],
    ["a.png,", "a.png"],
    // Step 4: descriptors run to a comma that is not in parentheses, and parentheses do not nest.
    ["a.png 1x,b.png 2x", "a.png", "b.png"],
    ["a.png\n1x\t,\r\n b.png\f2x , ", "a.png", "b.png"],
    ["a.png (x, y) 1x, b.png", "a.png", "b.png"],
    ["a.png ((x), b.png 2x", "a.png", "b.png"],
    ["a.png ), b.png", "a.png", "b.png"],
    ["a.png (never closed, b.png", "a.png"],
    // A candidate that a browser drops is still reported.
    ["a.png nonsense, b.png -1w", "a.png", "b.png"],
    // Only ASCII white space ends a URL.
    ["a\u00a0b.png 1x", "a\u00a0b.png"],
  ];
  for (const [value, ...urls] of rows) assert.deepEqual(srcset(value), urls, JSON.stringify(value));
});

describe("meta refresh", () => {
  test("each step", () => {
    const rows: [value: string, url: string | null][] = [
      // 1. The time.
      ["", null],
      ["url=a.html", null],
      ["-1;a.html", null],
      [" \t0;a.html", "a.html"],
      [".5 a.html", "a.html"],
      // 2. Digits and dots, and nothing after them.
      ["5", null],
      ["5.5.5", null],
      ["1.5;a.html", "a.html"],
      // 3. What must follow.
      ["5x;url=a.html", null],
      ["0,a.html", "a.html"],
      ["0 a.html", "a.html"],
      // 4. One semicolon or comma, with white space around it.
      ["0 ; a.html", "a.html"],
      ["0;;a.html", ";a.html"],
      ["0; ", null],
      ["0;", null],
      // 5. `url=` in any case.
      ["0;url=a.html", "a.html"],
      ["5;URL = a.html", "a.html"],
      ["0;url", "url"],
      ["0;url.html", "url.html"],
      ["0;urls=a", "urls=a"],
      ["0;url=url=a", "url=a"],
      ["0;url=", null],
      // 6. Quotes.
      ["5;URL='x.html'", "x.html"],
      ['0;url="a b.html" rest', "a b.html"],
      ["0;url='a.html", "a.html"],
      ["0; 'a.html'", "a.html"],
      ["0;url=''", null],
      ["0;url=\"a'b\"", "a'b"],
      ["0;url=a.html  ", "a.html  "],
    ];
    for (const [value, url] of rows) assert.equal(refresh(value), url, JSON.stringify(value));
  });
});
