// The events of a crawl (docs/spec/engine.md, sections 4.4 and 4.5). The
// shapes are checked by the compiler: each event below must be a SlurpoEvent.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NOTE_SEVERITY, type NoteCode, type SlurpoEvent } from "../../src/core/events.ts";

const EVENTS: SlurpoEvent[] = [
  { type: "crawl", site: "docs", command: "mirror", run: 3, start_urls: ["https://example.com/"], mirror_dir: "/work/mirrors/docs", resumed: true },
  {
    type: "decision",
    url: "https://example.com/logout",
    kind: "page",
    allowed: false,
    code: "rule-exclude",
    detail: { rule: 1, text: "exclude regex /logout\\b" },
    depth: 1,
    source: "link",
    found_on: "https://example.com/",
  },
  { type: "decision", url: "https://example.com/", kind: "page", allowed: true, code: "start", detail: null, depth: 0, source: "start", found_on: null },
  {
    type: "decision",
    url: "https://example.com/sitemap.xml",
    kind: "sitemap",
    allowed: true,
    code: "sitemap-file",
    detail: "well-known",
    depth: 0,
    source: "sitemap",
    found_on: null,
  },
  { type: "fetch", url: "https://example.com/", code: "saved", status: 200, media_type: "text/html", bytes: 5120, path: "example.com/index.html", attempts: 1, ms: 42 },
  { type: "fetch", url: "https://example.com/x", code: "timeout", status: null, media_type: null, bytes: 0, attempts: 3, ms: 180_000 },
  { type: "wait", host: "example.com", ms: 30_000, cause: "retry-after" },
  { type: "host", host: "example.com", origin: "http://example.com", reason: "robots-unreachable", anchor: true },
  { type: "host", host: "ads.example.net", reason: "five answers in a row were 429 or 503", anchor: false },
  { type: "note", severity: "warning", code: "slow-rule", message: "Rule 2 took too long.", url: "https://example.com/a", rule: 2 },
  { type: "note", severity: "notice", code: "files-missing", message: "1,204 files are missing from the mirror and are fetched again.", count: 1204 },
  { type: "progress", site: "docs", stage: "crawl", saved: 10, waiting: 90, in_flight: 4, failed: 1, bytes: 123_456 },
  { type: "progress", site: "docs", stage: "localize", saved: 100, waiting: 0, in_flight: 0, failed: 1, bytes: 123_456, done: 40, total: 60 },
  { type: "store", site: "docs", action: "waiting", cause: "wal-over-limit", wal_bytes: 600_000_000, limit_bytes: 536_870_912, waited_ms: 0 },
  {
    type: "summary",
    site: "docs",
    command: "mirror",
    run: 3,
    ended: "finished",
    seconds: 724,
    requests: 1204,
    bytes: 38_200_000,
    saved: 1180,
    totals: { copies: 1180, waiting: 0, redirected: 14, failed_retry: 4, failed_final: 2, blocked: 212, skipped: 9 },
    blocked_by: { "out-of-scope": 180, robots: 30, "rule-exclude": 2 },
    failed_by: { timeout: 4, "http-error": 2 },
    rejected: { "bad-scheme": 40, "bad-url": 1 },
    rule_timeouts: 0,
    hosts_closed: [{ host: "ads.example.net", reason: "robots-unreachable", anchor: false }],
    resumed: { died: false, refetched: 0, files_missing: 0 },
    localized: { written: 402, unchanged: 0, removed: 0, serialised: 1, failed: 0 },
    mirror_dir: "/work/mirrors/docs",
  },
  {
    type: "summary",
    site: "docs",
    command: "localize",
    run: 4,
    ended: "localized",
    seconds: 3,
    requests: 0,
    bytes: 0,
    saved: 0,
    totals: { copies: 1180, waiting: 0, redirected: 14, failed_retry: 4, failed_final: 2, blocked: 212, skipped: 9 },
    blocked_by: {},
    failed_by: {},
    rejected: {},
    rule_timeouts: 0,
    hosts_closed: [],
    resumed: { died: false, refetched: 0, files_missing: 0 },
    localized: null,
    mirror_dir: "/work/mirrors/docs",
  },
];

describe("crawl events", () => {
  test("every event is plain JSON: it survives a round trip unchanged", () => {
    for (const event of EVENTS) assert.deepEqual(JSON.parse(JSON.stringify(event)), event, event.type);
  });

  test("the examples cover every type that phase 2 adds", () => {
    assert.deepEqual([...new Set(EVENTS.map((event) => event.type))], ["crawl", "decision", "fetch", "wait", "host", "note", "progress", "store", "summary"]);
  });

  test("field names are snake_case", () => {
    const names = (value: unknown, found: string[] = []): string[] => {
      if (Array.isArray(value)) for (const item of value) names(item, found);
      else if (typeof value === "object" && value !== null) {
        for (const [name, inner] of Object.entries(value)) {
          found.push(name);
          names(inner, found);
        }
      }
      return found;
    };
    // The keys of these maps are codes and rule details, not field names.
    const structural = EVENTS.map((event) => ("totals" in event ? { ...event, blocked_by: {}, failed_by: {}, rejected: {} } : event));
    for (const name of names(structural)) assert.match(name, /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/, name);
  });

  test("the codes of note and their severity are the table of engine.md, section 4.5", () => {
    const table: Record<NoteCode, "warning" | "notice"> = {
      "run-died": "notice",
      "files-missing": "notice",
      "naming-changed": "notice",
      "robots-ignored": "notice",
      "prefix-never-matches": "warning",
      "slow-rule": "warning",
      "directory-is-parent": "notice",
      "start-moved": "notice",
      "long-crawl-delay": "notice",
      "no-sitemap": "warning",
      "sitemap-failed": "warning",
      "sitemap-truncated": "warning",
      "sitemap-other-host": "warning",
      "sitemap-is-saved-file": "warning",
      "cookies-file-line": "warning",
      "scheme-content-differs": "warning",
      "rejected-link": "notice",
      "localize-serialised": "notice",
      "localize-failed": "warning",
      "not-localized": "notice",
    };
    assert.deepEqual(NOTE_SEVERITY, table);
    assert.equal(Object.keys(NOTE_SEVERITY).length, 20);
  });
});
