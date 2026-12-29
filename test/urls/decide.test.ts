// Checks src/core/urls/decide.ts against docs/spec/urls-and-rules.md, sections
// 3, 4 and 7. That the result does not depend on the order is in order.test.ts.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SiteRule, SiteSettings } from "../../src/core/site.ts";
import type { Basis } from "../../src/core/store/api.ts";
import { type DecisionCode, KIND_NEEDED, KIND_PAGE, KIND_SITEMAP, type Kind, MARK_NOARCHIVE, MARK_NOFOLLOW, MARK_NOFOLLOW_SLURPO, MARK_NOINDEX } from "../../src/core/types.ts";
import { type Decided, decide, type Found, fingerprint, gotFurther, MAX_CHAIN, MAX_HOPS, type Parent, pageSaysNofollow, rejectedText, repeatedSegment } from "../../src/core/urls/decide.ts";
import { normalise } from "../../src/core/urls/normalise.ts";
import { createRuleRunner, RULE_LIMITS } from "../../src/core/urls/rules.ts";
import type { Anchor } from "../../src/core/urls/scope.ts";
import { siteWith } from "./sites.ts";
import { code, specSection, specTable } from "./spec-tables.ts";

const START = "https://example.com/";
const NO_CHAIN: ReadonlyMap<string, string> = new Map();
const anchorsOf = (s: SiteSettings): Anchor[] => s.startUrls.map((url) => ({ url, start: url }));
const link = (url: string, changes: Partial<Found> = {}): Found => ({ url, kind: "page", source: "link", nofollowLink: false, rule: 0, ...changes });
const parent = (basis: Partial<Basis> = {}, changes: Partial<Parent> = {}): Parent => ({
  basis: { kinds: KIND_PAGE, depth: 0, chain: 0, hops: 0, ...basis },
  nofollowPage: false,
  chainStart: null,
  ...changes,
});
const run = (found: Found, from: Parent | null = parent(), s = siteWith(), chain = NO_CHAIN): Decided => decide(found, from, s, anchorsOf(s), chain);
const place = ({ kinds, depth, chain, hops }: Decided): Basis => ({ kinds, depth, chain, hops });
const detail = (decided: Decided): unknown => (decided.decision.detail === undefined ? undefined : JSON.parse(decided.decision.detail));

describe("decide", () => {
  test("every row of the decision table in the specification", () => {
    const settings = specSection("### Decision table").split("\n").find((line) => line.startsWith("Settings:")) ?? "";
    const rules = [...settings.matchAll(/\d\. (include|exclude) (prefix|regex) `([^`]+)`/g)].map((match) => ({ action: match[1], [match[2] as string]: match[3] }) as SiteRule);
    assert.equal(rules.length, 3);
    const startUrl = /start URL `([^`]+)`/.exec(settings)?.[1] as string;
    const maxDepth = Number(/`max_depth: (\d+)`/.exec(settings)?.[1]);
    const runner = createRuleRunner(rules, { ...RULE_LIMITS, batchMs: 60_000, aloneMs: 60_000 });

    const rows = specTable("### Decision table", ["#", "URL", "Kind", "Depth", "Changed setting", "Code", "Why"]);
    assert.equal(rows.length, 17);
    for (const [index, row] of rows.entries()) {
      assert.equal(Number(row["#"]), index + 1, "the rows are numbered in order");
      const changed = row["Changed setting"] === "–" ? {} : Object.fromEntries([code(row["Changed setting"]).split(": ")]);
      const s = siteWith({ startUrls: [startUrl], maxDepth, rules, ...changed });
      const result = normalise(code(row.URL));
      assert.ok("url" in result);
      const [kind, nofollow] = (row.Kind as string).split(", ");
      const depth = Number(row.Depth);
      const found = link(result.url, { kind: kind as Kind, nofollowLink: nofollow === "`nofollow`", rule: runner.firstMatch([result.url])[0] ?? 0 });
      // The table gives the depth of the URL. A page link adds one to that of its page.
      const decided = run(found, parent({ depth: kind === "page" ? depth - 1 : depth }), s);
      assert.equal(decided.code, code(row.Code), `row ${index + 1}: ${row.Why}`);
      assert.equal(decided.depth, depth, `row ${index + 1}`);
      assert.equal(decided.decision.reason, decided.code);
    }
  });

  test("the position of each kind of discovery", () => {
    const from = parent({ kinds: KIND_PAGE | KIND_NEEDED, depth: 2, chain: 3, hops: 4 });
    const rows: [Partial<Found>, Basis][] = [
      [{}, { kinds: KIND_PAGE, depth: 3, chain: 0, hops: 0 }],
      [{ kind: "needed" }, { kinds: KIND_NEEDED, depth: 2, chain: 4, hops: 0 }],
      [{ source: "redirect" }, { kinds: KIND_PAGE | KIND_NEEDED, depth: 2, chain: 3, hops: 5 }],
      [{ source: "refresh" }, { kinds: KIND_PAGE, depth: 2, chain: 3, hops: 5 }],
      [{ source: "sitemap", kind: "sitemap-entry" }, { kinds: KIND_PAGE, depth: 1, chain: 0, hops: 0 }],
      [{ source: "start" }, { kinds: KIND_PAGE, depth: 0, chain: 0, hops: 0 }],
    ];
    for (const [changes, expected] of rows) assert.deepEqual(place(run(link("https://example.com/a", changes), from)), expected, JSON.stringify(changes));
    assert.deepEqual(place(run(link(START, { source: "start" }), null)), { kinds: KIND_PAGE, depth: 0, chain: 0, hops: 0 });
    assert.deepEqual(place(run(link("https://example.com/a", { source: "sitemap", kind: "sitemap-entry" }), null)), { kinds: KIND_PAGE, depth: 1, chain: 0, hops: 0 });
    assert.throws(() => run(link("https://example.com/a"), null), TypeError);
    assert.throws(() => run(link("https://example.com/a", { source: "redirect" }), parent({ kinds: KIND_SITEMAP })), TypeError);
  });

  test("the verdict of each code is the one of state-store.md, section 5", () => {
    const rules: SiteRule[] = [{ action: "exclude", prefix: "https://example.com/no" }];
    const s = siteWith({ maxDepth: 3, rules });
    const rows: [Found, Parent, DecisionCode, verdict: string, detail: unknown][] = [
      [link(START), parent(), "start", "fetch", undefined],
      [link("https://example.com/a"), parent(), "in-scope", "fetch", undefined],
      [link("https://other.example/a.css", { kind: "needed" }), parent(), "needed-file", "fetch", undefined],
      [link("https://example.com/no", { rule: 1 }), parent(), "rule-exclude", "blocked", { rule: 1, text: "exclude prefix https://example.com/no" }],
      [link("https://example.com/no", { rule: { timeout: 1 } }), parent(), "rule-timeout", "blocked", { rule: 1, text: "exclude prefix https://example.com/no" }],
      [link("https://other.example/"), parent(), "out-of-scope", "blocked", undefined],
      [link("https://example.com/a", { nofollowLink: true }), parent(), "nofollow", "blocked", "link"],
      [link("https://example.com/a"), parent({}, { nofollowPage: true }), "nofollow", "blocked", "page"],
      [link("https://example.com/a/a/a"), parent(), "repeated-segments", "skipped", "a"],
      [link("https://example.com/a"), parent({ depth: 3 }), "too-deep", "skipped", 4],
      [link("https://example.com/a", { kind: "needed" }), parent({ chain: MAX_CHAIN }), "needed-chain", "skipped", 11],
      [link("https://example.com/a", { source: "redirect" }), parent({ hops: MAX_HOPS }), "redirect-limit", "skipped", 11],
      [link("https://example.com/a", { source: "refresh" }), parent({ hops: MAX_HOPS }), "redirect-limit", "skipped", 11],
    ];
    for (const [found, from, expected, verdict, kept] of rows) {
      const decided = run(found, from, s);
      assert.deepEqual([decided.code, decided.decision.verdict, detail(decided)], [expected, verdict, kept], found.url);
    }
    const included = siteWith({ rules: [{ action: "include", regex: "^https://other" }] });
    assert.deepEqual(run(link("https://other.example/", { rule: 1 }), parent(), included).decision, {
      verdict: "fetch",
      reason: "rule-include",
      detail: '{"rule":1,"text":"include regex ^https://other"}',
    });
    assert.throws(() => run(link("https://example.com/a", { rule: 2 }), parent(), s), RangeError);
  });

  test("the limits themselves still pass", () => {
    const s = siteWith({ maxDepth: 3 });
    assert.equal(run(link("https://example.com/a"), parent({ depth: 2 }), s).code, "in-scope");
    assert.equal(run(link("https://example.com/a", { kind: "needed" }), parent({ chain: MAX_CHAIN - 1 }), s).code, "in-scope");
    assert.equal(run(link("https://example.com/a", { source: "redirect" }), parent({ hops: MAX_HOPS - 1 }), s).code, "in-scope");
    assert.equal(run(link("https://example.com/a"), parent({ depth: 1_000_000 })).code, "in-scope", "without max_depth");
    assert.equal(run(link("https://example.com/a", { source: "sitemap", kind: "sitemap-entry" }), null, siteWith({ maxDepth: 0 })).code, "too-deep");
  });

  test("the steps come in the order of section 4", () => {
    const s = siteWith({ maxDepth: 0, rules: [{ action: "exclude", regex: "x" }] });
    const deep = parent({ depth: 5, chain: 10, hops: 10 }, { nofollowPage: true });
    const deepLink = (url: string, changes: Partial<Found> = {}): DecisionCode => run(link(url, { nofollowLink: true, ...changes }), deep, s).code;
    assert.equal(deepLink(START, { rule: 1 }), "start", "a start URL skips steps 3 to 9");
    assert.equal(deepLink("https://example.com/x/x/x", { rule: 1 }), "repeated-segments");
    assert.equal(deepLink("https://other.example/x", { rule: 1 }), "rule-exclude");
    assert.equal(deepLink("https://other.example/"), "out-of-scope");
    assert.equal(deepLink("https://example.com/a"), "nofollow");
    assert.equal(deepLink("https://example.com/a", { kind: "needed" }), "too-deep");
    assert.equal(run(link("https://example.com/a", { kind: "needed" }), deep, siteWith()).code, "needed-chain");
  });

  test("start chains", () => {
    const s = siteWith({ maxDepth: 0, rules: [{ action: "exclude", regex: "." }] });
    const target = link("https://moved.example/a/a/a", { source: "redirect", rule: 1 });
    const onChain = parent({}, { chainStart: START });
    const first = run(target, onChain, s);
    assert.deepEqual([first.code, detail(first), first.hops], ["start-redirect", START, 1]);
    assert.equal(run(target, parent(), s).code, "repeated-segments", "from any other page it goes through the whole order");
    assert.equal(run(target, parent({ hops: 9 }, { chainStart: START }), s).code, "start-redirect", "the tenth hop");
    assert.equal(run(target, parent({ hops: 10 }, { chainStart: START }), s).code, "redirect-limit", "the eleventh hop");
    // Found again as a link, it is still the target of a start URL's redirect.
    const chain = new Map([[target.url, START]]);
    const again = run(link(target.url, { rule: 1, nofollowLink: true }), parent({ depth: 7 }), s, chain);
    assert.deepEqual([again.code, detail(again), again.depth], ["start-redirect", START, 8]);
    // A link or a meta refresh of a page on the chain gets no privilege.
    for (const source of ["link", "refresh"] as const) assert.equal(run(link("https://moved.example/b", { source, rule: 1 }), onChain, s).code, "rule-exclude", source);
  });

  test("a redirect passes on the kinds, and each is allowed on its own", () => {
    const both = parent({ kinds: KIND_PAGE | KIND_NEEDED | KIND_SITEMAP }, { nofollowPage: true });
    const to = (url: string, s = siteWith(), from = both): [DecisionCode, number] => {
      const decided = run(link(url, { source: "redirect" }), from, s);
      return [decided.code, decided.kinds];
    };
    assert.deepEqual(to("https://example.com/a"), ["in-scope", KIND_PAGE | KIND_NEEDED]);
    assert.deepEqual(to("https://cdn.example.net/a"), ["needed-file", KIND_NEEDED]);
    assert.deepEqual(to("https://cdn.example.net/a", siteWith({ assets: "in-scope" })), ["out-of-scope", KIND_PAGE | KIND_NEEDED]);
    assert.deepEqual(to("https://cdn.example.net/a", siteWith(), parent()), ["out-of-scope", KIND_PAGE]);
    assert.deepEqual(to("https://example.com/a", siteWith(), parent({}, { nofollowPage: true })), ["in-scope", KIND_PAGE], "nofollow is about links in a page");
  });

  test("nofollow", () => {
    const nofollow = link("https://example.com/a", { nofollowLink: true });
    const page = parent({}, { nofollowPage: true });
    assert.equal(run(nofollow, parent(), siteWith({ nofollow: "ignore" })).code, "in-scope");
    assert.equal(run(link("https://example.com/a"), page, siteWith({ nofollow: "ignore" })).code, "nofollow", "the setting covers only rel");
    assert.equal(run(nofollow, parent(), siteWith({ robots: "ignore" })).code, "nofollow", "and rel is not covered by robots");
    assert.equal(run(link("https://example.com/a", { source: "refresh" }), page).code, "nofollow");
    assert.equal(run(link("https://example.com/a", { kind: "needed" }), page).code, "in-scope");
  });

  test("a smaller position or one more kind never turns an allow into a block", () => {
    const s = siteWith({ maxDepth: 2 });
    const urls = ["https://example.com/a", "https://cdn.example.net/a"];
    for (const url of urls) {
      for (const source of ["link", "redirect", "refresh"] as const) {
        for (const kind of ["page", "needed"] as const) {
          for (const depth of [1, 2, 3]) {
            for (const chain of [0, 9, 10, 11]) {
              for (const hops of [0, 9, 10, 11]) {
                for (const kinds of [KIND_PAGE, KIND_NEEDED]) {
                  const found = link(url, { source, kind });
                  if (run(found, parent({ kinds, depth, chain, hops }), s).decision.verdict !== "fetch") continue;
                  for (const less of [{ depth: depth - 1 }, { chain: Math.max(0, chain - 1) }, { hops: Math.max(0, hops - 1) }, { kinds: KIND_PAGE | KIND_NEEDED }]) {
                    assert.equal(run(found, parent({ kinds, depth, chain, hops, ...less }), s).decision.verdict, "fetch", JSON.stringify({ found, kinds, depth, chain, hops, less }));
                  }
                }
              }
            }
          }
        }
      }
    }
  });
});

test("repeatedSegment", () => {
  const rows: [url: string, segment: string | null][] = [
    ["https://example.com/a/b/a/b/", null],
    ["https://example.com/a/b/a/b/a/", "a"],
    ["https://example.com/a/b/a/b/a", "a"],
    ["https://example.com/a/a/A/", null],
    ["https://example.com/a/b/b/a/b/a", "b"],
    ["https://example.com/", null],
    ["https://example.com//", null],
    ["https://example.com///", null],
    ["https://example.com////", ""],
    ["https://example.com/a//b//c/", null],
    ["https://example.com/a//b//c//d", ""],
    ["https://example.com/a/a?b=/a/a/a", null],
    ["https://a.a.a/a/a", null],
  ];
  for (const [url, segment] of rows) assert.equal(repeatedSegment(url), segment, url);
});

test("pageSaysNofollow follows the table of the robots marks", () => {
  for (const mode of ["obey", "pages-only", "ignore"] as const) {
    assert.equal(pageSaysNofollow(MARK_NOFOLLOW, mode), mode !== "ignore", mode);
    assert.equal(pageSaysNofollow(MARK_NOFOLLOW_SLURPO, mode), true, mode);
    assert.equal(pageSaysNofollow(MARK_NOINDEX | MARK_NOARCHIVE, mode), false, mode);
  }
});

test("gotFurther orders the codes by their step in section 4", () => {
  const steps: DecisionCode[][] = [
    ["bad-url", "bad-scheme", "credentials", "too-long"],
    ["repeated-segments"],
    ["rule-exclude", "rule-timeout"],
    ["out-of-scope"],
    ["nofollow"],
    ["too-deep", "needed-chain", "redirect-limit"],
    ["robots", "host-closed"],
    ["max-files"],
    ["start", "start-redirect", "rule-include", "in-scope", "needed-file", "sitemap-file"],
  ];
  // The table of section 4 names every blocked code at its step.
  const table = specTable("## 4. The decision order", ["Step", "Check", "Result"]);
  const stepOf = (name: DecisionCode): number => Number(table.find((row) => row.Result?.includes(`\`${name}\``))?.Step);
  const blocked = steps.slice(0, 6).flat();
  for (const a of blocked) for (const b of blocked) assert.equal(gotFurther(a, b), Math.sign(stepOf(a) - stepOf(b)), `${a}, ${b}`);
  for (const [i, group] of steps.entries()) {
    for (const [j, other] of steps.entries()) {
      for (const a of group) for (const b of other) assert.equal(gotFurther(a, b), Math.sign(i - j), `${a}, ${b}`);
    }
  }
});

describe("fingerprint", () => {
  const base = siteWith({ startUrls: [START, "https://b.example/"], rules: [{ action: "exclude", regex: "a" }, { action: "include", prefix: "https://c" }], maxDepth: 3 });
  const anchors: Anchor[] = [...anchorsOf(base), { url: "https://moved.example/", start: START }];

  test("16 hex characters, the same for the same settings", () => {
    assert.match(fingerprint(base, anchors), /^[0-9a-f]{16}$/);
    assert.equal(fingerprint(structuredClone(base), structuredClone(anchors)), fingerprint(base, anchors));
  });

  test("the order of start URLs and anchors does not count", () => {
    assert.equal(fingerprint({ ...base, startUrls: base.startUrls.toReversed() }, anchors.toReversed()), fingerprint(base, anchors));
  });

  test("every setting that a decision depends on changes it", () => {
    const changes: Partial<SiteSettings>[] = [
      { startUrls: [START] },
      { scope: "any" },
      { assets: "in-scope" },
      { rules: base.rules.toReversed() },
      { rules: base.rules.slice(0, 1) },
      { rules: [{ action: "include", regex: "a" }, ...base.rules.slice(1)] },
      { rules: [{ action: "exclude", prefix: "a" }, ...base.rules.slice(1)] },
      { maxDepth: null },
      { maxDepth: 0 },
      { robots: "ignore" },
      { nofollow: "ignore" },
      { userAgent: "ArchiveBot/2 (+https://example.com)" },
    ];
    const keys = [fingerprint(base, anchors), fingerprint(base, anchorsOf(base)), ...changes.map((change) => fingerprint({ ...base, ...change }, anchors))];
    assert.equal(new Set(keys).size, changes.length + 2);
  });

  test("a setting that no decision depends on does not, and neither does the version in the user agent", () => {
    for (const change of [{ maxFiles: 5 }, { maxFileSize: 5 }, { connections: 1 }, { attempts: 1 }, { sitemaps: true }, { name: "other" }, { userAgent: "slurpo/9.9 (+https://example.com)" }]) {
      assert.equal(fingerprint({ ...base, ...change }, anchors), fingerprint(base, anchors), JSON.stringify(change));
    }
  });
});

test("rejectedText is cut to 200 characters and never shows a user name or a password", () => {
  const rows: [text: string, shown: string][] = [
    ["https://user:pw@example.com/a@b", "https://***@example.com/a@b"],
    [" https://user@example.com/\n", "https://***@example.com/"],
    ["//user:pw@example.com/", "//***@example.com/"],
    ["https:user:pw@example.com/", "https:***@example.com/"],
    ["https:\\\\us\ner:p@w@example.com\\a", "https:\\\\***@example.com\\a"],
    ["HTTPS:/user:pw@exa mple.com/", "HTTPS:/***@exa mple.com/"],
    ["ftp://user:pw@example.com/", "ftp://***@example.com/"],
    ["mailto:a@example.com", "mailto:a@example.com"],
    ["https://exa mple.com/a@b?c@d#e@f", "https://exa mple.com/a@b?c@d#e@f"],
    [`https://example.com/${"a".repeat(3000)}`, `https://example.com/${"a".repeat(180)}`],
  ];
  for (const [text, shown] of rows) assert.equal(rejectedText(text), shown);
  // Every text that is rejected for its credentials loses them.
  for (const text of ["https://sec:ret@example.com/", "https:sec:ret@example.com/", "//sec:ret@h/", "\\\\sec:ret@h", "/\\sec:ret@h", "http:///sec:ret@h/", "\u0001https://sec:ret@h/"]) {
    const base = text.startsWith("https:sec") ? undefined : "http://example.org/";
    assert.deepEqual(normalise(text, base), { error: "credentials" }, text);
    assert.ok(!/sec|ret/.test(rejectedText(text)), text);
  }
});
