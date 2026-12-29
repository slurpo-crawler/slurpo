// Finds every place in a page. docs/spec/localize.md, sections 4 to 6.
//
// The bytes are read as Latin-1, so every offset is a byte offset, and each
// value is decoded with the page's character set afterwards.

import { type DefaultTreeAdapterTypes, defaultTreeAdapter, html, type Token } from "parse5";
import { CODE, type KindCode, kindOfCode } from "../types.ts";
import { normalise, tidy } from "../urls/normalise.ts";
import { decoderOf, finderText, workingCharset } from "./charset.ts";
import { type CssUrl, cssValue, findCssUrls } from "./css.ts";
import { parseRefresh, parseSrcset } from "./lists.ts";
import {
  type AttributeSite,
  asciiLower,
  bomLength,
  type HtmlReading,
  type HtmlSite,
  latin1,
  type LocatedPlace,
  type PlaceForm,
  type RobotsMeta,
  type Span,
  tokensOf,
} from "./places.ts";
import { DATA_URL, dataUrlCode, hasRel, rowOf } from "./table.ts";
import {
  attributeOf,
  decodeAttributeText,
  decodeSvgStyleText,
  elementsOf,
  parseHtml,
  parserValue,
  sourceName,
  type ValueSpan,
  valueSpan,
} from "./tree.ts";

type Document = DefaultTreeAdapterTypes.Document;
type Element = DefaultTreeAdapterTypes.Element;
type TextNode = DefaultTreeAdapterTypes.TextNode;

/**
 * Where the texts of a tree come from: the bytes the tree was read from, or,
 * for a tree of real text, the tree itself.
 */
interface TextSource {
  shift: number;
  /** The text of a value. `span` is where it stands in the tree's source, or null when that is not known. */
  attribute(attribute: Token.Attribute, span: Span | null): string;
  /** A place in the working bytes, or null for a tree that was not read from them. */
  bytes(span: Span): Span | null;
  /** The text of a `style` element for the finder, for the site, and the value of a place in it. */
  style(element: Element, node: TextNode, span: Span): { finder: string; text: string; value(url: CssUrl): string };
}

/** What every place of one document needs to know. */
export interface Resolving {
  /** What a text is resolved against. */
  base: string;
  /** Whether a `<base href>` moved the base away from the document's own URL. */
  moved: boolean;
}

export interface ReadOptions {
  /** The character set as detected. For a converted document it may be the stored one or `utf-8`. */
  charset: string;
  /** The document's own URL, normalised. */
  url: string;
}

/** Reads a page from its working bytes. The places it gives are what `extract` reports. */
export function readHtml(working: Uint8Array, o: ReadOptions): HtmlReading {
  const shift = bomLength(working);
  const bytes = working.subarray(shift);
  const source = latin1(bytes);
  const charset = workingCharset(o.charset);
  const decoder = decoderOf(charset);
  /** Bytes first: decodes a run of bytes, unless the parser's reading of it is already right. */
  const decode = (span: Span, asRead: string): string => (isAscii(asRead) ? asRead : decoder.decode(bytes.subarray(span.start, span.end)));

  return readTree(parseHtml(source), source, o.url, {
    shift,
    attribute(attribute, span) {
      if (span === null) return attribute.value;
      const raw = source.slice(span.start, span.end);
      return isAscii(raw) ? attribute.value : decodeAttributeText(decode(span, raw));
    },
    bytes: (span) => ({ start: span.start + shift, end: span.end + shift }),
    style(element, _node, span) {
      const text = source.slice(span.start, span.end);
      // Only in SVG are there references in the text, and in a CDATA section not even there.
      const references = element.namespaceURI === html.NS.SVG && !text.includes("<![CDATA[");
      return {
        text,
        finder: finderText(bytes.subarray(span.start, span.end), charset),
        value(url) {
          const token = decode({ start: span.start + url.start, end: span.start + url.end }, text.slice(url.start, url.end));
          return cssValue(references ? decodeSvgStyleText(token) : token, url.form);
        },
      };
    },
  });
}

/**
 * Reads a page after decoding it, for the localizer's fallback: values come
 * from the tree, which holds real text, and no site has bytes. It gives the
 * same number of places with the same codes as `readHtml`.
 */
export function readDecodedHtml(working: Uint8Array, o: ReadOptions): HtmlReading {
  const source = decoderOf(workingCharset(o.charset)).decode(working.subarray(bomLength(working)));
  return readTree(parseHtml(source), source, o.url, {
    shift: 0,
    attribute: (attribute) => attribute.value,
    bytes: () => null,
    style: (_element, node) => ({
      text: node.value,
      finder: node.value,
      value: (url) => cssValue(node.value.slice(url.start, url.end), url.form),
    }),
  });
}

function readTree(document: Document, source: string, url: string, texts: TextSource): HtmlReading {
  const resolving = findBase(document, source, url, texts);
  const robots: RobotsMeta[] = [];
  const found: { at: number; site: HtmlSite }[] = [];

  for (const element of elementsOf(document)) {
    for (const attribute of element.attrs) {
      const row = rowOf(element, sourceName(attribute));
      if (row === null || (row === DATA_URL && !ABSOLUTE_URL.test(attribute.value))) continue;
      const located = locate(element, attribute, source);
      if (located === null) continue;
      const text = texts.attribute(attribute, located.value);
      const site: AttributeSite = {
        in: "attribute",
        element,
        attribute,
        name: sourceName(attribute),
        form: row === DATA_URL ? "url" : row.form,
        quote: "",
        bytes: null,
        text,
        places: [],
      };
      const code = row === DATA_URL ? absoluteUrlCode(text) : row.code;
      const bytes = located.value && texts.bytes(located.value);
      if (located.value !== null && bytes !== null) {
        site.quote = located.value.quote;
        site.bytes = bytes;
      }
      addPlaces(site, code, hasRel(element) ? tokensOf(textOf(element, "rel", source, texts)) : NO_REL, resolving);
      if (site.places.length > 0) found.push({ at: located.at, site });
    }
    if (element.namespaceURI !== html.NS.HTML && element.namespaceURI !== html.NS.SVG) continue;
    if (element.tagName === "style") {
      for (const node of element.childNodes) {
        if (!defaultTreeAdapter.isTextNode(node) || !node.sourceCodeLocation) continue;
        const span = { start: node.sourceCodeLocation.startOffset, end: node.sourceCodeLocation.endOffset };
        const { finder, text, value } = texts.style(element, node, span);
        const places = findCssUrls(finder).map((url) => cssPlace(url, value(url), resolving));
        if (places.length === 0) continue;
        found.push({ at: span.start, site: { in: "style", element, node, bytes: texts.bytes(span), text, places } });
      }
    } else if (element.tagName === "meta" && element.namespaceURI === html.NS.HTML) {
      const name = asciiLower(parserValue(element, "name") ?? "");
      if (name === "robots" || name === "slurpo") robots.push({ name, content: textOf(element, "content", source, texts) ?? "" });
    }
  }

  // The tree is not always in the order of the bytes: content between table rows moves before the table.
  found.sort((a, b) => a.at - b.at);
  const sites = found.map(({ site }) => site);
  let seq = 0;
  for (const site of sites) for (const place of site.places) place.seq = seq++;
  return { document, shift: texts.shift, base: resolving.base, sites, robots };
}

const NO_REL: readonly string[] = [];

/** A `data-*` value that is a place. The start is ASCII, so the parser's reading of it will do. */
const ABSOLUTE_URL = /^[\t\n\f\r ]*https?:\/\//i;

/**
 * Finds the value of an attribute in the source, and where it starts. Null
 * when the attribute has no value, or no place in the source: that happens to
 * attributes that a second `<html>` or `<body>` tag adds to the first.
 */
function locate(element: Element, attribute: Token.Attribute, source: string): { at: number; value: ValueSpan | null } | null {
  const location = element.sourceCodeLocation?.attrs?.[sourceName(attribute)];
  if (!location) return null;
  const at = location.startOffset;
  const span = valueSpan(source.slice(at, location.endOffset));
  if (span === "none") return null;
  if (span === "unlocatable") return { at, value: null };
  return { at: at + span.start, value: { start: at + span.start, end: at + span.end, quote: span.quote } };
}

/** The text of an attribute: "" when it has no value, undefined when the element has no such attribute. */
function textOf(element: Element, name: string, source: string, texts: TextSource): string | undefined {
  const attribute = attributeOf(element, name);
  if (attribute === undefined) return undefined;
  return texts.attribute(attribute, locate(element, attribute, source)?.value ?? null);
}

/**
 * The base of the page: the first `base` element with an `href`, if that
 * resolves to something other than a `data:` or `javascript:` URL. One inside
 * a `template` does not count, as in a browser.
 */
function findBase(document: Document, source: string, url: string, texts: TextSource): Resolving {
  for (const element of elementsOf(document, false)) {
    if (element.tagName !== "base" || element.namespaceURI !== html.NS.HTML) continue;
    const href = textOf(element, "href", source, texts);
    if (href === undefined) continue;
    const resolved = URL.parse(href, url);
    if (resolved === null || resolved.protocol === "data:" || resolved.protocol === "javascript:") break;
    return { base: resolved.href, moved: !sameUrl(resolved.href, url) };
  }
  return { base: url, moved: false };
}

function sameUrl(a: string, b: string): boolean {
  const [x, y] = [normalise(a), normalise(b)];
  return "url" in x && "url" in y && x.url === y.url;
}

/** The code of a `data-*` value that is an absolute URL. One that no URL can be made of counts as a page. */
function absoluteUrlCode(text: string): KindCode {
  const path = URL.parse(text)?.pathname;
  return path === undefined ? CODE.dataPage : dataUrlCode(tidy(path));
}

/** Adds the places that the text of a site holds. */
function addPlaces(site: AttributeSite, code: KindCode | 0, rel: readonly string[], resolving: Resolving): void {
  const { text, places } = site;
  const add = (part: Span, form: PlaceForm): void => {
    places.push(placeOf({ text: text.slice(part.start, part.end), code, form, part, rel }, resolving));
  };
  if (site.form === "url") add({ start: 0, end: text.length }, "url");
  else if (site.form === "list") for (const candidate of parseSrcset(text)) add(candidate, "candidate");
  else if (site.form === "refresh") {
    const part = parseRefresh(text);
    if (part !== null) add(part, "refresh");
  } else {
    for (const url of findCssUrls(text)) places.push(cssPlace(url, cssValue(text.slice(url.start, url.end), url.form), resolving));
  }
}

/** A place that the finder found. Its number is set later. */
export function cssPlace(url: CssUrl, text: string, resolving: Resolving): LocatedPlace {
  return placeOf({ text, code: url.code, form: url.form, part: { start: url.start, end: url.end }, rel: NO_REL }, resolving);
}

function placeOf(place: Pick<LocatedPlace, "text" | "code" | "form" | "part" | "rel">, { base, moved }: Resolving): LocatedPlace {
  const { text, code } = place;
  const first = firstOf(text);
  return {
    seq: 0,
    kind: code === 0 ? "reference" : kindOfCode(code),
    code,
    text,
    fragment: text.includes("#") ? (URL.parse(text, base)?.hash ?? "") : "",
    source: place.form === "refresh" ? "refresh" : "link",
    rel: place.rel,
    // An empty text is no URL, and a jump inside the page stays one unless the base moved.
    carriesUrl: first !== "" && (first !== "#" || moved),
    form: place.form,
    part: place.part,
  };
}

/** The first character after leading spaces and control characters, or "" when there is no other. */
function firstOf(text: string): string {
  let at = 0;
  while (at < text.length && text.charCodeAt(at) <= 0x20) at++;
  return text.charAt(at);
}

function isAscii(text: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the test is for the ASCII range.
  return !/[^\x00-\x7F]/.test(text);
}
