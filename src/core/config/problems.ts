// Turns what the schema found wrong into problems a person can act on: one
// sentence, the key path, and the file, line and column.

import type { z } from "zod";
import type { ProblemEvent } from "../events.ts";
import { knownKeysAt, schemaAt } from "./json-schema.ts";
import { formatPath, getIn, type KeyPath, type PathSegment, type SourceFile } from "./load.ts";

type Issue = z.core.$ZodIssue;

export function problem(
  code: string,
  message: string,
  file: SourceFile,
  keyPath: KeyPath,
  prefer: "key" | "value" = "value",
): ProblemEvent {
  return { type: "problem", severity: "error", code, message, place: file.place(keyPath, prefer) };
}

/** Problems in the order a person reads the files: by file, then line, then column. */
export function sortProblems(problems: ProblemEvent[], fileOrder: readonly string[]): ProblemEvent[] {
  const rank = (event: ProblemEvent): number => {
    const index = event.place ? fileOrder.indexOf(event.place.file) : -1;
    return index === -1 ? fileOrder.length : index;
  };
  return [...problems].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.place?.line ?? 0) - (b.place?.line ?? 0) ||
      (a.place?.column ?? 0) - (b.place?.column ?? 0) ||
      a.message.localeCompare(b.message),
  );
}

export function issuesToProblems(issues: readonly Issue[], file: SourceFile): ProblemEvent[] {
  const problems: ProblemEvent[] = [];
  for (const issue of issues) convert(issue, [], file, problems);
  // The same complaint can arrive twice through a union's branches.
  const seen = new Set<string>();
  return problems.filter((event) => {
    const id = `${event.place?.line}:${event.place?.column}:${event.message}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function convert(issue: Issue, prefix: KeyPath, file: SourceFile, out: ProblemEvent[]): void {
  const keyPath = [...prefix, ...(issue.path as PathSegment[])];
  const value = getIn(file.data, keyPath);
  const last = keyPath[keyPath.length - 1];
  const label = typeof last === "string" ? `"${last}"` : "This entry";
  const missingKey = (): ProblemEvent => {
    const parent = keyPath.slice(0, -1);
    const where = parent.length === 0 ? "" : ` in ${formatPath(parent)}`;
    return problem("missing-key", `Missing required key ${label}${where}.`, file, parent, "key");
  };
  const emptyValue = (): ProblemEvent =>
    problem("empty-value", `${label} has no value. Give it one, or remove the key to use the default.`, file, keyPath, "key");

  switch (issue.code) {
    case "unrecognized_keys": {
      const known = knownKeysAt(keyPath);
      for (const key of issue.keys) {
        const where = keyPath.length === 0 ? "" : ` in ${formatPath(keyPath)}`;
        out.push(problem("unknown-key", `Unknown key "${key}"${where}.${hintForKey(key, keyPath, known)}`, file, [...keyPath, key], "key"));
      }
      return;
    }
    case "invalid_type": {
      if (value === undefined) {
        out.push(missingKey());
      } else if (value === null) {
        out.push(emptyValue());
      } else {
        // Zod says "number" for a whole number too; the schema knows better.
        const expected = schemaAt(keyPath)?.type === "integer" ? "int" : issue.expected;
        out.push(problem("wrong-type", `Expected ${expectedName(expected)}, found ${describe(value)}.`, file, keyPath));
      }
      return;
    }
    case "invalid_value": {
      if (value === undefined) {
        out.push(missingKey());
        return;
      }
      if (value === null) {
        out.push(emptyValue());
        return;
      }
      const allowed = issue.values.map((item) => String(item));
      const expected = allowed.length === 1 ? allowed[0] : `one of: ${allowed.join(", ")}`;
      const near = typeof value === "string" ? nearest(value, allowed) : undefined;
      out.push(
        problem(
          "invalid-value",
          `Expected ${expected}. Found ${describe(value)}.${near ? ` Did you mean ${near}?` : ""}`,
          file,
          keyPath,
        ),
      );
      return;
    }
    case "too_small": {
      const minimum = Number(issue.minimum);
      let message: string;
      if (issue.origin === "array") {
        message = `Needs at least ${minimum} ${minimum === 1 ? "entry" : "entries"}.`;
      } else if (issue.origin === "string") {
        message = minimum === 1 ? "Cannot be empty." : `Needs at least ${minimum} characters.`;
      } else {
        message = `Must be ${minimum} or more. Found ${describe(value)}.`;
      }
      out.push(problem("invalid-value", message, file, keyPath));
      return;
    }
    case "too_big": {
      const maximum = Number(issue.maximum);
      const message =
        issue.origin === "array" ? `Takes at most ${maximum} entries.` : `Must be ${maximum} or less. Found ${describe(value)}.`;
      out.push(problem("invalid-value", message, file, keyPath));
      return;
    }
    case "invalid_key": {
      const inner = issue.issues[0];
      const reason = inner ? inner.message : issue.message;
      out.push(problem("invalid-name", `${label}: ${reason}`, file, keyPath, "key"));
      return;
    }
    case "invalid_union": {
      // A branch whose only complaint is "wrong type at the top" did not apply.
      // If exactly one branch got past that, its complaints are the real ones.
      const applicable = issue.errors.filter((branch) => !branch.some((inner) => inner.path.length === 0 && inner.code === "invalid_type"));
      if (value !== null && applicable.length === 1) {
        for (const inner of applicable[0] as Issue[]) convert(inner, keyPath, file, out);
        return;
      }
      if (value === null) {
        out.push(emptyValue());
        return;
      }
      out.push(problem("wrong-type", `${issue.message} Found ${describe(value)}.`, file, keyPath));
      return;
    }
    default: {
      // Messages written in schema.ts: formats and custom checks.
      const found = typeof value === "string" || typeof value === "number" ? ` Found ${describe(value)}.` : "";
      out.push(problem("invalid-value", `${issue.message}${found}`, file, keyPath));
    }
  }
}

function expectedName(expected: string): string {
  switch (expected) {
    case "string":
      return "text";
    case "number":
      return "a number";
    case "int":
      return "a whole number";
    case "boolean":
      return "true or false";
    case "array":
      return "a list";
    case "object":
    case "record":
      return "a map of keys";
    default:
      return expected;
  }
}

function describe(value: unknown): string {
  if (value === null) return "nothing";
  if (Array.isArray(value)) return "a list";
  switch (typeof value) {
    case "string":
      return `text (${JSON.stringify(value.length > 60 ? `${value.slice(0, 57)}...` : value)})`;
    case "number":
      return `the number ${value}`;
    case "boolean":
      return String(value);
    case "object":
      return "a map of keys";
    default:
      return typeof value;
  }
}

/** A hint for an unknown key: a likely misspelling, or the map the key belongs in. */
function hintForKey(key: string, keyPath: KeyPath, known: readonly string[]): string {
  const near = nearest(key, known);
  if (near) return ` Did you mean "${near}"?`;
  for (const candidate of known) {
    if (knownKeysAt([...keyPath, candidate]).includes(key)) return ` "${key}" belongs under "${candidate}".`;
  }
  return "";
}

/** The closest candidate within a small edit distance, if there is exactly one best. */
function nearest(text: string, candidates: readonly string[]): string | undefined {
  const limit = text.length <= 4 ? 1 : 2;
  let best: string | undefined;
  let bestDistance = limit + 1;
  for (const candidate of candidates) {
    const distance = editDistance(text.toLowerCase(), candidate.toLowerCase(), limit);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min((previous[j] as number) + 1, (current[j - 1] as number) + 1, (previous[j - 1] as number) + cost);
    }
    previous = current;
  }
  return previous[b.length] as number;
}
