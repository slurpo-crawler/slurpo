// Checks src/core/urls/rules.ts against docs/spec/urls-and-rules.md, sections 5
// and 12, and property 6 of section 15.
//
// The tests that measure nothing use generous limits, so a machine that stands
// still for a moment does not turn an ordinary rule into a slow one. The tests
// of slow rules use a regex that would need longer than the age of the
// universe, so they do not depend on the speed of the machine either.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SiteRule } from "../../src/core/site.ts";
import { normalise } from "../../src/core/urls/normalise.ts";
import { createRuleRunner, prefixesThatNeverMatch, RULE_LIMITS, type RuleLimits, ruleText, trialUrls } from "../../src/core/urls/rules.ts";

const PATIENT: RuleLimits = { ...RULE_LIMITS, batchMs: 60_000, aloneMs: 60_000 };
const exclude = (regex: string): SiteRule => ({ action: "exclude", regex });
const include = (prefix: string): SiteRule => ({ action: "include", prefix });
const url = (text: string): string => {
  const result = normalise(text);
  assert.ok("url" in result, text);
  return result.url;
};
/** The answers of a patient runner for URLs as people write them. */
const match = (rules: SiteRule[], ...texts: string[]) => createRuleRunner(rules, PATIENT).firstMatch(texts.map(url));

const SLOW = "(a+)+$";
/** SLOW never ends on these. */
const hostile = (number: number): string => `https://example.com/${number}/${"a".repeat(1900)}!`;

describe("firstMatch", () => {
  test("the first match decides, read top to bottom; 0 is none", () => {
    const rules = [exclude(String.raw`/logout\b`), include("https://cdn.example.com/docs/"), exclude("^https://cdn"), exclude("[?&]share=")];
    assert.deepEqual(
      match(rules, "https://example.com/logout", "https://cdn.example.com/docs/logout", "https://cdn.example.com/docs/a", "https://cdn.example.com/a", "https://example.com/a?b=1&share=x", "https://example.com/a"),
      [1, 1, 2, 3, 4, 0],
    );
  });

  test("a rule sees scheme, host, port, path and query, with letter case", () => {
    const rules = [exclude("^http://example.com:8080/A/b\\?c=d$")];
    assert.deepEqual(match(rules, "http://example.com:8080/A/b?c=d", "http://example.com:8080/a/b?c=d", "https://example.com:8080/A/b?c=d"), [1, 0, 0]);
  });

  test("a regex has the u flag and no other", () => {
    assert.deepEqual(match([exclude("(?i:LOGOUT)"), exclude("SHARE")], "https://example.com/Logout", "https://example.com/share"), [1, 0]);
    assert.throws(() => createRuleRunner([exclude("\\-")]), { name: "SyntaxError" });
  });

  test("no rules and no URLs", () => {
    assert.deepEqual(match([], "https://example.com/a"), [0]);
    assert.deepEqual(match([exclude("a")]), []);
  });

  test("more URLs than one call takes keep their order", () => {
    const urls = Array.from({ length: 2 * RULE_LIMITS.batchSize + 7 }, (_, i) => `https://example.com/${i}`);
    const answers = createRuleRunner([exclude("[05]$"), exclude("3$")], PATIENT).firstMatch(urls);
    assert.deepEqual(answers, urls.map((_, i) => (i % 5 === 0 ? 1 : i % 10 === 3 ? 2 : 0)));
  });

  test("the answer for a URL does not depend on the batch it is in", () => {
    const rules = [exclude("/[0-9]*7/"), include("https://example.com/1"), exclude("/truyện/")];
    const urls = Array.from({ length: 200 }, (_, i) => url(`https://example.com/${i}/${i % 3 === 0 ? "truyện" : "a"}/`));
    const together = createRuleRunner(rules, PATIENT).firstMatch(urls);
    const runner = createRuleRunner(rules, PATIENT);
    assert.deepEqual(urls.toReversed().map((one) => runner.firstMatch([one])[0]), together.toReversed());
  });
});

describe("rules with letters outside ASCII", () => {
  const story = "https://example.com/truyện-ma/my file/";

  test("such a prefix or regex is matched against the readable form", () => {
    assert.deepEqual(match([include("https://example.com/truyện")], story), [1]);
    assert.deepEqual(match([exclude("/truyện-(ma|cười)/")], story), [1]);
    assert.deepEqual(match([exclude("/truy\\u1EC7n-")], story), [1]);
    assert.deepEqual(match([exclude("/truy\\p{L}n-")], story), [1]);
    assert.deepEqual(match([exclude("/tru\\P{N}+-ma/my%20file/$")], story), [1]);
  });

  test("the rule is put into NFC, and finds URLs in NFC and in NFD", () => {
    for (const form of ["NFC", "NFD"]) {
      const rules = [exclude("/truyện/".normalize(form))];
      assert.deepEqual(match(rules, `https://example.com/${"truyện".normalize("NFC")}/`, `https://example.com/${"truyện".normalize("NFD")}/`), [1, 1], form);
      assert.deepEqual(match([include("https://example.com/truyện".normalize(form))], `https://example.com/${"truyện".normalize("NFD")}/`), [1], form);
    }
  });

  test("every other rule sees the normalised URL, and each rule only one form", () => {
    assert.deepEqual(match([exclude("/truy%E1%BB%87n-")], story), [1]);
    assert.deepEqual(match([exclude("/truy%E1%BB%87n-|ệx")], story), [0], "a letter outside ASCII anywhere in the rule");
    assert.deepEqual(match([exclude("^(?!.*truyện).*$")], story), [0], "a negative look-ahead is not tried on the other form");
    assert.deepEqual(match([exclude("^[!-~]+$")], story), [1]);
  });

  test("an escaped backslash before u is not \\u", () => {
    // The query keeps a backslash. `\\u` in the rule means that backslash and the letter u.
    assert.deepEqual(match([exclude("%E1%BB%87\\?a=\\\\u")], "https://example.com/ệ?a=\\u"), [1]);
  });
});

describe("the time budget", () => {
  test("the limits are those of the specification", () => {
    assert.deepEqual(RULE_LIMITS, { batchSize: 1000, batchMs: 250, aloneMs: 100, maxTimeouts: 10 });
  });

  test("a slow regex is stopped and named, and the run goes on", () => {
    const runner = createRuleRunner([exclude(String.raw`/logout\b`), exclude(SLOW), include("https://example.com/")]);
    const from = performance.now();
    const answers = runner.firstMatch(["https://example.com/logout", "https://example.com/x", hostile(1), "https://example.com/y", "https://example.com/aaa"]);
    assert.deepEqual(answers, [1, 3, { timeout: 2 }, 3, 2]);
    // 350 ms by the budget. The bound only says that it ended.
    assert.ok(performance.now() - from < 20_000);
    assert.deepEqual(runner.suspended(), []);
    // The context can be used again.
    assert.deepEqual(runner.firstMatch(["https://example.com/logout", "https://example.com/z"]), [1, 3]);
  });

  test("a timeout blocks for include and exclude alike, and a rule before it still decides", () => {
    const quick = { ...PATIENT, batchMs: 20, aloneMs: 20 };
    assert.deepEqual(createRuleRunner([{ action: "include", regex: SLOW }], quick).firstMatch([hostile(1)]), [{ timeout: 1 }]);
    assert.deepEqual(createRuleRunner([include("https://example.com/"), exclude(SLOW)], quick).firstMatch([hostile(1)]), [1]);
  });

  test("after ten timeouts a rule is suspended: every URL that reaches it is blocked without a test", () => {
    const runner = createRuleRunner([exclude("/keep/"), exclude(SLOW), exclude("/never/")], { ...RULE_LIMITS, batchMs: 50 });
    assert.deepEqual(runner.firstMatch(Array.from({ length: 9 }, (_, i) => hostile(i))), Array(9).fill({ timeout: 2 }));
    assert.deepEqual(runner.suspended(), []);
    assert.deepEqual(runner.firstMatch([hostile(9)]), [{ timeout: 2 }]);
    assert.deepEqual(runner.suspended(), [2]);
    // Without a test: 5,000 more would take more than twelve minutes.
    const from = performance.now();
    assert.deepEqual(runner.firstMatch(Array.from({ length: 5000 }, (_, i) => hostile(i))), Array(5000).fill({ timeout: 2 }));
    assert.ok(performance.now() - from < 60_000);
    // Also a URL on which the rule would be quick. A rule before it still answers.
    assert.deepEqual(runner.firstMatch(["https://example.com/x", "https://example.com/keep/"]), [{ timeout: 2 }, 1]);
  });

  test("a batch that is only long gives the same answers as one with time enough", () => {
    // One millisecond for a batch: it is stopped again and again, at any point.
    const rules = [exclude("^.*/.*/.*x$"), exclude("(?:[0-9]+a)+b"), include("https://example.com/7"), exclude("/[0-9]+aaaa")];
    const urls = Array.from({ length: 1500 }, (_, i) => `https://example.com/${i}${"a".repeat(i % 40)}/${"1a".repeat(100)}${i % 9 === 0 ? "b" : ""}/${i % 11 === 0 ? "x" : "y"}`);
    const hurried = createRuleRunner(rules, { ...PATIENT, batchMs: 1 });
    assert.deepEqual(hurried.firstMatch(urls), createRuleRunner(rules, PATIENT).firstMatch(urls));
    assert.deepEqual(hurried.suspended(), []);
  });
});

describe("trial", () => {
  test("six made-up URLs of 2,000 characters", () => {
    const urls = trialUrls();
    assert.equal(urls.length, 6);
    for (const one of urls) assert.match(one, /^https:\/\/example\.com\/.{1979}!$/);
    assert.deepEqual(
      urls.map((one) => one.slice(20, 28)),
      ["aaaaaaaa", "a/a/a/a/", "11111111", "a-a-a-a-", "%20%20%2", "?a=1&a=1"],
    );
  });

  test("names each slow regex once, with the first URL it is slow on, and does not count towards the suspension", () => {
    const rules = [exclude(String.raw`/wp-(admin|login)\b`), exclude(SLOW), include("https://example.com/"), { action: "include", regex: "/(?:[0-9]+)+/$" } as const];
    const runner = createRuleRunner(rules, { ...RULE_LIMITS, aloneMs: 400, maxTimeouts: 1 });
    const [a, , one] = trialUrls();
    assert.deepEqual(runner.trial(), [
      { rule: 2, text: "exclude regex (a+)+$", url: a },
      { rule: 4, text: "include regex /(?:[0-9]+)+/$", url: one },
    ]);
    assert.deepEqual(runner.suspended(), []);
    assert.deepEqual(runner.firstMatch(["https://example.com/a!"]), [3]);
  });

  test("the usual rules pass", () => {
    const usual = [String.raw`/wp-(admin|login|json)\b`, "[?&](replytocom|share)=", "^https://[^/]+/([a-z]+/)*$", "^(?!.*(jpg|png)$).*$", String.raw`/(\d+)/(\d+)/`, "/truyện"];
    assert.deepEqual(createRuleRunner(usual.map(exclude), PATIENT).trial(), []);
  });
});

test("ruleText is the text the specification prints", () => {
  assert.equal(ruleText(exclude(String.raw`/logout\b`)), String.raw`exclude regex /logout\b`);
  assert.equal(ruleText(include("https://cdn.example.com/docs/")), "include prefix https://cdn.example.com/docs/");
});

describe("prefixesThatNeverMatch", () => {
  const fine = [
    "https://example.com/docs/",
    "https://example.com/a?",
    "https://example.com/truyện/",
    "https://example.com/truyện/".normalize("NFD"),
    "https://example.com/truy%E1%BB%87n/",
    "https://example.com/truy%E1%BB",
    "https://example.com/a/.",
    "https://example.com/a/..",
    "http://example.com:443/a",
    "https://example.com:8443/a",
    "http://[::1]/a",
    // Not checked: they end inside a %XX.
    "https://example.com/%",
    "https://example.com/%e",
    // The start of a host, or of the scheme.
    "h",
    "http",
    "https:/",
    "https://",
    "https://exam",
    "https://my_cdn.example.com",
    "https://example.com:44",
    "https://example.com:",
    "http://[2001:db8:",
    "http://[::1]:80",
  ];
  for (const prefix of fine) test(`fine: ${prefix}`, () => assert.deepEqual(prefixesThatNeverMatch([include(prefix)]), []));

  const never: [prefix: string, normalised: string | null][] = [
    ["https://Example.com/", "https://example.com/"],
    ["HTTPS://example.com/", "https://example.com/"],
    ["https://example.com?", "https://example.com/?"],
    ["https://example.com:443/a", "https://example.com/a"],
    ["https://example.com/%e1%bb%87", "https://example.com/%E1%BB%87"],
    ["https://example.com/%7Eme/", "https://example.com/~me/"],
    ["https://example.com/my file", "https://example.com/my%20file"],
    ["https://example.com/a/../b", "https://example.com/b"],
    ["https://example.com/a#b", "https://example.com/a"],
    ["https://example.com/box#", "https://example.com/box"],
    ["https://bücher.example/a", "https://xn--bcher-kva.example/a"],
    ["https://Example.com/truyện/", "https://example.com/truy%E1%BB%87n/"],
    ["https://example.com/ệ/%E1%BB%87/", "https://example.com/%E1%BB%87/%E1%BB%87/"],
    ["ftp://example.com/", null],
    ["example.com/docs/", null],
    ["/docs/", null],
    ["//example.com/", null],
    ["http:///a", null],
    ["https://Exam", null],
    ["https://bü", null],
    ["https://exa mple", null],
    ["https://user@example.com/", null],
    ["https://example.com#a", null],
    ["https://example.com:99999/", null],
  ];
  for (const [prefix, normalised] of never) test(`never: ${prefix}`, () => assert.deepEqual(prefixesThatNeverMatch([exclude("a"), include(prefix)]), [{ rule: 2, normalised }]));

  test("a suggested spelling is never warned about itself", () => {
    for (const [, normalised] of never) if (normalised !== null) assert.deepEqual(prefixesThatNeverMatch([include(normalised)]), [], normalised);
  });
});
