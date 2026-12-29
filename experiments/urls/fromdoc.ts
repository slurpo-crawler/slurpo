export type Rejection = "bad-url" | "bad-scheme" | "credentials" | "too-long";

const MAX_URL_LENGTH = 2000;
const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

function tidy(part: string): string {
  return part
    .replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => {
      const char = String.fromCharCode(Number.parseInt(hex, 16));
      return UNRESERVED.test(char) ? char : `%${hex.toUpperCase()}`;
    })
    .replace(/[^\x21-\x7E]/gu, (char) => encodeURIComponent(char))
    .replace(/\^/g, "%5E");
}

export function normalise(text: string, base?: string): { url: string } | { error: Rejection } {
  const trimmed = text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, "");
  const scheme = /^([A-Za-z][A-Za-z0-9+.\-]*):/.exec(trimmed)?.[1];
  if (scheme !== undefined && !/^https?$/i.test(scheme)) return { error: "bad-scheme" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed, base);
  } catch {
    return { error: "bad-url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { error: "bad-scheme" };
  if (parsed.username !== "" || parsed.password !== "") return { error: "credentials" };
  const url = `${parsed.protocol}//${parsed.host}${tidy(parsed.pathname)}${tidy(parsed.search)}`;
  return url.length > MAX_URL_LENGTH ? { error: "too-long" } : { url };
}

export function robotsRuleMatches(rule: string, target: string): boolean {
  const toEnd = rule.endsWith("$");
  const parts = (toEnd ? rule.slice(0, -1) : rule).split("*");
  const first = parts[0] as string;
  if (!target.startsWith(first)) return false;
  let at = first.length;
  if (parts.length === 1) return !toEnd || at === target.length;
  for (const part of parts.slice(1, -1)) {
    const found = target.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  const last = parts.at(-1) as string;
  if (toEnd) return target.length - last.length >= at && target.endsWith(last);
  return target.indexOf(last, at) !== -1;
}
