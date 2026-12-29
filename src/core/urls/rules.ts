// The rules of a site: which entry of `rules` matches a URL first, worked out
// inside a time budget. See docs/spec/urls-and-rules.md, sections 5 and 12.
//
// A regex of the user can take years on a hostile URL, and no timer fires while
// it runs. So the rules run in a `node:vm` context, where V8 stops them from
// another thread. The context is not a security boundary and need not be one:
// rules come from the user's own project file.

import vm from "node:vm";
import type { SiteRule } from "../site.ts";
import { normalise, readable } from "./normalise.ts";

/** Which rule matches a URL first: its number from 1, 0 for none, or the number of the rule that ran out of time. */
export type RuleAnswer = number | { timeout: number };

export interface RuleRunner {
  /** One answer for each URL, in the same order. Never waits. */
  firstMatch(urls: readonly string[]): RuleAnswer[];
  /** Tries each regex on six made-up URLs, and returns the first URL each slow one ran out of time on. */
  trial(): { rule: number; text: string; url: string }[];
  /** The numbers of the rules that ran out of time too often and are no longer tried. */
  suspended(): number[];
}

/** The time budget of section 12. Tests pass their own; nothing else does. */
export interface RuleLimits {
  /** URLs in one call. */
  batchSize: number;
  /** Time for one call, in milliseconds. */
  batchMs: number;
  /** Time for one test of one rule on one URL, run alone, in milliseconds. */
  aloneMs: number;
  /** After this many timeouts a rule is suspended. */
  maxTimeouts: number;
}

export const RULE_LIMITS: Readonly<RuleLimits> = { batchSize: 1000, batchMs: 250, aloneMs: 100, maxTimeouts: 10 };

/** A rule as reports print it: `exclude regex /logout\b`. */
export function ruleText(rule: SiteRule): string {
  return rule.prefix !== undefined ? `${rule.action} prefix ${rule.prefix}` : `${rule.action} regex ${rule.regex ?? ""}`;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: 0x00 to 0x7F is ASCII.
const OUTSIDE_ASCII = /[^\x00-\x7F]/;

/** Whether a regex uses `\u`, `\p` or `\P`. In `\\u` the backslash is the one that is escaped. */
function usesUnicodeEscape(source: string): boolean {
  return [...source.matchAll(/\\([\s\S])/g)].some((pair) => "upP".includes(pair[1] as string));
}

/** A rule as the context gets it. Exactly one of `prefix` and `regex` is not null. */
interface PreparedRule {
  prefix: string | null;
  regex: string | null;
  /** Matched against the readable form of the URL, not the URL itself. */
  readable: boolean;
}

/** Each rule sees exactly one form of the URL. Trying both would break negative look-ahead. */
function prepare(rule: SiteRule): PreparedRule {
  const source = rule.prefix ?? rule.regex ?? "";
  const onReadable = OUTSIDE_ASCII.test(source) || (rule.prefix === undefined && usesUnicodeEscape(source));
  const text = onReadable ? source.normalize("NFC") : source;
  return rule.prefix !== undefined ? { prefix: text, regex: null, readable: onReadable } : { prefix: null, regex: text, readable: onReadable };
}

/** What the program and this file share. The arrays stay readable after a call was stopped. */
interface Shared {
  rules: PreparedRule[];
  /** The URLs of the batch, and their readable forms (the same array when no rule needs them). */
  plain: readonly string[];
  readable: readonly string[];
  /** The next test: index of the URL, index of the rule. Written before each test. */
  at: Int32Array;
  /** For each URL: rule number, 0 for none, or minus the number of a rule that is suspended or ran out of time. */
  answers: Int32Array;
  suspended: Uint8Array;
}

// Runs inside the context, so it is text. `runBatch` goes on from `at` to the
// end of the batch; `runOne` makes the one test that `at` names.
const PROGRAM = `"use strict";
const box = shared;
const { rules, at, answers, suspended } = box;
const compiled = rules.map((rule) => (rule.regex === null ? null : new RegExp(rule.regex, "u")));
function matches(u, r) {
  const text = rules[r].readable ? box.readable[u] : box.plain[u];
  return compiled[r] === null ? text.startsWith(rules[r].prefix) : compiled[r].test(text);
}
function runBatch() {
  const count = box.plain.length;
  let u = at[0];
  let r = at[1];
  while (u < count) {
    let answer = 0;
    for (; r < rules.length; r += 1) {
      at[0] = u;
      at[1] = r;
      if (suspended[r] === 1) { answer = -(r + 1); break; }
      if (matches(u, r)) { answer = r + 1; break; }
    }
    answers[u] = answer;
    u += 1;
    r = 0;
    at[0] = u;
    at[1] = r;
  }
}
function runOne() {
  return matches(at[0], at[1]);
}`;

export function createRuleRunner(rules: readonly SiteRule[], limits: Readonly<RuleLimits> = RULE_LIMITS): RuleRunner {
  const prepared = rules.map(prepare);
  const needsReadable = prepared.some((rule) => rule.readable);
  const shared: Shared = {
    rules: prepared,
    plain: [],
    readable: [],
    at: new Int32Array(2),
    answers: new Int32Array(limits.batchSize),
    suspended: new Uint8Array(rules.length),
  };
  const { at, answers, suspended } = shared;
  const timeouts = rules.map(() => 0);

  const context = vm.createContext({ shared });
  new vm.Script(PROGRAM, { filename: "slurpo-rules.js" }).runInContext(context);
  const batchScript = new vm.Script("runBatch()", { filename: "slurpo-rules.js" });
  const oneScript = new vm.Script("runOne()", { filename: "slurpo-rules.js" });

  /** Runs a script in the context. "timeout" when V8 had to stop it; the context can be used again after that. */
  const run = (script: vm.Script, ms: number): unknown => {
    try {
      return script.runInContext(context, { timeout: ms });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") return "timeout";
      throw error;
    }
  };

  const load = (urls: readonly string[]): void => {
    shared.plain = urls;
    shared.readable = needsReadable ? urls.map(readable) : urls;
  };

  /** Makes one test alone. */
  const alone = (url: number, rule: number): boolean | "timeout" => {
    at[0] = url;
    at[1] = rule;
    return run(oneScript, limits.aloneMs) as boolean | "timeout";
  };

  const answerBatch = (urls: readonly string[]): RuleAnswer[] => {
    load(urls);
    at[0] = 0;
    at[1] = 0;
    while ((at[0] as number) < urls.length && run(batchScript, limits.batchMs) === "timeout") {
      // The answers before this URL are kept. The test that was running is made
      // again alone: either it is slow, or only the batch was long.
      const url = at[0] as number;
      const rule = at[1] as number;
      if (url >= urls.length) break;
      const answer = suspended[rule] === 1 ? "timeout" : alone(url, rule);
      if (answer === false) {
        at[1] = rule + 1;
        continue;
      }
      if (answer === "timeout" && suspended[rule] !== 1) {
        const count = (timeouts[rule] ?? 0) + 1;
        timeouts[rule] = count;
        if (count >= limits.maxTimeouts) suspended[rule] = 1;
      }
      answers[url] = answer === "timeout" ? -(rule + 1) : rule + 1;
      at[0] = url + 1;
      at[1] = 0;
    }
    return urls.map((_, index) => {
      const answer = answers[index] as number;
      return answer < 0 ? { timeout: -answer } : answer;
    });
  };

  return {
    firstMatch(urls) {
      if (rules.length === 0) return urls.map(() => 0);
      const result: RuleAnswer[] = [];
      for (let from = 0; from < urls.length; from += limits.batchSize) result.push(...answerBatch(urls.slice(from, from + limits.batchSize)));
      return result;
    },

    trial() {
      const urls = trialUrls();
      load(urls);
      return rules.flatMap((rule, index) => {
        if (rule.regex === undefined) return [];
        const slow = urls.find((_, url) => alone(url, index) === "timeout");
        return slow === undefined ? [] : [{ rule: index + 1, text: ruleText(rule), url: slow }];
      });
    },

    suspended() {
      return rules.flatMap((_, index) => (suspended[index] === 1 ? [index + 1] : []));
    },
  };
}

/** Six URLs of 2,000 characters on which the usual slow regexes show themselves. */
export function trialUrls(): string[] {
  const start = "https://example.com/";
  const made = (before: string, part: string): string => `${(before + part.repeat(2000)).slice(0, 1999)}!`;
  return [made(start, "a"), made(start, "a/"), made(start, "1"), made(start, "a-"), made(start, "%20"), made(`${start}?`, "a=1&")];
}

/**
 * The start of a URL whose host is not complete, such as `https://exam`. No
 * normalised host holds an upper-case letter, a letter outside ASCII or one of
 * the characters that the URL standard forbids.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the URL standard forbids them in a host.
const UNFINISHED = /^https?:\/\/(?:\[[0-9a-f:.]*\]?|[^\x00-\x20#%/:<>?@[\\\]^|A-Z\x7F-\u{10FFFF}]*)(?::[0-9]{0,5})?$/u;

/**
 * The prefix rules that match nothing, because no normalised URL starts like
 * that (section 5). `normalised` is the spelling that would match, or null when
 * there is none to suggest, as for `ftp://example.com/`.
 */
export function prefixesThatNeverMatch(rules: readonly SiteRule[]): { rule: number; normalised: string | null }[] {
  return rules.flatMap((rule, index) => {
    if (rule.prefix === undefined) return [];
    const never = (normalised: string | null) => [{ rule: index + 1, normalised }];
    const { prefix, readable: onReadable } = prepare(rule) as { prefix: string; readable: boolean };

    if (!/^https?:\/\/[^/?#]+[/?]/i.test(prefix)) {
      const possible = "https://".startsWith(prefix) || "http://".startsWith(prefix) || UNFINISHED.test(prefix);
      return possible ? [] : never(null);
    }
    if (/%[0-9A-Fa-f]?$/.test(prefix)) return [];

    // The added letter keeps an empty query, a last space and a last dot segment in place.
    const fragment = prefix.indexOf("#");
    const result = normalise(`${fragment === -1 ? prefix : prefix.slice(0, fragment)}x`);
    if (!("url" in result)) return never(null);
    if (fragment === -1 && (onReadable ? readable(result.url) : result.url).startsWith(prefix)) return [];
    return never(result.url.slice(0, -1));
  });
}
