// The JSON Schema of the project file, generated from the Zod schemas. It is
// what `slurpo config schema` prints, what `slurpo init` puts beside a
// project for editors, and what is committed as schema/project-v1.json.

import { z } from "zod";
import { FORMAT_VERSION, ProjectFileSchema } from "./schema.ts";

export type JsonSchema = { [key: string]: unknown };

let cached: JsonSchema | undefined;

/** Builds the schema. The result is the same on every call and every system. */
export function projectJsonSchema(): JsonSchema {
  if (cached) return structuredClone(cached);
  const generated = z.toJSONSchema(ProjectFileSchema, {
    target: "draft-7",
    io: "input",
    unrepresentable: "any",
    override: (context) => {
      const schema = context.jsonSchema as JsonSchema;
      // Zod marks whole numbers with the limits of a JavaScript safe integer.
      // They say nothing useful to a person and clutter editor hints.
      if (schema.maximum === Number.MAX_SAFE_INTEGER) delete schema.maximum;
      if (schema.minimum === Number.MIN_SAFE_INTEGER) delete schema.minimum;
    },
  }) as JsonSchema;

  const { $schema, ...rest } = generated;
  cached = {
    $schema,
    title: `Slurpo project file, version ${FORMAT_VERSION}`,
    description: "See docs/spec/project-file.md. Generated from src/core/config/schema.ts; do not edit by hand.",
    ...rest,
  };
  return structuredClone(cached);
}

/** The schema as the text of a file: two-space JSON with a final line break. */
export function projectJsonSchemaText(): string {
  return `${JSON.stringify(projectJsonSchema(), null, 2)}\n`;
}

export const EDITOR_SCHEMA_FILE = `project-v${FORMAT_VERSION}.schema.json`;

/** The JSON Schema node that describes the value at a path, if the path can be followed. */
export function schemaAt(keyPath: readonly (string | number)[]): JsonSchema | undefined {
  let node: JsonSchema | undefined = projectJsonSchema();
  for (const segment of keyPath) {
    if (!node) return undefined;
    node = stepInto(node, segment);
  }
  return node;
}

function stepInto(node: JsonSchema, segment: string | number): JsonSchema | undefined {
  if (typeof segment === "number") {
    return isSchema(node.items) ? node.items : firstBranch(node, (branch) => stepInto(branch, segment));
  }
  const properties = node.properties;
  if (isSchema(properties) && isSchema(properties[segment])) return properties[segment];
  if (isSchema(node.additionalProperties)) return node.additionalProperties;
  return firstBranch(node, (branch) => stepInto(branch, segment));
}

function firstBranch(node: JsonSchema, visit: (branch: JsonSchema) => JsonSchema | undefined): JsonSchema | undefined {
  const branches = node.anyOf;
  if (!Array.isArray(branches)) return undefined;
  for (const branch of branches) {
    if (!isSchema(branch)) continue;
    const found = visit(branch);
    if (found) return found;
  }
  return undefined;
}

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The keys a map at this path may have, or an empty list when unknown. */
export function knownKeysAt(keyPath: readonly (string | number)[]): string[] {
  const node = schemaAt(keyPath);
  return node && isSchema(node.properties) ? Object.keys(node.properties) : [];
}
