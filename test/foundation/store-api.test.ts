// src/core/store/api.ts holds the store's interface and no behaviour, so most
// of what there is to test is that it compiles, which `npm run check` does.
// This file checks the errors, and that the types fit together the way the
// engine uses them (docs/spec/engine.md, section 3.4).

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type Answer,
  type Basis,
  type Body,
  type Decision,
  type Discovery,
  type DocLinks,
  type Late,
  type PathClaims,
  type PathHolder,
  type SiteReader,
  type SiteStore,
  StoreBusyError,
  StoreCorruptError,
  StoreError,
  StoreFileError,
  StoreStateError,
  StoreVersionError,
  StoreWalError,
  type UrlId,
  type UrlRow,
} from "../../src/core/store/api.ts";
import { CODE, FLAG_NEEDED, KIND_NEEDED, KIND_PAGE } from "../../src/core/types.ts";

/** The calls of one fetch job, as engine.md writes them. It is never run: it only has to compile. */
export async function journey(store: SiteStore, row: UrlRow, body: Body, answer: Answer): Promise<void> {
  const basis: Basis = { kinds: row.kinds, depth: row.depth ?? 0, chain: row.chain ?? 0, hops: row.hops ?? 0 };
  const allowed: Decision = { verdict: "fetch", reason: "needed-file" };
  const blocked: Decision = { verdict: "blocked", reason: "out-of-scope", replaceReason: true };
  const image: Discovery = { url: "https://example.com/a.png", kinds: KIND_NEEDED, depth: 0, chain: 1, hops: 0, via: row.id, source: "link", decision: allowed, rule: 0 };
  const page: Discovery = { url: "https://other.example/", kinds: KIND_PAGE, depth: 1, chain: 0, hops: 0, via: row.id, source: "link", decision: blocked };
  const doc: DocLinks = {
    linksKey: "1",
    basis,
    links: [
      { seq: 0, code: CODE.image, flags: FLAG_NEEDED, target: image },
      { seq: 1, code: CODE.anchor, flags: 0, target: page },
    ],
  };
  const late: Late[] = [
    { reason: "robots", detail: JSON.stringify({ line: "Disallow: /", lineNo: 2 }) },
    { outcome: "robots-tag", status: 200, attempts: 1 },
  ];

  const [known] = store.lookup([row.url]);
  const taken = store.claim(known?.id ?? row.id) ?? store.claimNext([row.hostId]);
  if (taken === null) return;
  const writer = store.openBody(taken.id, "raw");
  await writer.write(new Uint8Array());
  const complete: Body = await writer.end();
  const bytes: Uint8Array = await store.readRaw(complete.hash);
  store.claimPaths((claims: PathClaims) => {
    const holder: PathHolder | null = claims.held(taken.id);
    if (holder === null) claims.take(taken.id, { path: "example.com/index.html", candidate: 0, mediaType: answer.mediaType, page: true });
    return bytes.length;
  });
  const discovered = await store.save(taken.id, body, answer, doc);
  const ended = await store.redirected(taken.id, { status: 301, attempts: 1 }, page, basis);
  const more = await store.done(taken.id, answer, { outcome: "sitemap-read", hash: complete.hash, size: complete.size, doc });
  for (const why of late) await store.blocked(taken.id, why, body);
  await store.skipped(taken.id, { outcome: "too-large", status: 200, attempts: 1 });
  await store.failed(taken.id, { retry: true, outcome: "host-closed", status: null, attempts: 0 });
  await store.alias(taken.id, row.id, "scheme", body);
  await store.discard(body);
  const reclaim: UrlId[] = [...ended.reclaim, ...more.reclaim];
  const reader: SiteReader = store;
  reader.byId([...reclaim, ...discovered.map((each) => each.row.id), ended.target.row.id, ...more.discovered.map((each) => each.row.id)]);
  store.requeueBlocked(store.host("example.com").id, "https://example.com", "robots");
  store.release(taken.id);
}

describe("the store's errors", () => {
  const errors = [
    [StoreBusyError, "store-busy"],
    [StoreVersionError, "store-version"],
    [StoreCorruptError, "store-corrupt"],
    [StoreStateError, "store-state"],
    [StoreWalError, "wal-over-limit"],
    [StoreFileError, "write-failed"],
  ] as const;

  test("each has its own name and code, and all are StoreError", () => {
    for (const [ErrorClass, code] of errors) {
      const cause = new Error("the reason");
      const error = new ErrorClass("What went wrong.", { cause });
      assert.equal(error.name, ErrorClass.name);
      assert.equal(error.code, code);
      assert.equal(error.message, "What went wrong.");
      assert.equal(error.cause, cause);
      assert.ok(error instanceof ErrorClass && error instanceof StoreError && error instanceof Error);
      assert.match(String(error.stack), new RegExp(`^${ErrorClass.name}: What went wrong\\.`));
    }
    assert.equal(new Set(errors.map(([, code]) => code)).size, errors.length);
  });

  test("one kind of error is not another", () => {
    for (const [ErrorClass] of errors) {
      for (const [Other] of errors) {
        assert.equal(new ErrorClass("x") instanceof Other, ErrorClass === Other, `${ErrorClass.name} / ${Other.name}`);
      }
    }
  });

  test("the function that shows how the calls fit together compiles", () => {
    assert.equal(typeof journey, "function");
  });
});
