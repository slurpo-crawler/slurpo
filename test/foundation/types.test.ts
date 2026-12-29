// The shared tables of src/core/types.ts against the specifications that own them.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as api from "../../src/core/store/api.ts";
import {
  CODE,
  type DecisionCode,
  FLAG_NEEDED,
  FLAG_NOFOLLOW,
  FLAG_REFRESH,
  FLAG_SITEMAP,
  KIND_NEEDED,
  KIND_PAGE,
  KIND_SITEMAP,
  type KindCode,
  kindOfCode,
  MARK_NOARCHIVE,
  MARK_NOFOLLOW,
  MARK_NOFOLLOW_SLURPO,
  MARK_NOINDEX,
  type Rejection,
  type RequestCode,
} from "../../src/core/types.ts";

describe("shared types", () => {
  test("the kind codes are those of localize.md, section 6", () => {
    assert.deepEqual(CODE, {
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
    });
    assert.equal(new Set(Object.values(CODE)).size, Object.keys(CODE).length, "no code is used twice");
  });

  test("codes below 20 are page, from 20 needed", () => {
    const pages: KindCode[] = [CODE.anchor, CODE.frame, CODE.form, CODE.refresh, CODE.relPage, CODE.dataPage];
    for (const [name, code] of Object.entries(CODE)) {
      assert.equal(kindOfCode(code), pages.includes(code) ? "page" : "needed", name);
    }
    assert.deepEqual([kindOfCode(19), kindOfCode(20)], ["page", "needed"]);
  });

  test("the bits of kinds, link flags and robots marks are those of state-store.md, section 4", () => {
    assert.deepEqual([KIND_PAGE, KIND_NEEDED, KIND_SITEMAP], [1, 2, 4]);
    assert.deepEqual([FLAG_NEEDED, FLAG_NOFOLLOW, FLAG_REFRESH, FLAG_SITEMAP], [1, 2, 4, 8]);
    assert.deepEqual([MARK_NOINDEX, MARK_NOARCHIVE, MARK_NOFOLLOW, MARK_NOFOLLOW_SLURPO], [1, 2, 4, 8]);
  });

  test("store/api.ts hands on the same kind bits, so either file can be imported", () => {
    assert.deepEqual([api.KIND_PAGE, api.KIND_NEEDED, api.KIND_SITEMAP], [KIND_PAGE, KIND_NEEDED, KIND_SITEMAP]);
  });

  test("the code lists are those of urls-and-rules.md, section 7", () => {
    // These records must name every code and nothing else, or the file does not compile.
    const decisions: Record<DecisionCode, "allowed" | "blocked" | "waiting"> = {
      start: "allowed",
      "start-redirect": "allowed",
      "rule-include": "allowed",
      "in-scope": "allowed",
      "needed-file": "allowed",
      "sitemap-file": "allowed",
      "bad-url": "blocked",
      "bad-scheme": "blocked",
      credentials: "blocked",
      "too-long": "blocked",
      "repeated-segments": "blocked",
      "rule-exclude": "blocked",
      "rule-timeout": "blocked",
      "out-of-scope": "blocked",
      nofollow: "blocked",
      "too-deep": "blocked",
      "needed-chain": "blocked",
      "redirect-limit": "blocked",
      robots: "blocked",
      "max-files": "waiting",
      "host-closed": "waiting",
    };
    const requests: Record<RequestCode, true> = {
      saved: true,
      redirect: true,
      empty: true,
      "sitemap-read": true,
      "robots-tag": true,
      "too-large": true,
      "auth-required": true,
      "http-error": true,
      "bad-redirect": true,
      timeout: true,
      "network-error": true,
      "tls-error": true,
      "host-closed": true,
    };
    const rejections: Record<Rejection, true> = { "bad-url": true, "bad-scheme": true, credentials: true, "too-long": true };
    assert.equal(Object.keys(decisions).length, 21);
    assert.equal(Object.keys(requests).length, 13);
    assert.equal(Object.keys(rejections).length, 4);
  });
});
