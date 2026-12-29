// Random URLs that provoke trouble, for the properties of docs/spec/naming.md,
// section 12. The sequence is fixed by its seed, so a failure repeats. Not a
// test file.

import type { SavedUrl } from "./memory-claims.ts";

/** Mulberry32: a small generator that gives the same numbers everywhere. */
export class Random {
  #state: number;

  constructor(seed: number) {
    this.#state = seed;
  }

  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  below(limit: number): number {
    return Math.floor(this.next() * limit);
  }

  pick<T>(items: readonly T[]): T {
    return items[this.below(items.length)] as T;
  }

  shuffled<T>(items: readonly T[]): T[] {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [list[i], list[j]] = [list[j] as T, list[i] as T];
    }
    return list;
  }
}

const encoded = (text: string): string => encodeURIComponent(text);

/** Pieces of a segment, percent-encoded as a normalised URL holds them. */
const PIECES = [
  ...["a", "A", "b", "B", "-", "1", "2", "_", "@", ".", ".", "~", "~1", "~12", "%20", "%20", "%2F", "%3A", "%5C", "%2E", "%25E9", "%00"],
  ...["html", "htm", "js", "JPG", "jpg", "tar.gz", "index", "con", "NUL", "com1", "Lpt9", "_long", "_slurpo", "_generated"],
  ...["abcdefabcdef", "~0123456789ab", "~0123456789ABCDEF01234567"],
  // One letter in NFC, in NFD and as a capital; then bytes that are not UTF-8.
  ...["ệ", "e\u0323\u0302", "Ệ", "\u0301"].map(encoded),
  ...["%E9", "%ED%A0%80"],
  // Letters whose case or form is special: sharp s, sigma, dotted I, dotless i, long s, a ligature, the Kelvin sign, iota below.
  ...["ß", "ẞ", "ss", "Σ", "σ", "ς", "Α", "İ", "ı", "ſ", "ﬀ", "\u212A", "ǆ", "ǅ", "\u0345", "ŉ", "¹"].map(encoded),
  // Unassigned in Unicode 15.0, and assigned to letters and marks that compose since; a non-character; an emoji; a direction mark.
  ...["\u0378", "\u{105D2}\u0307", "\u{113C2}\u{113C2}", "\u1C89", "\uFFFF", "\u{1F600}", "\u202E"].map(encoded),
  // Long runs.
  ...["x".repeat(70), encoded("ệ").repeat(40), encoded("σ").repeat(60), "x".repeat(190)],
];

/** For a crowded site: few segments, most of which lead to the names `a`, `a_` and `index`. */
const FEW = ["", "a", "A", "a.html", "A.html", "a.HTML", "a_", "a.", "a%20", "a%2F", "a_.html", "index", "Index", "index.html", "%E1%BA%A1", "a%CC%A3"];
const FEW_FOLDERS = ["", "", "", "a/", "A/"];

const HOSTS = ["h.example", "h", "h.example:8080", "h.example_8080", "con", "index.html", "_slurpo", "[::1]", `${"h".repeat(60)}.${"i".repeat(60)}`];

const MEDIA_TYPES = ["text/html", "application/xhtml+xml", "text/plain", "application/octet-stream", "image/jpeg", "text/javascript", null];
const FEW_MEDIA_TYPES = ["text/html", "text/html", "text/html", "text/plain", null];

export function randomUrl(random: Random, crowded: boolean): string {
  const segment = (): string => (crowded ? random.pick(FEW) : Array.from({ length: random.below(4) }, () => random.pick(PIECES)).join(""));
  const folders = crowded ? random.pick(FEW_FOLDERS) : Array.from({ length: random.below(4) }, () => `${segment()}/`).join("");
  const query = random.next() < (crowded ? 0.05 : 0.2) ? `?${segment()}` : "";
  return `${random.pick(["http", "https"])}://${crowded ? "h.example" : random.pick(HOSTS)}/${folders}${segment()}${query}`;
}

/** Up to `count` answers whose URLs all have different naming ids. */
export function randomSite(random: Random, count: number, crowded: boolean): SavedUrl[] {
  const site = new Map<string, SavedUrl>();
  for (let i = 0; i < count; i++) {
    const url = randomUrl(random, crowded);
    const id = url.replace(/^https?:\/\//, "");
    if (!site.has(id)) site.set(id, { url, mediaType: random.pick(crowded ? FEW_MEDIA_TYPES : MEDIA_TYPES) });
  }
  return [...site.values()];
}
