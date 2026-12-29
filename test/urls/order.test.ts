// Property 4 of docs/spec/urls-and-rules.md, section 15: for random link graphs
// every order of work gives the same set of URLs, the same positions and the
// same kinds. A URL that is not allowed keeps the same code and the same page,
// by the rule of section 7.
//
// `crawl` is the smallest model of the store and the crawl loop: it merges
// discoveries as state-store.md, section 5, says, keeps several fetch jobs in
// flight, and decides the links of a page again when its position changed.
// `settle` works out the same result without any queue, as a second opinion.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { SiteRule, SiteSettings } from "../../src/core/site.ts";
import type { Basis } from "../../src/core/store/api.ts";
import type { DecisionCode, Kind } from "../../src/core/types.ts";
import { type Decided, decide, gotFurther, type Parent } from "../../src/core/urls/decide.ts";
import { createRuleRunner, RULE_LIMITS, type RuleAnswer } from "../../src/core/urls/rules.ts";
import type { Anchor } from "../../src/core/urls/scope.ts";
import { siteWith } from "./sites.ts";

const GRAPHS = 1500;
const ORDERS = 7;
const URLS = 50;

/** Random numbers that are the same on every run. */
class Random {
  #state: number;
  constructor(seed: number) {
    this.#state = seed;
  }
  /** 0 to 1. */
  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  }
  below(n: number): number {
    return Math.floor(this.next() * n);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(items: readonly T[]): T {
    return items[this.below(items.length)] as T;
  }
}

type Link = { to: string; source: "link"; kind: Kind; nofollow: boolean } | { to: string; source: "refresh" };
type Page = { redirect: string } | { links: Link[]; nofollow: boolean };

interface World {
  site: SiteSettings;
  anchors: Anchor[];
  startChain: Map<string, string>;
  pages: Map<string, Page>;
  sitemap: string[];
  rules: Map<string, RuleAnswer>;
}

const RULES: SiteRule[] = [
  { action: "exclude", regex: "/private/" },
  { action: "include", prefix: "https://partner.example/" },
];

function makeWorld(random: Random): World {
  const urls = Array.from({ length: URLS }, (_, i) => {
    if (i < 2) return `https://example.com/${i === 0 ? "" : "second"}`;
    if (i % 7 === 6) return `https://cdn.example.net/${i}`;
    if (i % 11 === 10) return `https://partner.example/${i}`;
    if (i % 13 === 12) return `https://example.com/private/${i}`;
    if (i % 17 === 16) return `https://example.com/x/x/x/${i}`;
    return `https://example.com/${i}`;
  });
  // Some worlds are long chains, to reach the three limits.
  const long = random.chance(0.5);
  const redirects = random.pick(long ? [0.1, 0.5, 0.9] : [0.1, 0.3]);
  const needed = random.pick([0.2, 0.5, 0.9]);
  const pages = new Map<string, Page>();
  for (const [i, url] of urls.entries()) {
    const target = (): string => (long && random.chance(0.85) ? (urls[Math.min(URLS - 1, i + 1)] as string) : random.pick(urls));
    if (random.chance(redirects)) {
      pages.set(url, { redirect: target() });
      continue;
    }
    const links = Array.from({ length: 1 + random.below(4) }, (): Link => {
      if (random.chance(0.1)) return { to: target(), source: "refresh" };
      return { to: target(), source: "link", kind: random.chance(needed) ? "needed" : "page", nofollow: random.chance(0.1) };
    });
    pages.set(url, { links, nofollow: random.chance(0.05) });
  }

  const site = siteWith({
    startUrls: urls.slice(0, random.chance(0.3) ? 2 : 1),
    maxDepth: random.chance(0.3) ? null : random.below(6),
    scope: random.pick(["host", "host", "subdomains", "directory", "any", "rules-only"]),
    assets: random.pick(["anywhere", "anywhere", "in-scope"]),
    nofollow: random.pick(["obey", "ignore"]),
    rules: random.chance(0.7) ? RULES : [],
  });

  // The start chains, as the engine knows them after it has asked the start URLs.
  const startChain = new Map<string, string>();
  const anchors: Anchor[] = [];
  for (const start of site.startUrls) {
    anchors.push({ url: start, start });
    let url = start;
    for (let hops = 0; hops < 10; hops += 1) {
      const page = pages.get(url);
      if (page === undefined || !("redirect" in page) || startChain.has(page.redirect)) break;
      url = page.redirect;
      startChain.set(url, start);
    }
    anchors.push({ url, start });
  }

  const answers = createRuleRunner(site.rules, { ...RULE_LIMITS, batchMs: 60_000, aloneMs: 60_000 }).firstMatch(urls);
  return {
    site,
    anchors,
    startChain,
    pages,
    sitemap: random.chance(0.3) ? urls.filter(() => random.chance(0.1)) : [],
    rules: new Map(urls.map((url, i) => [url, answers[i] as RuleAnswer])),
  };
}

/** Every discovery that a URL's answer gives, decided with the position `basis`. */
function* discoveriesOf(world: World, url: string, basis: Basis): Generator<[to: string, decided: Decided]> {
  const { site, anchors, startChain, pages, rules } = world;
  const page = pages.get(url) as Page;
  const start = site.startUrls.includes(url) ? url : (startChain.get(url) ?? null);
  const parent: Parent = { basis, nofollowPage: "nofollow" in page && page.nofollow, chainStart: start };
  const ruleOf = (to: string): RuleAnswer => rules.get(to) as RuleAnswer;
  if ("redirect" in page) {
    const to = page.redirect;
    yield [to, decide({ url: to, kind: "page", source: "redirect", nofollowLink: false, rule: ruleOf(to) }, parent, site, anchors, startChain)];
    return;
  }
  for (const link of page.links) {
    const kind = link.source === "link" ? link.kind : "page";
    const nofollowLink = link.source === "link" && link.nofollow;
    yield [link.to, decide({ url: link.to, kind, source: link.source, nofollowLink, rule: ruleOf(link.to) }, parent, site, anchors, startChain)];
  }
}

/** The start URLs and the sitemap entries: what is found in no page. */
function* seeds(world: World): Generator<[to: string, decided: Decided]> {
  const { site, anchors, startChain, rules, sitemap } = world;
  for (const url of site.startUrls) yield [url, decide({ url, kind: "page", source: "start", nofollowLink: false, rule: 0 }, null, site, anchors, startChain)];
  for (const url of sitemap) {
    yield [url, decide({ url, kind: "sitemap-entry", source: "sitemap", nofollowLink: false, rule: rules.get(url) as RuleAnswer }, null, site, anchors, startChain)];
  }
}

interface Rows {
  allowed: Map<string, Basis>;
  /** The code a URL keeps while no discovery allows it, and the page that discovery was on ("" for none). */
  blocked: Map<string, { code: DecisionCode; via: string }>;
}
const noRows = (): Rows => ({ allowed: new Map(), blocked: new Map() });

/** Merges a discovery, found on the page `via`. True when a counter got smaller or a kind was added. */
function merge({ allowed, blocked }: Rows, url: string, decided: Decided, via: string): boolean {
  if (decided.decision.verdict !== "fetch") {
    const kept = blocked.get(url);
    const further = kept === undefined ? 1 : gotFurther(decided.code, kept.code);
    if (further === 1 || (further === 0 && kept !== undefined && via < kept.via)) blocked.set(url, { code: decided.code, via });
    return false;
  }
  const old = allowed.get(url);
  if (old === undefined) {
    allowed.set(url, { kinds: decided.kinds, depth: decided.depth, chain: decided.chain, hops: decided.hops });
    return true;
  }
  const merged: Basis = {
    kinds: old.kinds | decided.kinds,
    depth: Math.min(old.depth, decided.depth),
    chain: Math.min(old.chain, decided.chain),
    hops: Math.min(old.hops, decided.hops),
  };
  if (same(merged, old)) return false;
  allowed.set(url, merged);
  return true;
}

const same = (a: Basis, b: Basis): boolean => a.kinds === b.kinds && a.depth === b.depth && a.chain === b.chain && a.hops === b.hops;
function result({ allowed, blocked }: Rows): { allowed: string[]; blocked: string[] } {
  return {
    allowed: [...allowed].map((row) => JSON.stringify(row)).sort(),
    blocked: [...blocked].filter(([url]) => !allowed.has(url)).map((row) => JSON.stringify(row)).sort(),
  };
}

type Order = "first" | "last" | "any";

/** One crawl, with up to four jobs in flight. `order` says which waiting URL and which job is taken next. */
function crawl(world: World, order: Order, random: Random): ReturnType<typeof result> {
  const rows = noRows();
  const waiting: string[] = [];
  const redo: string[] = [];
  const answered = new Set<string>();
  const inFlight: { url: string; basis: Basis }[] = [];
  const take = <T>(list: T[]): T => list.splice(order === "first" ? 0 : order === "last" ? list.length - 1 : random.below(list.length), 1)[0] as T;

  const discover = ([url, decided]: [string, Decided], via: string): void => {
    const known = rows.allowed.has(url);
    if (!merge(rows, url, decided, via)) return;
    if (!known) waiting.push(url);
    else if (answered.has(url) && !redo.includes(url)) redo.push(url);
  };
  // The seeds come in any order too, and some only after the crawl has begun.
  const found = [...seeds(world)];
  if (order === "last") found.reverse();
  while (found.length > 0 || waiting.length > 0 || inFlight.length > 0 || redo.length > 0) {
    if (found.length > 0 && (waiting.length === 0 || random.chance(0.5))) {
      discover(take(found), "");
    } else if (redo.length > 0 && random.chance(0.7)) {
      const url = take(redo);
      for (const discovery of discoveriesOf(world, url, rows.allowed.get(url) as Basis)) discover(discovery, url);
    } else if (waiting.length > 0 && inFlight.length < 4) {
      // The links are decided with the position of this moment, which may be old when the job ends.
      const url = take(waiting);
      inFlight.push({ url, basis: rows.allowed.get(url) as Basis });
    } else if (inFlight.length > 0) {
      const { url, basis } = take(inFlight);
      assert.ok(!answered.has(url), "a URL is asked for once");
      answered.add(url);
      if (!same(basis, rows.allowed.get(url) as Basis)) redo.push(url);
      for (const discovery of discoveriesOf(world, url, basis)) discover(discovery, url);
    }
  }
  assert.deepEqual([...answered].sort(), [...rows.allowed.keys()].sort(), "every allowed URL is asked for");
  return result(rows);
}

/** The same without an order: every URL is looked at in rounds until a round changes nothing. */
function settle(world: World, codes: Set<DecisionCode>): ReturnType<typeof result> {
  const rows = noRows();
  for (const [url, decided] of seeds(world)) merge(rows, url, decided, "");
  for (let changed = true; changed; ) {
    changed = false;
    for (const [from, basis] of [...rows.allowed]) {
      for (const [url, decided] of discoveriesOf(world, from, basis)) {
        codes.add(decided.code);
        if (merge(rows, url, decided, from)) changed = true;
      }
    }
  }
  return result(rows);
}

test(`${GRAPHS} random link graphs of ${URLS} URLs, each in ${ORDERS} orders, give one result each`, () => {
  const codes = new Set<DecisionCode>();
  let allowed = 0;
  let blocked = 0;
  for (let graph = 0; graph < GRAPHS; graph += 1) {
    const world = makeWorld(new Random(graph));
    const expected = settle(world, codes);
    allowed += expected.allowed.length;
    blocked += expected.blocked.length;
    for (let i = 0; i < ORDERS; i += 1) {
      const order: Order = i === 0 ? "first" : i === 1 ? "last" : "any";
      assert.deepEqual(crawl(world, order, new Random(graph * 100 + i)), expected, `graph ${graph}, order ${i} (${order})`);
    }
  }
  // The graphs are not trivial, and between them they reach every step of the decision order.
  assert.ok(allowed / GRAPHS > 10, `${allowed / GRAPHS} URLs allowed per graph`);
  assert.ok(blocked / GRAPHS > 2, `${blocked / GRAPHS} URLs blocked per graph`);
  for (const code of ["start", "start-redirect", "rule-include", "in-scope", "needed-file", "repeated-segments", "rule-exclude", "out-of-scope", "nofollow", "too-deep", "needed-chain", "redirect-limit"] as const) {
    assert.ok(codes.has(code), `no graph has a discovery with the code ${code}`);
  }
});
