// Decides one discovery: steps 2 to 9 of the decision order, with the position
// of the URL. See docs/spec/urls-and-rules.md, sections 3, 4 and 7.
//
// A discovery is decided, not a URL. The answer depends on the discovery, the
// position and kinds of the file it is in, and the settings, and on nothing
// that happened before. A smaller position or one more kind never turns an
// allow into a block. These two things make the set of fetched URLs
// independent of the order of the crawl, so a change here must keep both.

import { createHash } from "node:crypto";
import type { SiteSettings } from "../site.ts";
import type { Basis, Decision, Json } from "../store/api.ts";
import {
  type DecisionCode,
  type JsonValue,
  KIND_NEEDED,
  KIND_PAGE,
  type Kind,
  MARK_NOFOLLOW,
  MARK_NOFOLLOW_SLURPO,
  type Source,
} from "../types.ts";
import { splitUrl, URLS_VERSION } from "./normalise.ts";
import { type RuleAnswer, ruleText } from "./rules.ts";
import { type Anchor, inScope } from "./scope.ts";

/** Needed files in a row. Without a limit, stylesheets that import each other would never end. */
export const MAX_CHAIN = 10;
/** Redirects in a row. The eleventh is blocked. */
export const MAX_HOPS = 10;

export interface Found {
  /** Normalised. */
  url: string;
  /** Not read for the target of a redirect, which takes the kinds of the redirecting URL. */
  kind: Kind | "sitemap-entry";
  source: Source;
  /** `rel="nofollow"` on the link. */
  nofollowLink: boolean;
  /** From the row of the URL, or from the rule runner. */
  rule: RuleAnswer;
}

/** The file the discovery was made in, or the URL that redirects. */
export interface Parent {
  basis: Basis;
  /** The page as a whole says nofollow, and the `robots` setting heeds it: `pageSaysNofollow`. */
  nofollowPage: boolean;
  /** The start URL whose start chain the parent is on, or null. */
  chainStart: string | null;
}

export interface Decided {
  decision: Decision;
  code: DecisionCode;
  /** The kinds the URL is allowed as; for a block, the kinds it was found as. */
  kinds: number;
  depth: number;
  chain: number;
  hops: number;
}

/** The kinds and the position a discovery gives its URL. The table in section 3. */
function placeOf(found: Found, parent: Parent | null): Basis {
  if (found.source === "start") return { kinds: KIND_PAGE, depth: 0, chain: 0, hops: 0 };
  // As if a start page linked to it, whatever the position of the sitemap file.
  if (found.source === "sitemap") return { kinds: KIND_PAGE, depth: 1, chain: 0, hops: 0 };
  if (parent === null) throw new TypeError(`A discovery with the source ${found.source} needs the file it was found in: ${found.url}`);
  const { kinds, depth, chain, hops } = parent.basis;
  if (found.source === "redirect") {
    const passed = kinds & (KIND_PAGE | KIND_NEEDED);
    if (passed === 0) throw new TypeError(`The URL that redirects to ${found.url} has no kind`);
    return { kinds: passed, depth, chain, hops: hops + 1 };
  }
  if (found.source === "refresh") return { kinds: KIND_PAGE, depth, chain, hops: hops + 1 };
  if (found.kind === "needed") return { kinds: KIND_NEEDED, depth, chain: chain + 1, hops: 0 };
  return { kinds: KIND_PAGE, depth: depth + 1, chain: 0, hops: 0 };
}

/**
 * Steps 2 to 9 of section 4. Never waits.
 *
 * `startChain` holds every URL of the start chains, with the start URL each
 * came from. The start URLs themselves may be in it or not. The start URL is
 * the detail of `start-redirect`.
 */
export function decide(found: Found, parent: Parent | null, s: SiteSettings, anchors: readonly Anchor[], startChain: ReadonlyMap<string, string>): Decided {
  const place = placeOf(found, parent);

  const answer = (verdict: Decision["verdict"], code: DecisionCode, detail?: JsonValue, kinds = place.kinds): Decided => {
    const kept: { detail?: Json } = detail === undefined ? {} : { detail: JSON.stringify(detail) };
    return { decision: { verdict, reason: code, ...kept }, code, ...place, kinds };
  };
  const overHops = () => (place.hops > MAX_HOPS ? answer("skipped", "redirect-limit", place.hops) : null);

  // Step 2. A meta refresh on a start chain gives its target no privilege.
  if (found.source === "start" || s.startUrls.includes(found.url)) return answer("fetch", "start");
  const start = startChain.get(found.url) ?? (found.source === "redirect" ? parent?.chainStart : null) ?? null;
  if (start !== null) return overHops() ?? answer("fetch", "start-redirect", start);

  // Step 3.
  const segment = repeatedSegment(found.url);
  if (segment !== null) return answer("skipped", "repeated-segments", segment);

  // Steps 4 to 7. `kinds` keeps those the URL is allowed as.
  let code: DecisionCode;
  let kinds = place.kinds;
  if (typeof found.rule === "object") return answer("blocked", "rule-timeout", ruleDetail(s, found.rule.timeout));
  if (found.rule > 0) {
    const detail = ruleDetail(s, found.rule);
    if (s.rules[found.rule - 1]?.action === "exclude") return answer("blocked", "rule-exclude", detail);
    code = "rule-include";
  } else if (inScope(found.url, s.scope, anchors)) {
    code = "in-scope";
  } else if ((kinds & KIND_NEEDED) !== 0 && s.assets === "anywhere") {
    code = "needed-file";
    kinds = KIND_NEEDED;
  } else {
    return answer("blocked", "out-of-scope");
  }

  // Step 8. It is about page links in a page, not about redirects and sitemap entries.
  if (kinds === KIND_PAGE && (found.source === "link" || found.source === "refresh")) {
    if (found.nofollowLink && s.nofollow === "obey") return answer("blocked", "nofollow", "link");
    if (parent?.nofollowPage) return answer("blocked", "nofollow", "page");
  }

  // Step 9.
  if (s.maxDepth !== null && place.depth > s.maxDepth) return answer("skipped", "too-deep", place.depth);
  if (place.chain > MAX_CHAIN) return answer("skipped", "needed-chain", place.chain);
  return overHops() ?? answer("fetch", code, code === "rule-include" ? ruleDetail(s, found.rule) : undefined, kinds);
}

/** The detail of the rule codes: the number of the rule and its text. */
function ruleDetail(s: SiteSettings, number: number): JsonValue {
  const rule = s.rules[number - 1];
  if (rule === undefined) throw new RangeError(`There is no rule ${number}; the site has ${s.rules.length}`);
  return { rule: number, text: ruleText(rule) };
}

/**
 * Step 3: the first segment of the path that comes a third time, or null. An
 * empty segment counts, except the last one after a trailing slash, so the
 * answer can be the empty string.
 */
export function repeatedSegment(url: string): string | null {
  const segments = splitUrl(url).path.split("/").slice(1);
  if (segments.at(-1) === "") segments.pop();
  const seen = new Map<string, number>();
  for (const segment of segments) {
    const count = (seen.get(segment) ?? 0) + 1;
    if (count === 3) return segment;
    seen.set(segment, count);
  }
  return null;
}

/**
 * Whether the marks of a page block its page links (section 9). `nofollow` for
 * every robot has no effect under `robots: ignore`; `nofollow` for Slurpo by
 * name is obeyed in every mode.
 */
export function pageSaysNofollow(marks: number, robots: SiteSettings["robots"]): boolean {
  return (marks & MARK_NOFOLLOW_SLURPO) !== 0 || ((marks & MARK_NOFOLLOW) !== 0 && robots !== "ignore");
}

/** How far a discovery got: the step of section 4 that its code comes from. An allowed one got through them all. */
const STEP: Record<DecisionCode, number> = {
  "bad-url": 1,
  "bad-scheme": 1,
  credentials: 1,
  "too-long": 1,
  "repeated-segments": 3,
  "rule-exclude": 4,
  "rule-timeout": 4,
  "out-of-scope": 7,
  nofollow: 8,
  "too-deep": 9,
  "needed-chain": 9,
  "redirect-limit": 9,
  robots: 10,
  "host-closed": 10,
  "max-files": 11,
  start: 12,
  "start-redirect": 12,
  "rule-include": 12,
  "in-scope": 12,
  "needed-file": 12,
  "sitemap-file": 12,
};

/**
 * Compares two codes by how far the discovery got: 1 when `newCode` got
 * further, 0 when both ended at the same step, -1 when `oldCode` did. A blocked
 * URL keeps the code that got furthest, and between equals the one whose page
 * has the first URL (section 7).
 */
export function gotFurther(newCode: DecisionCode, oldCode: DecisionCode): -1 | 0 | 1 {
  return Math.sign(STEP[newCode] - STEP[oldCode]) as -1 | 0 | 1;
}

/** The first product name of a user agent, as `robots.txt` compares it (section 9). */
function productToken(userAgent: string): string {
  return (/^[A-Za-z_-]*/.exec(userAgent)?.[0] ?? "").toLowerCase();
}

/**
 * The fingerprint of everything a decision depends on (section 4): 16 hex
 * characters. Start URLs and anchors are sets, so their order does not count.
 * The order of the rules does.
 */
export function fingerprint(s: SiteSettings, anchors: readonly Anchor[]): string {
  // The keys stand in sorted order here and in each rule.
  const values = {
    anchors: [...new Set(anchors.map((anchor) => anchor.url))].sort(),
    assets: s.assets,
    max_depth: s.maxDepth,
    nofollow: s.nofollow,
    robots: s.robots,
    rules: s.rules.map(({ action, prefix, regex }) => ({ action, prefix, regex })),
    scope: s.scope,
    start_urls: [...new Set(s.startUrls)].sort(),
    urls_version: URLS_VERSION,
    user_agent_token: productToken(s.userAgent),
  };
  return createHash("sha256").update(JSON.stringify(values)).digest("hex").slice(0, 16);
}

/**
 * The text of a discovery that does not normalise, as a report may show it
 * (section 7): cut to 200 characters, with a user name and password replaced by
 * `***`. They are replaced whatever the code is, because a URL can carry a
 * password and be refused for something else.
 */
export function rejectedText(text: string): string {
  // The same characters that `normalise` removes, so nothing hides a user name from the next step.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the URL standard strips C0 controls and spaces at both ends.
  const trimmed = text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, "");
  return trimmed
    .replace(/^(https?:[/\\]*|(?:[a-z][a-z0-9+.-]*:)?[/\\]{2,})[^/\\?#]*@/i, "$1***@")
    .slice(0, 200)
    .toWellFormed();
}
