// From one URL to the short list of paths it may get. See docs/spec/naming.md,
// sections 2 and 3; the step numbers in the comments are those of section 3.
//
// Everything here is a pure function of its arguments. It reads no file,
// database, clock, locale or operating-system setting, and its result does not
// depend on the Unicode version of the running Node: see `replaceForbidden`.

import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { EXTENSION, fold } from "./fold.ts";
import { defaultExtension, extensionFits, usualMediaType } from "./media-types.ts";
import { replaceUnassigned } from "./unassigned.ts";

/** Raised with any change to the steps, the limits or the tables that can change a name. Stored with the site. */
export const NAMING_VERSION = 1;

// The limits of section 2. Fixed numbers, not settings.
/** One file or folder name, in UTF-8 bytes. */
const MAX_NAME_BYTES = 200;
/** The host folder, in UTF-8 bytes. */
const MAX_HOST_BYTES = 100;
/** The whole relative path, in UTF-16 code units, which is how Windows counts. */
const MAX_PATH_UNITS = 240;
/** Query text before it becomes a hash, in UTF-8 bytes. */
const MAX_QUERY_BYTES = 64;
/** What a folder must leave for the file name, in UTF-16 code units. */
const MIN_ROOM_UNITS = 60;
/** Characters of a hash, and those of the last candidate. */
const SHORT_HASH = 12;
const LONG_HASH = 24;

export interface CandidateInput {
  /** The normalised URL. */
  url: string;
  /** The media type of the saved answer, in any spelling. Null when the server sent none. */
  mediaType: string | null;
  /** True when Slurpo treats the answer as an HTML page. */
  page: boolean;
  /** The site's `ambiguous_as_folder`. */
  folder: boolean;
}

/**
 * What decides between two URLs that want one path, in this order: the URL
 * path ends in `/` and there is no query; the plain path is the URL spelled
 * out; the naming id. Compare two with `outranks`.
 */
export type Rank = [endsInSlash: boolean, exact: boolean, id: string];

export interface Candidates {
  /** The naming id: the URL without its scheme. */
  id: string;
  /** In order of preference: the plain path unless there is none, then the marked paths with 12 and with 24 hash characters. */
  paths: string[];
  rank: Rank;
}

const utf8Length = (text: string): number => Buffer.byteLength(text, "utf8");

const hash = (text: string, length: number): string => createHash("sha256").update(text, "utf8").digest("hex").slice(0, length);

/**
 * Step 1. The URL without its scheme, which the `http` and the `https` version
 * of a URL share. A normalised URL is ASCII, so the encoding is a safety net.
 */
export function namingId(url: string): string {
  return url.replace(/[^\0-\x7F]+/g, percentEncode).replace(/^https?:\/\//, "");
}

function percentEncode(text: string): string {
  return Array.from(Buffer.from(text, "utf8"), (byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`).join("");
}

/** Step 3. Turns every `%XX` into its byte, once. When that is not UTF-8, only `%00` to `%7F` are decoded. */
function decode(text: string): string {
  const bytes = Buffer.from(
    text.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))),
    "latin1",
  );
  if (isUtf8(bytes)) return bytes.toString("utf8");
  return text.replace(/%([0-7][0-9A-Fa-f])/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters a file name must not hold.
const FORBIDDEN = /[<>:"/\\|?*\x00-\x1F\x7F-\x9F]/g;

/**
 * Step 4, rules 1 and 2: Unicode form NFC, and `_` for what a file name cannot
 * hold.
 *
 * The unassigned code points go first, although the specification names NFC
 * first. With the data of Unicode 15.0 the order makes no difference: neither
 * an unassigned code point nor `_` composes or changes places with anything.
 * With newer data it does, because some of those code points have become
 * letters and marks that compose. What is left after the replacement was all
 * assigned in 15.0, and Unicode never changes the normal form of such a text.
 */
function replaceForbidden(text: string): string {
  return replaceUnassigned(text).normalize("NFC").replace(FORBIDDEN, "_");
}

const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?=\.|$)/i;

/** Step 4, rule 5. Windows opens a device for these names, whatever follows the first dot. */
function escapeDevice(name: string): string {
  return name.replace(DEVICE, "$&_");
}

const SHORT_NAME = /^(?=[^.]{3,8}(?:\.[^.]{0,3})?$)[^.]+~[0-9]+(?=\.|$)/;

/** Step 5, rule 3. Windows may use `progra~1` as a second name for a longer one. */
function escapeShortName(name: string): string {
  return name.replace(SHORT_NAME, "$&_");
}

/** Step 4, for one decoded segment. */
function clean(text: string): string {
  const name = replaceForbidden(text).replace(/[ .]+$/, (run) => "_".repeat(run.length));
  return name === "" ? "_" : escapeDevice(name);
}

/** The longest start of a text that ends between two code points and fits both limits. */
function cut(text: string, maxBytes: number, maxUnits: number = Number.POSITIVE_INFINITY): string {
  let bytes = 0;
  let units = 0;
  for (const char of text) {
    bytes += utf8Length(char);
    if (bytes > maxBytes || units + char.length > maxUnits) break;
    units += char.length;
  }
  return text.slice(0, units);
}

/** Folder names that Slurpo uses itself. */
const OWN_FOLDERS: ReadonlySet<string> = new Set(["_slurpo", "_generated", "_long"]);

/** Step 5, from the cleaned text on. `source` is the segment as it stands in the naming id. */
function toFolder(cleaned: string, source: string, isHost: boolean): string {
  let name = escapeShortName(escapeDevice(fold(cleaned)));
  if (OWN_FOLDERS.has(name) || (isHost && name === "index.html")) name += "_";
  if (!isHost && EXTENSION.test(name)) name += "_";
  const limit = isHost ? MAX_HOST_BYTES : MAX_NAME_BYTES;
  if (utf8Length(name) <= limit) return name;
  return `${cut(name, limit - 1 - SHORT_HASH)}~${hash(source, SHORT_HASH)}`;
}

const folderName = (segment: string): string => toFolder(clean(decode(segment)), segment, false);

/** Step 6. The host text is not decoded. */
const hostFolder = (host: string): string => toFolder(clean(host), host, true);

/** Step 9. What the query adds to the stem. */
function queryPart(query: string): string {
  const text = replaceForbidden(decode(query));
  return `@${utf8Length(text) > MAX_QUERY_BYTES ? hash(query, SHORT_HASH) : text}`;
}

/** The end of a folded stem that looks like the mark of a marked path. */
const MARK = /~(?:[0-9a-f]{12}|[0-9a-f]{24})$/;

/** The paths a URL may get, in order of preference, and its rank. */
export function candidates(input: CandidateInput): Candidates {
  const id = namingId(input.url);
  let type = usualMediaType(input.mediaType);
  if (input.page && type !== "application/xhtml+xml") type = "text/html";

  // Step 2. Splitting comes before decoding, so `%2F` never makes a folder.
  const [, hostText, pathText = "", query] = /^([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$/s.exec(id) as unknown as [string, string, string?, string?];
  const segments = pathText.split("/");
  const last = segments.at(-1) as string;
  const host = hostFolder(hostText);
  const folders = [host, ...segments.slice(0, -1).map(folderName)];

  // Steps 7 and 8.
  let text = last === "" ? "index" : clean(decode(last));
  let split = EXTENSION.exec(text);
  if (input.page && input.folder && last !== "" && split === null) {
    folders.push(folderName(last));
    text = "index";
  }
  if (split !== null && !extensionFits(type, split[2] as string)) split = null;
  let stem = split?.[1] ?? text;
  const extension = split?.[2] ?? defaultExtension(type);

  // Steps 9 and 10.
  if (query !== undefined) stem += queryPart(query);
  if (!stem.includes(".")) stem = escapeShortName(stem);
  const folder = folders.join("/");
  const name = `${stem}.${extension}`;
  const plain = `${folder}/${name}`;
  const usable = utf8Length(name) <= MAX_NAME_BYTES && plain.length <= MAX_PATH_UNITS && !MARK.test(fold(stem));

  const marked = (length: number): string => markedPath(folder, host, stem, `~${hash(id, length)}.${extension}`);
  const spelledOut = `${host}/${segments.map(decode).join("/")}${last === "" ? `index.${extension}` : ""}`;
  return {
    id,
    paths: [...(usable ? [plain] : []), marked(SHORT_HASH), marked(LONG_HASH)],
    rank: [last === "" && query === undefined, spelledOut === plain, id],
  };
}

/** Step 11. */
function markedPath(folder: string, host: string, stem: string, tail: string): string {
  let parent = folder;
  if (MAX_PATH_UNITS - parent.length - 1 < MIN_ROOM_UNITS) parent = `${host}/_long`;
  const room = MAX_PATH_UNITS - parent.length - 1;
  return `${parent}/${cut(stem, MAX_NAME_BYTES - tail.length, room - tail.length)}${tail}`;
}

/** Section 5, "Rank": true when `a` gets a path that `b` wants too. Two different naming ids never tie. */
export function outranks(a: Rank, b: Rank): boolean {
  if (a[0] !== b[0]) return a[0];
  if (a[1] !== b[1]) return a[1];
  return a[2] > b[2]; // naming ids are ASCII, so code units compare as bytes
}
