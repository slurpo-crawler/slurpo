// Secret references: `${env:NAME}` and `${file:path}`. The project file never
// holds a password or token, only a reference to one. A reference is resolved
// when a command needs the value, and the value travels inside a Secret so it
// cannot be printed or logged by accident.
// See docs/spec/project-file.md, section 10.

import { readFileSync } from "node:fs";
import path from "node:path";
import { inspect } from "node:util";
import { checkPath, ENV_NAME_PATTERN } from "./values.ts";

export type SecretPart =
  | { kind: "text"; text: string }
  | { kind: "env"; name: string; raw: string }
  | { kind: "file"; path: string; raw: string };

export type ParsedSecret = { ok: true; parts: SecretPart[] } | { ok: false; error: string };

const PROVIDERS = ["env", "file"];

/** Splits a secret string into literal text and references. `$${` is a literal `${`. */
export function parseSecretString(text: string): ParsedSecret {
  const parts: SecretPart[] = [];
  let literal = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("$${", i)) {
      literal += "${";
      i += 3;
      continue;
    }
    if (text.startsWith("${", i)) {
      const end = text.indexOf("}", i);
      if (end === -1) return { ok: false, error: 'A "${" is never closed. Write "$${" for a literal "${".' };
      const raw = text.slice(i, end + 1);
      const body = text.slice(i + 2, end);
      const colon = body.indexOf(":");
      const provider = colon === -1 ? body : body.slice(0, colon);
      const argument = colon === -1 ? "" : body.slice(colon + 1);
      if (!PROVIDERS.includes(provider)) {
        return { ok: false, error: `${raw} is not a secret reference. Use \${env:NAME} or \${file:path}.` };
      }
      if (literal !== "") {
        parts.push({ kind: "text", text: literal });
        literal = "";
      }
      if (provider === "env") {
        if (!ENV_NAME_PATTERN.test(argument)) {
          return { ok: false, error: `${raw} does not name an environment variable. Use letters, digits and _.` };
        }
        parts.push({ kind: "env", name: argument, raw });
      } else {
        const problem = checkPath(argument);
        if (problem) return { ok: false, error: `${raw}: ${problem}` };
        parts.push({ kind: "file", path: argument, raw });
      }
      i = end + 1;
      continue;
    }
    literal += text[i];
    i += 1;
  }
  if (literal !== "") parts.push({ kind: "text", text: literal });
  return { ok: true, parts };
}

/** True when the string holds something that looks like a reference, valid or not. */
export function mentionsReference(text: string): boolean {
  return /(^|[^$])\$\{(env|file):/.test(text);
}

/** How many references a secret string holds, and whether it is nothing but one reference. */
export function describeSecretString(text: string): { references: number; onlyOneReference: boolean } | null {
  const parsed = parseSecretString(text);
  if (!parsed.ok) return null;
  const references = parsed.parts.filter((part) => part.kind !== "text").length;
  return { references, onlyOneReference: references === 1 && parsed.parts.length === 1 };
}

/**
 * A resolved secret. It prints as `[secret]` whatever you do to it; only
 * `reveal()` gives the value, at the one place that sends it over the wire.
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return "[secret]";
  }

  toJSON(): string {
    return "[secret]";
  }

  [inspect.custom](): string {
    return "[secret]";
  }
}

/** A reference that could not be resolved. The message names the reference, never a value. */
export class SecretError extends Error {
  readonly reference: string;

  constructor(reference: string, reason: string) {
    super(`${reference} ${reason}`);
    this.name = "SecretError";
    this.reference = reference;
  }
}

export interface SecretSources {
  env: Readonly<Record<string, string | undefined>>;
  /** The project folder; `${file:…}` paths are relative to it. */
  projectDir: string;
}

/** Resolves every reference in a secret string. Throws SecretError when one is missing. */
export function resolveSecretString(text: string, sources: SecretSources): Secret {
  const parsed = parseSecretString(text);
  if (!parsed.ok) throw new SecretError(text, `is not valid: ${parsed.error}`);
  let value = "";
  for (const part of parsed.parts) {
    if (part.kind === "text") {
      value += part.text;
    } else if (part.kind === "env") {
      const found = sources.env[part.name];
      if (found === undefined || found === "") {
        throw new SecretError(part.raw, "is not set: the environment variable is missing or empty.");
      }
      value += found;
    } else {
      const file = path.resolve(sources.projectDir, part.path);
      let content: string;
      try {
        content = readFileSync(file, "utf8");
      } catch {
        throw new SecretError(part.raw, "cannot be read: the file is missing or not readable.");
      }
      value += content.replace(/\r?\n$/, "");
    }
  }
  return new Secret(value);
}
