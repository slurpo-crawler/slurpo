// The table of places in HTML, and the two smaller tables it refers to.
// docs/spec/localize.md, section 4. A change to any row raises
// EXTRACTOR_VERSION.

import { type DefaultTreeAdapterTypes, html } from "parse5";
import { CODE, type KindCode } from "../types.ts";
import { asciiLower, tokensOf } from "./places.ts";
import { parserValue } from "./tree.ts";

type Element = DefaultTreeAdapterTypes.Element;

/** What an attribute holds. The code 0 is a reference. */
export interface Row {
  form: "url" | "list" | "refresh" | "css";
  code: KindCode | 0;
}

/** A `data-*` attribute that is a place only when its value is an absolute URL, whose path then gives the code. */
export const DATA_URL = "data-url";

type Cell = Row | ((element: Element) => Row | null);

const url = (code: KindCode | 0): Row => ({ form: "url", code });
const REFERENCE = url(0);
const IMAGE = url(CODE.image);
const MEDIA = url(CODE.media);
const CANDIDATES: Row = { form: "list", code: CODE.imageCandidate };
const REFRESH: Row = { form: "refresh", code: CODE.refresh };
/** The finder gives each place its own code, 30 or 31. */
const STYLE: Row = { form: "css", code: CODE.cssUrl };

const PAGE_RELS = new Set(["next", "prev", "previous"]);
const ICON_RELS = new Set(["icon", "apple-touch-icon", "apple-touch-icon-precomposed", "mask-icon"]);
const HINT_RELS = new Set(["dns-prefetch", "preconnect"]);

/** The `href` of a `link` element, by its `rel`. The first row that matches counts. */
function linkHref(element: Element): Row | null {
  const rel = tokensOf(parserValue(element, "rel"));
  if (rel.includes("stylesheet")) return url(CODE.stylesheet);
  if (rel.some((token) => ICON_RELS.has(token))) return url(CODE.icon);
  if (rel.includes("manifest")) return url(CODE.manifest);
  if (rel.includes("preload") || rel.includes("modulepreload")) return url(CODE.preload);
  if (rel.some((token) => PAGE_RELS.has(token))) return url(CODE.relPage);
  if (rel.length > 0 && rel.every((token) => HINT_RELS.has(token))) return null;
  return REFERENCE;
}

/** Asking a POST endpoint with GET is wrong, so only the action of a GET form is a link. */
function formAction(element: Element): Row {
  const method = parserValue(element, "method");
  return method === undefined || asciiLower(method) === "get" ? url(CODE.form) : REFERENCE;
}

const row = (...cells: [attribute: string, cell: Cell][]): Map<string, Cell> => new Map(cells);
const ANCHOR = row(["href", url(CODE.anchor)]);
const FRAME = row(["src", url(CODE.frame)], ["data-src", url(CODE.frame)]);
const PLAYER = row(["src", MEDIA]);
const BACKGROUND = row(["background", IMAGE]);

const HTML_ROWS = new Map<string, Map<string, Cell>>([
  ["a", ANCHOR],
  ["area", ANCHOR],
  ["iframe", FRAME],
  ["frame", FRAME],
  ["form", row(["action", formAction])],
  ["meta", row(["content", (element) => (asciiLower(parserValue(element, "http-equiv") ?? "") === "refresh" ? REFRESH : null)])],
  ["link", row(["href", linkHref], ["imagesrcset", (element) => (tokensOf(parserValue(element, "rel")).includes("preload") ? CANDIDATES : null)])],
  ["img", row(["src", IMAGE], ["srcset", CANDIDATES])],
  ["source", row(["src", MEDIA], ["srcset", CANDIDATES])],
  ["input", row(["src", (element) => (asciiLower(parserValue(element, "type") ?? "") === "image" ? IMAGE : null)], ["formaction", REFERENCE])],
  ["button", row(["formaction", REFERENCE])],
  ["video", row(["src", MEDIA], ["poster", IMAGE])],
  ["audio", PLAYER],
  ["track", PLAYER],
  ["script", row(["src", url(CODE.script)])],
  ["embed", row(["src", url(CODE.embed)])],
  ["object", row(["data", url(CODE.embed)])],
  ...["body", "table", "thead", "tbody", "tfoot", "tr", "td", "th"].map((name): [string, Map<string, Cell>] => [name, BACKGROUND]),
]);

const SVG_CODES = new Map<string, KindCode>([
  ["a", CODE.anchor],
  ["image", CODE.image],
  ["script", CODE.script],
]);

function isFrame(element: Element): boolean {
  return element.namespaceURI === html.NS.HTML && (element.tagName === "iframe" || element.tagName === "frame");
}

/**
 * The row of the table for one attribute of one element, `DATA_URL` for a
 * `data-*` attribute without a row of its own, or null when it is not a place.
 * The name is the one the source has, with its prefix.
 */
export function rowOf(element: Element, name: string): Row | typeof DATA_URL | null {
  if (element.namespaceURI === html.NS.SVG) {
    if (name === "href" || name === "xlink:href") return url(SVG_CODES.get(element.tagName) ?? CODE.svgRef);
  } else if (element.namespaceURI === html.NS.HTML) {
    const cell = HTML_ROWS.get(element.tagName)?.get(name);
    if (cell !== undefined) return typeof cell === "function" ? cell(element) : cell;
  } else {
    return null;
  }
  if (name === "style") return STYLE;
  if (!name.startsWith("data-")) return null;
  if (name === "data-srcset") return CANDIDATES;
  // A frame's `data-src` was found above. Its `data-image` is an attribute like any other.
  if ((name === "data-src" || name === "data-image") && !isFrame(element)) return IMAGE;
  return DATA_URL;
}

/** Whether the element's `rel` is reported with its place. */
export function hasRel(element: Element): boolean {
  const name = element.tagName;
  return name === "a" || (element.namespaceURI === html.NS.HTML && (name === "area" || name === "form"));
}

const NEEDED_FILE = /\.(?:png|jpg|jpeg|gif|webp|avif|svg|bmp|ico|mp4|m4v|webm|ogv|ogg|oga|mp3|m4a|wav|flac|woff|woff2|ttf|otf|eot|css|js|mjs)$/i;

/** The code of an absolute URL in a `data-*` attribute, by how its path ends. */
export function dataUrlCode(path: string): KindCode {
  return NEEDED_FILE.test(path) ? CODE.dataNeeded : CODE.dataPage;
}
