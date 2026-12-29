// The types of the extractor: what it hands to the crawl engine, and the
// richer form it hands to the localizer. docs/spec/localize.md, sections 1
// and 6. No behaviour is here except the few text helpers that every file of
// this folder needs.

import type { DefaultTreeAdapterTypes, Token } from "parse5";
import type { KindCode, PlaceKind } from "../types.ts";

type Element = DefaultTreeAdapterTypes.Element;
type TextNode = DefaultTreeAdapterTypes.TextNode;

/** One spot in a document where the tables say a URL can stand. */
export interface Place {
  /** The sequence number: 0, 1, 2 and so on, in the order of the bytes. */
  seq: number;
  kind: PlaceKind;
  /** The kind code, or 0 for a reference. */
  code: KindCode | 0;
  /** The text of the place in real characters, as written: white space around it is still there. */
  text: string;
  /** "" or "#…", in plain ASCII. `normalise` drops the fragment, so it is kept here. */
  fragment: string;
  source: "link" | "refresh";
  /** The lower-case tokens of `rel`, for `a`, `area` and `form`. Empty for every other element. */
  rel: readonly string[];
  /** False for an empty text, and for a jump inside the page. Such a place still uses up a number. */
  carriesUrl: boolean;
}

/** One `meta` element named `robots` or `slurpo`. urls-and-rules.md, section 9, reads the words. */
export interface RobotsMeta {
  name: "robots" | "slurpo";
  content: string;
}

/** What the extractor reports for one document. */
export interface Extraction {
  /** The character set the caller gave. */
  charset: string;
  /** The URL that the texts are resolved against: the document's own, or the one `<base href>` names. */
  base: string;
  places: Place[];
  robots: RobotsMeta[];
}

// The rest of this file is for `src/core/localize/`.

/** A run of bytes or characters: from `start` up to and not including `end`. */
export interface Span {
  start: number;
  end: number;
}

/**
 * How a place is written.
 *
 * - `url`: a whole attribute value.
 * - `candidate`: the URL of one candidate of a `srcset` list.
 * - `refresh`: the URL in the `content` of a meta refresh.
 * - `css-bare`: a whole url-token, `url(a.png)`.
 * - `css-string`: a string token with its quotes, `"a.png"`.
 */
export type PlaceForm = "url" | "candidate" | "refresh" | "css-bare" | "css-string";

/** A place, and where it stands in the text of its site. */
export interface LocatedPlace extends Place {
  form: PlaceForm;
  /** Offsets in the `text` of the site that holds the place. */
  part: Span;
}

/** What every site has. */
interface SiteBase {
  /** The text the places were found in. */
  text: string;
  /** The places of this site, in order. Never empty. Their `seq` go up by one. */
  places: LocatedPlace[];
}

/**
 * An attribute with at least one place. Its value is always replaced whole:
 * build the new text from `text` and the `part` of each place, escape it for
 * `quote`, and write it over `bytes`.
 */
export interface AttributeSite extends SiteBase {
  in: "attribute";
  element: Element;
  /** The parser's own attribute object. A copy of the element shares it. */
  attribute: Token.Attribute;
  /** The name as the source has it, with its prefix: `xlink:href`. The key into `sourceCodeLocation.attrs`. */
  name: string;
  /** How the value is read. */
  form: "url" | "list" | "refresh" | "css";
  /** The quote around the value in the bytes; "" when it is unquoted, unlocatable or not read from bytes. */
  quote: '"' | "'" | "";
  /**
   * The value in the working bytes, without its quotes. Null when the value is
   * unlocatable, and in every site of `readDecodedHtml`.
   */
  bytes: Span | null;
}

/**
 * A text child of a `style` element with at least one place. `text` is its
 * bytes read as Latin-1, so a place stands in the working bytes at
 * `bytes.start + part.start`. (`readDecodedHtml` gives the text of the node
 * and no bytes.)
 */
export interface StyleSite extends SiteBase {
  in: "style";
  element: Element;
  node: TextNode;
  bytes: Span | null;
}

/** A place in a document that is a page. */
export type HtmlSite = AttributeSite | StyleSite;

/** The page as `readHtml` or `readDecodedHtml` read it. */
export interface HtmlReading {
  document: DefaultTreeAdapterTypes.Document;
  /** Add this to an offset of the tree to get an offset in the working bytes: 3 after a byte order mark, otherwise 0. */
  shift: number;
  base: string;
  /** In the order of their bytes, so their places are in the order of `seq`. */
  sites: HtmlSite[];
  robots: RobotsMeta[];
}

/**
 * A stylesheet as `readCss` read it. `text` is the bytes after a byte order
 * mark, read as Latin-1, so a place stands in the working bytes at
 * `shift + part.start`.
 */
export interface CssReading {
  shift: number;
  text: string;
  places: LocatedPlace[];
}

/** The white space of HTML and CSS: tab, line feed, form feed, carriage return and space. */
export function isWhiteSpace(char: string | undefined): boolean {
  return char === " " || char === "\n" || char === "\t" || char === "\r" || char === "\f";
}

/**
 * Lower-cases A to Z and nothing else, as HTML compares names.
 * `toLowerCase` also turns U+212A, the Kelvin sign, into a `k`.
 */
export function asciiLower(text: string): string {
  return /[A-Z]/.test(text) ? text.replace(/[A-Z]+/g, (run) => run.toLowerCase()) : text;
}

/** Splits at white space and lower-cases: the tokens of `rel`. */
export function tokensOf(text: string | undefined): string[] {
  return text === undefined ? [] : asciiLower(text).split(/[\t\n\f\r ]+/).filter((token) => token !== "");
}

/** Reads bytes as Latin-1: every byte is one character, so every offset in the result is a byte offset. */
export function latin1(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
}

/** 3 when the bytes start with a UTF-8 byte order mark, otherwise 0. */
export function bomLength(bytes: Uint8Array): 0 | 3 {
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
}
