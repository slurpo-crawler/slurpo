// The case table and the collision table of docs/spec/naming.md, sections 13
// and 14, read from the specification itself.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { candidates } from "../../src/core/naming/candidates.ts";
import { fold } from "../../src/core/naming/fold.ts";
import { isPage } from "../../src/core/naming/media-types.ts";
import { claimAll, orders } from "./memory-claims.ts";
import { caseRows, collisionGroups } from "./spec-tables.ts";

describe("the case table", () => {
  test("has rows 1 to 123, each read in full", () => {
    assert.deepEqual(
      caseRows.map((row) => row.number),
      Array.from({ length: 123 }, (_, index) => String(index + 1)),
    );
  });

  for (const row of caseRows) {
    test(`row ${row.number}: ${row.url.slice(0, 80)}`, () => {
      const { paths } = candidates({ url: row.url, mediaType: row.mediaType, page: isPage(row.mediaType), folder: row.folder });
      assert.equal(paths[0], row.path);
      assert.deepEqual(claimAll([row], row.folder).paths(), { [row.url]: row.path });
    });
  }
});

describe("the collision table", () => {
  test("has groups 1 to 16 with 39 URLs", () => {
    assert.deepEqual(
      collisionGroups.map((group) => group.number),
      Array.from({ length: 16 }, (_, index) => `G${index + 1}`),
    );
    assert.equal(collisionGroups.flatMap((group) => group.rows).length, 39);
  });

  for (const group of collisionGroups) {
    test(`${group.number}: ${group.title}, in every order`, () => {
      const expected = Object.fromEntries(group.rows.map((row) => [row.url, row.path]));
      let count = 0;
      for (const order of orders(group.rows)) {
        const claims = claimAll(order, group.folder);
        assert.deepEqual(claims.paths(), expected, order.map((row) => row.number).join(", "));
        // The collision record: every loser names the plain path it wanted, and somebody holds that path.
        for (const holder of claims.holders()) {
          const [first] = candidates({ ...holder, folder: group.folder }).paths as [string];
          assert.equal(holder.wanted, holder.path === first ? null : fold(first), holder.url);
          if (holder.wanted !== null) assert.ok(claims.holder(holder.wanted), holder.url);
        }
        count += 1;
      }
      assert.equal(count, group.rows.length === 2 ? 2 : 6);
    });
  }
});
