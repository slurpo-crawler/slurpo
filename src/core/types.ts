// Types and code tables that more than one module of the crawl engine uses.
// See docs/spec/engine.md, section 1 ("Shared types"). The owners of the
// values are named beside each: "urls 7" is section 7 of
// docs/spec/urls-and-rules.md, "store" is state-store.md, "localize" is
// localize.md.
//
// This file imports nothing, and every module may import it.

/** What a place says about a URL: something a person would follow, or a file the page needs. urls 1. */
export type Kind = "page" | "needed";

/** The kind of a place in a document. A reference is never a reason to fetch. localize 6. */
export type PlaceKind = Kind | "reference";

/** Bits of `urls.kinds`. A URL can be allowed as a page, as a needed file, or as both. store 3. */
export const KIND_PAGE = 1;
export const KIND_NEEDED = 2;
/** The sitemap mark: a third bit, which no place in a page can give. urls 10. */
export const KIND_SITEMAP = 4;

/** How a discovery came about. urls 7. */
export type Source = "start" | "link" | "redirect" | "refresh" | "sitemap";

/** Why a text is not a URL that Slurpo can fetch. urls 2. */
export type Rejection = "bad-url" | "bad-scheme" | "credentials" | "too-long";

/** Kind codes, localize 6. Below 20: page. From 20: needed. A code is never renumbered or reused. */
export const CODE = {
  anchor: 1,
  frame: 2,
  form: 3,
  refresh: 4,
  relPage: 5,
  dataPage: 6,
  image: 20,
  imageCandidate: 21,
  media: 22,
  script: 23,
  stylesheet: 24,
  icon: 25,
  manifest: 26,
  preload: 27,
  embed: 28,
  svgRef: 29,
  cssUrl: 30,
  cssImport: 31,
  dataNeeded: 32,
} as const;

/** One of the numbers of `CODE`. A sitemap entry has the code 0, which is not among them. */
export type KindCode = (typeof CODE)[keyof typeof CODE];

/** The kind a kind code stands for: below 20 `page`, from 20 `needed`. localize 6. */
export function kindOfCode(code: number): Kind {
  return code < 20 ? "page" : "needed";
}

/** Bits of `links.flags`. store 4, localize 6. */
export const FLAG_NEEDED = 1;
export const FLAG_NOFOLLOW = 2;
export const FLAG_REFRESH = 4;
export const FLAG_SITEMAP = 8;

/** Bits of `urls.marks`: robots marks seen on a page. store 4, urls 9. */
export const MARK_NOINDEX = 1;
export const MARK_NOARCHIVE = 2;
export const MARK_NOFOLLOW = 4;
/** `nofollow` addressed to Slurpo by name. */
export const MARK_NOFOLLOW_SLURPO = 8;

/** Decision codes, urls 7. `gotFurther` in urls/decide.ts orders the blocked ones by their step in urls 4. */
export type DecisionCode =
  | "start"
  | "start-redirect"
  | "rule-include"
  | "in-scope"
  | "needed-file"
  | "sitemap-file"
  | Rejection
  | "repeated-segments"
  | "rule-exclude"
  | "rule-timeout"
  | "out-of-scope"
  | "nofollow"
  | "too-deep"
  | "needed-chain"
  | "redirect-limit"
  | "robots"
  | "max-files"
  | "host-closed";

/** Request codes, urls 7. */
export type RequestCode =
  | "saved"
  | "redirect"
  | "empty"
  | "sitemap-read"
  | "robots-tag"
  | "too-large"
  | "auth-required"
  | "http-error"
  | "bad-redirect"
  | "timeout"
  | "network-error"
  | "tls-error"
  | "host-closed";

/** Any value that survives `JSON.stringify` and `JSON.parse` unchanged. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
