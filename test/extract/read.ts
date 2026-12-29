// What the tests of the extractor share: short ways to read a text, the bytes
// that a place says it stands in, and random documents.

import { readFileSync } from "node:fs";
import { type ReadOptions, readHtml } from "../../src/core/extract/html.ts";
import type { HtmlReading, LocatedPlace } from "../../src/core/extract/places.ts";

export const URL_OF_PAGE = "https://example.com/docs/page.html";
export const UTF8: ReadOptions = { charset: "utf-8", url: URL_OF_PAGE };

export const fixture = (name: string): Buffer => readFileSync(new URL(`fixtures/${name}`, import.meta.url));

export const read = (html: string, o: ReadOptions = UTF8): HtmlReading => readHtml(Buffer.from(html, "utf8"), o);

export const placesOf = (reading: HtmlReading): LocatedPlace[] => reading.sites.flatMap((site) => site.places);

/** `code text` for every place of a page, in order. */
export const list = (html: string): string[] => placesOf(read(html)).map((place) => `${place.code} ${place.text}`);

/** Numbers from 0 to 1 that are the same in every run. */
export function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    // mulberry32
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The troublesome parts that random documents are built from. */
export const PARTS = [
  '<a href="', "<a href='", "<a href=", '<img src="', '<img srcset="', '<div style="background:url(', "<style>", "</style>", "<script>", "</script>",
  "<!--", "-->", '">', "'>", ">", " ", "a.html", "b c.png", " 1x, ", "x.png 2x", ")", '"', "'", "&amp;", "&quot;", "&eacute;", "&", "=", "/", "<p>",
  "</a>", "<table>", '<td background="', '<base href="/b/">', '<meta http-equiv="refresh" content="1;url=', "é", "\u00a0", "\ufeff", "\r\n", "\r", "\0",
  "<svg>", '<image href="', "</svg>", "<template>", "</template>", "<noscript>", "<textarea>", "</textarea>", "<title>", 'integrity="x" ', "crossorigin ",
  '<link rel="stylesheet" href="', '<script src="', "\\", '@import "', "url(", "`", "<", "<![CDATA[", "]]>", '<body background="', '<html lang="x">',
  "<select>", "<option>", "<math>", '<mi xlink:href="', "<frameset>", '<frame src="', "<plaintext>", 'data-x="https://example.com/a.png', "#top", "href", "\u212a",
];

/** A random page, as bytes. Each part is one of `parts`, which may be bytes already. */
export function randomPage(random: () => number, parts: readonly (string | Buffer)[]): Buffer {
  const chosen: Buffer[] = [];
  const count = 2 + Math.floor(random() * 14);
  for (let i = 0; i < count; i++) {
    const part = parts[Math.floor(random() * parts.length)] ?? "";
    chosen.push(typeof part === "string" ? Buffer.from(part, "utf8") : part);
  }
  return Buffer.concat(chosen);
}
