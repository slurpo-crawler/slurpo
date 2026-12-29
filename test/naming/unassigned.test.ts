// The Unicode data that names depend on is that of Unicode 15.0, whatever the
// running Node brings (docs/spec/naming.md, section 3, step 4).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import { fold } from "../../src/core/naming/fold.ts";
import { replaceUnassigned, UNASSIGNED_RANGES } from "../../src/core/naming/unassigned.ts";
import { unassignedFacts } from "./spec-tables.ts";

const hex = (code: number): string => code.toString(16).toUpperCase().padStart(4, "0");

describe("the unassigned code points of Unicode 15.0", () => {
  test("are the list the specification describes", () => {
    const text = UNASSIGNED_RANGES.map(([first, last]) => `${hex(first)}..${hex(last)}\n`).join("");
    assert.deepEqual(
      {
        ranges: UNASSIGNED_RANGES.length,
        codePoints: UNASSIGNED_RANGES.reduce((sum, [first, last]) => sum + last - first + 1, 0),
        sha256: createHash("sha256").update(text).digest("hex"),
      },
      unassignedFacts,
    );
  });

  test("are replaced, each with one _, at both ends of every range, and their neighbours are not", () => {
    for (const [index, [first, last]] of UNASSIGNED_RANGES.entries()) {
      assert.equal(replaceUnassigned(`a${String.fromCodePoint(first)}${String.fromCodePoint(last)}b`), "a__b", hex(first));
      const before = first - 1;
      if (before > (UNASSIGNED_RANGES[index - 1]?.[1] ?? 0) && !(before >= 0xd800 && before <= 0xdfff)) {
        assert.equal(replaceUnassigned(String.fromCodePoint(before)), String.fromCodePoint(before), hex(before));
      }
    }
  });
});

// The hash was computed with Python 3.12, whose data is Unicode 15.0. When this
// fails on a new Node, its Unicode data changed a character that names may hold,
// and a mirror made with an older Node would get other names.
test("the running Node normalises and folds every character of Unicode 15.0 as that version does", () => {
  const sum = createHash("sha256");
  let count = 0;
  let range = 0;
  for (let code = 0; code < 0x110000; code++) {
    while ((UNASSIGNED_RANGES[range]?.[1] ?? 0x110000) < code) range += 1;
    if ((UNASSIGNED_RANGES[range]?.[0] ?? 0x110000) <= code || (code >= 0xd800 && code <= 0xdfff)) continue;
    const char = String.fromCodePoint(code);
    // Alone, and beside a sigma, the one letter whose lower case depends on its neighbours.
    sum.update(`${char.normalize("NFC")}\n${fold(char)}\n${fold(`ΑΣ${char}Α`)}\n${fold(`ΑΣ${char}`)}\n`);
    count += 1;
  }
  assert.equal(count, 286_719);
  assert.equal(sum.digest("hex"), "19301771b297fd2d5283da4d6e59933e964a8c6ec82cbf6fafa7f4f3fc85eeb2");
});
