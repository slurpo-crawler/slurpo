// The final schema, taken from the SQL block of docs/spec/state-store.md, section 4, each time a script runs.
import { readFileSync } from 'node:fs';
const spec = readFileSync(new URL('../../docs/spec/state-store.md', import.meta.url), 'utf8');
export const SCHEMA = [...spec.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]).find((s) => s.includes('CREATE TABLE meta'));
if (!SCHEMA) throw new Error('schema block not found in the specification');
