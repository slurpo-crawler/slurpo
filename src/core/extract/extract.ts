// What the crawl engine calls: which files are documents, and what places one
// holds. docs/spec/localize.md, sections 2 to 6. The localizer reads the same
// document through `readHtml` and `readCss`, which also say where each place
// stands.

import { decoderOf, finderText, workingCharset } from "./charset.ts";
import { cssValue, findCssUrls } from "./css.ts";
import { cssPlace, type ReadOptions, readHtml } from "./html.ts";
import { bomLength, type CssReading, type Extraction, latin1, type Place } from "./places.ts";

export { detectCharset, workingBytes } from "./charset.ts";
export type { Extraction, Place, RobotsMeta } from "./places.ts";

/**
 * Raised in the same change as any of these: a row of a table in sections 4
 * and 5 of localize.md, a procedure of sections 3 to 6, the version of parse5
 * or css-tree, or NORMALISE_VERSION.
 */
export const EXTRACTOR_VERSION = 1;

/** The largest HTML or CSS answer that is kept, after `Content-Encoding` is undone: 32 MiB. */
export const MAX_DOCUMENT_BYTES = 33_554_432;

/**
 * The key stored with the links of a document. When it differs from the key of
 * today, the links are read again from the raw store. No setting changes what
 * the extractor reports yet, so it is the version alone.
 */
export function linksKey(): string {
  return String(EXTRACTOR_VERSION);
}

/** How a saved answer is read, by its media type in the usual spelling. Null for a direct file. */
export function documentKind(mediaType: string | null): "html" | "css" | null {
  if (mediaType === "text/html" || mediaType === "application/xhtml+xml") return "html";
  return mediaType === "text/css" ? "css" : null;
}

/** Reads a stylesheet from its working bytes. */
export function readCss(working: Uint8Array, o: ReadOptions): CssReading {
  const shift = bomLength(working);
  const bytes = working.subarray(shift);
  const charset = workingCharset(o.charset);
  const decoder = decoderOf(charset);
  const places = findCssUrls(finderText(bytes, charset)).map((url, seq) => {
    // Bytes first, escapes second.
    const token = decoder.decode(bytes.subarray(url.start, url.end));
    return { ...cssPlace(url, cssValue(token, url.form), { base: o.url, moved: false }), seq };
  });
  return { shift, text: latin1(bytes), places };
}

/**
 * Finds every place in a document. `working` is what `workingBytes` returned;
 * `charset` may be the stored one or the one `workingBytes` returned, and
 * comes back as given. Nothing of the parsed page is kept in the result.
 */
export function extract(working: Uint8Array, o: { as: "html" | "css"; charset: string; url: string }): Extraction {
  if (o.as === "css") return { charset: o.charset, base: o.url, places: readCss(working, o).places.map(plain), robots: [] };
  const { base, sites, robots } = readHtml(working, o);
  return { charset: o.charset, base, places: sites.flatMap((site) => site.places.map(plain)), robots };
}

function plain({ seq, kind, code, text, fragment, source, rel, carriesUrl }: Place): Place {
  return { seq, kind, code, text, fragment, source, rel, carriesUrl };
}
