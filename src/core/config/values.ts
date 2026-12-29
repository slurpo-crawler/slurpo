// The small value types of the project file: names, durations, sizes and so
// on. Each has a pattern (used by the schema, and so by editors) and a parser
// (used by the code that acts on the value). See docs/spec/project-file.md,
// section 2.

export const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;
export const DURATION_PATTERN = /^(0|[1-9][0-9]*)(ms|s|m|h|d)$/;
export const SIZE_PATTERN = /^(0|[1-9][0-9]*)(B|KB|MB|GB)$/;
export const PERCENT_PATTERN = /^(100(\.0+)?|[0-9]{1,2}(\.[0-9]+)?)%$/;
export const DIMENSIONS_PATTERN = /^([1-9][0-9]*)x([1-9][0-9]*)$/;
export const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const WINDOWS_RESERVED = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/** Says what is wrong with a name, or returns null when it is fine. */
export function checkName(text: string): string | null {
  if (!NAME_PATTERN.test(text)) {
    return "A name uses lower-case letters, digits, - and _, starts with a letter or digit, and has at most 63 characters.";
  }
  if (WINDOWS_RESERVED.has(text)) {
    return `"${text}" is a reserved file name on Windows and cannot be used as a name.`;
  }
  return null;
}

const DURATION_UNITS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/** `500ms`, `30s`, `5m`, `4h`, `7d` to milliseconds. Throws on anything else. */
export function parseDuration(text: string): number {
  const match = DURATION_PATTERN.exec(text);
  if (!match) throw new TypeError(`Not a duration: ${JSON.stringify(text)}`);
  return Number(match[1]) * (DURATION_UNITS[match[2] as string] as number);
}

const SIZE_UNITS: Record<string, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
};

/** `512B`, `20KB`, `50MB`, `2GB` to bytes. Throws on anything else. */
export function parseSize(text: string): number {
  const match = SIZE_PATTERN.exec(text);
  if (!match) throw new TypeError(`Not a size: ${JSON.stringify(text)}`);
  return Number(match[1]) * (SIZE_UNITS[match[2] as string] as number);
}

/** `50%` to 0.5. Throws on anything else. */
export function parsePercent(text: string): number {
  if (!PERCENT_PATTERN.test(text)) throw new TypeError(`Not a percentage: ${JSON.stringify(text)}`);
  return Number(text.slice(0, -1)) / 100;
}

/** `1280x800` to width and height in pixels. Throws on anything else. */
export function parseDimensions(text: string): { width: number; height: number } {
  const match = DIMENSIONS_PATTERN.exec(text);
  if (!match) throw new TypeError(`Not a size in pixels: ${JSON.stringify(text)}`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** Says what is wrong with a regular expression, or returns null. Patterns are compiled with the `u` flag. */
export function checkRegex(source: string): string | null {
  try {
    new RegExp(source, "u");
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // V8 says "Invalid regular expression: /src/u: reason". Keep the reason only.
    const marker = "/u: ";
    const at = reason.lastIndexOf(marker);
    return at === -1 ? reason : reason.slice(at + marker.length);
  }
}

/** Says what is wrong with a path, or returns null. */
export function checkPath(text: string, options: { relativeOnly?: boolean } = {}): string | null {
  if (text === "") return "A path cannot be empty.";
  if (text.includes("\\")) return "Paths use / on every system, not \\.";
  if (text.includes("\0")) return "A path cannot contain a NUL character.";
  if (options.relativeOnly && isAbsolutePath(text)) return "This path must be relative to the project folder.";
  return null;
}

/** True for `/x`, `C:/x` and `//server/share`. Paths in the project file use `/` only. */
export function isAbsolutePath(text: string): boolean {
  return text.startsWith("/") || /^[A-Za-z]:\//.test(text) || /^[A-Za-z]:$/.test(text);
}

/** Says what is wrong with an http(s) URL, or returns null. */
export function checkHttpUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "Not a URL. Write the whole address, for example https://example.com/.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return `Only http: and https: URLs can be fetched, not ${url.protocol}`;
  }
  if (url.username !== "" || url.password !== "") {
    return "A URL cannot carry a user name or password. Use auth: with secret references.";
  }
  return null;
}

/** Says what is wrong with an IANA time zone name, or returns null. */
export function checkTimeZone(text: string): string | null {
  try {
    new Intl.DateTimeFormat("en", { timeZone: text });
    return null;
  } catch {
    return `Unknown time zone ${JSON.stringify(text)}. Use an IANA name such as Asia/Ho_Chi_Minh or UTC.`;
  }
}

// --- Placeholders -----------------------------------------------------------

/**
 * Finds `{name}` placeholders. `{{` and `}}` are literal braces.
 * `errors` lists malformed uses such as a lone `{`.
 */
export function scanPlaceholders(text: string): { names: string[]; errors: string[] } {
  const names: string[] = [];
  const errors: string[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "{") {
      if (text[i + 1] === "{") {
        i += 2;
        continue;
      }
      const end = text.indexOf("}", i + 1);
      const name = end === -1 ? "" : text.slice(i + 1, end);
      if (end === -1 || !/^[a-z][a-z0-9_]*$/.test(name)) {
        errors.push("A { starts a placeholder such as {input}. Write {{ for a literal brace.");
        i += 1;
        continue;
      }
      names.push(name);
      i = end + 1;
      continue;
    }
    if (ch === "}") {
      if (text[i + 1] === "}") {
        i += 2;
        continue;
      }
      errors.push("A } without a matching {. Write }} for a literal brace.");
    }
    i += 1;
  }
  return { names, errors };
}

/** Says what is wrong with the placeholders in a string, or returns null. */
export function checkPlaceholders(text: string, allowed: readonly string[]): string | null {
  const { names, errors } = scanPlaceholders(text);
  if (errors.length > 0) return errors[0] as string;
  for (const name of names) {
    if (!allowed.includes(name)) {
      const list = allowed.length === 0 ? "No placeholders are allowed here." : `Allowed here: ${allowed.map((a) => `{${a}}`).join(", ")}.`;
      return `Unknown placeholder {${name}}. ${list}`;
    }
  }
  return null;
}

export const TOOL_COMMAND_PLACEHOLDERS = ["input", "output", "output_base", "output_dir", "path", "url", "media_type"] as const;
export const TOOL_OUTPUT_PLACEHOLDERS = ["path"] as const;
export const RUN_PLACEHOLDERS = ["project_dir", "run_id", "routine", "step", "status"] as const;

// --- Cron -------------------------------------------------------------------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

interface CronField {
  name: string;
  min: number;
  max: number;
  names?: { list: string[]; first: number };
}

const CRON_FIELDS: CronField[] = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12, names: { list: MONTHS, first: 1 } },
  { name: "day of week", min: 0, max: 7, names: { list: DAYS, first: 0 } },
];

function cronNumber(text: string, field: CronField): number | null {
  if (/^[0-9]+$/.test(text)) return Number(text);
  if (field.names) {
    const index = field.names.list.indexOf(text.toLowerCase());
    if (index !== -1) return index + field.names.first;
  }
  return null;
}

/** Says what is wrong with a five-field cron expression, or returns null. */
export function checkCron(expression: string): string | null {
  const fields = expression.trim().split(/\s+/);
  if (expression.trim().startsWith("@")) {
    return "Nicknames such as @daily are not supported. Write the five fields, for example 0 0 * * *.";
  }
  if (fields.length !== 5) {
    return `A cron expression has five fields (minute, hour, day of month, month, day of week); this one has ${fields.length}.`;
  }
  for (let i = 0; i < 5; i++) {
    const field = CRON_FIELDS[i] as CronField;
    const text = fields[i] as string;
    for (const item of text.split(",")) {
      const problem = checkCronItem(item, field);
      if (problem) return `The ${field.name} field ${JSON.stringify(text)} is not valid: ${problem}`;
    }
  }
  return null;
}

function checkCronItem(item: string, field: CronField): string | null {
  const [range, step, ...rest] = item.split("/");
  if (rest.length > 0 || range === undefined || range === "") return `${JSON.stringify(item)} is not a value, a range or a step.`;
  if (step !== undefined && (!/^[0-9]+$/.test(step) || Number(step) < 1)) {
    return `the step in ${JSON.stringify(item)} must be a number of 1 or more.`;
  }
  if (range === "*") return null;
  const ends = range.split("-");
  if (ends.length > 2) return `${JSON.stringify(item)} is not a value, a range or a step.`;
  const numbers: number[] = [];
  for (const end of ends) {
    const value = cronNumber(end, field);
    if (value === null) return `${JSON.stringify(end)} is not a number${field.names ? " or a name" : ""}.`;
    if (value < field.min || value > field.max) return `${value} is outside ${field.min} to ${field.max}.`;
    numbers.push(value);
  }
  if (numbers.length === 2 && (numbers[0] as number) > (numbers[1] as number)) {
    return `the range ${JSON.stringify(range)} runs backwards.`;
  }
  return null;
}
