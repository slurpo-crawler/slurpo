// `npm run schema`: write schema/project-v1.json from the Zod schemas.
// A test fails when the committed file is out of date, so run this after any
// change to src/core/config/schema.ts and commit the result.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectJsonSchemaText } from "../src/core/config/json-schema.ts";
import { FORMAT_VERSION } from "../src/core/config/schema.ts";

const target = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema", `project-v${FORMAT_VERSION}.json`);
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, projectJsonSchemaText());
console.log(`Wrote schema/project-v${FORMAT_VERSION}.json`);
