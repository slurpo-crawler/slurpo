// examples/full/slurpo.yaml IS the example in section 5 of the plan. This
// test keeps the two identical, so the plan never shows a file that the code
// would refuse.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { repoRoot } from "../helpers.ts";

const read = (...parts: string[]): string => readFileSync(path.join(repoRoot, ...parts), "utf8").replaceAll("\r\n", "\n");

test("examples/full/slurpo.yaml is identical to the example in docs/plan.md", () => {
  const plan = read("docs", "plan.md");
  const heading = plan.indexOf("### One complete example");
  assert.notEqual(heading, -1, "docs/plan.md has lost its 'One complete example' heading");
  const open = plan.indexOf("```yaml\n", heading);
  const close = plan.indexOf("\n```\n", open);
  assert.ok(open !== -1 && close !== -1, "the example's code block was not found");
  const example = plan.slice(open + "```yaml\n".length, close + 1);

  assert.equal(read("examples", "full", "slurpo.yaml"), example);
});

test("the specification names every top-level section the example uses", () => {
  const spec = read("docs", "spec", "project-file.md");
  for (const key of ["version", "defaults", "presets", "sites", "tools", "routines", "schedules", "include", "state_dir"]) {
    assert.ok(spec.includes(`| \`${key}\` |`), key);
  }
});
