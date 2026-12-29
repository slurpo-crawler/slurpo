// Media types and the file extensions that fit them. See docs/spec/naming.md,
// section 4. The tables are part of naming version 1: adding a type changes
// names, but only of URLs that have no stored path yet.
// test/naming/media-types.test.ts compares them with the specification.
//
// This file imports only `EXTENSION`.

import { EXTENSION } from "./fold.ts";

/** Each usual media type with the extensions that fit it. The first one is the default. */
const TYPES: ReadonlyMap<string, readonly string[]> = new Map([
  ["text/html", ["html", "htm"]],
  ["application/xhtml+xml", ["xhtml", "xht", "html", "htm"]],
  ["text/css", ["css"]],
  ["text/javascript", ["js", "mjs", "cjs"]],
  ["application/json", ["json", "map", "webmanifest", "geojson", "jsonld"]],
  ["application/manifest+json", ["webmanifest", "json"]],
  ["application/ld+json", ["jsonld", "json"]],
  ["application/xml", ["xml", "rss", "atom", "xsl", "xslt", "xsd", "rdf", "kml", "gpx", "svg"]],
  ["application/rss+xml", ["rss", "xml"]],
  ["application/atom+xml", ["atom", "xml"]],
  ["application/wasm", ["wasm"]],
  ["image/jpeg", ["jpg", "jpeg", "jpe", "jfif"]],
  ["image/png", ["png", "apng"]],
  ["image/apng", ["apng", "png"]],
  ["image/gif", ["gif"]],
  ["image/webp", ["webp"]],
  ["image/avif", ["avif"]],
  ["image/heic", ["heic", "heif"]],
  ["image/svg+xml", ["svg", "svgz"]],
  ["image/x-icon", ["ico", "cur"]],
  ["image/bmp", ["bmp", "dib"]],
  ["image/tiff", ["tif", "tiff"]],
  ["font/woff", ["woff"]],
  ["font/woff2", ["woff2"]],
  ["font/ttf", ["ttf", "otf"]],
  ["font/otf", ["otf", "ttf"]],
  ["application/vnd.ms-fontobject", ["eot"]],
  ["audio/mpeg", ["mp3", "mpga", "mp2"]],
  ["audio/mp4", ["m4a", "mp4", "m4b"]],
  ["audio/aac", ["aac"]],
  ["audio/ogg", ["ogg", "oga", "opus"]],
  ["audio/wav", ["wav"]],
  ["audio/flac", ["flac"]],
  ["audio/webm", ["weba", "webm"]],
  ["video/mp4", ["mp4", "m4v"]],
  ["video/webm", ["webm"]],
  ["video/ogg", ["ogv", "ogg"]],
  ["video/quicktime", ["mov", "qt"]],
  ["video/mp2t", ["ts", "m2ts"]],
  ["application/vnd.apple.mpegurl", ["m3u8", "m3u"]],
  ["text/vtt", ["vtt"]],
  ["application/pdf", ["pdf"]],
  ["application/epub+zip", ["epub"]],
  ["application/rtf", ["rtf"]],
  ["application/msword", ["doc", "dot"]],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ["docx"]],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ["xlsx"]],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation", ["pptx"]],
  ["text/csv", ["csv"]],
  ["text/markdown", ["md", "markdown"]],
  ["text/calendar", ["ics"]],
  ["application/zip", ["zip", "jar", "apk", "epub", "docx", "xlsx", "pptx", "odt", "ods", "odp", "cbz", "kmz", "xpi"]],
  ["application/gzip", ["gz", "tgz", "svgz"]],
  ["application/x-tar", ["tar"]],
  ["application/x-7z-compressed", ["7z"]],
  ["application/vnd.rar", ["rar", "cbr"]],
  ["application/x-bzip2", ["bz2", "tbz2"]],
  ["application/x-xz", ["xz", "txz"]],
]);

/** Each usual media type with the other spellings it is sent as. */
const OTHER_SPELLINGS: [usual: string, others: string[]][] = [
  ["text/javascript", ["application/javascript", "application/x-javascript", "application/ecmascript", "text/ecmascript", "text/x-javascript"]],
  ["application/json", ["text/json"]],
  ["application/xml", ["text/xml"]],
  ["image/jpeg", ["image/jpg", "image/pjpeg"]],
  ["image/png", ["image/x-png"]],
  ["image/x-icon", ["image/vnd.microsoft.icon", "image/ico"]],
  ["image/bmp", ["image/x-ms-bmp"]],
  ["image/heic", ["image/heif"]],
  ["image/svg+xml", ["image/svg"]],
  ["font/woff", ["application/font-woff", "application/x-font-woff"]],
  ["font/woff2", ["application/font-woff2"]],
  ["font/ttf", ["application/x-font-ttf", "application/x-font-truetype", "font/sfnt"]],
  ["font/otf", ["application/x-font-otf", "application/x-font-opentype"]],
  ["audio/mpeg", ["audio/mp3"]],
  ["audio/mp4", ["audio/x-m4a", "audio/m4a"]],
  ["audio/wav", ["audio/x-wav", "audio/wave"]],
  ["audio/flac", ["audio/x-flac"]],
  ["audio/ogg", ["application/ogg"]],
  ["video/mp4", ["video/x-m4v"]],
  ["application/vnd.apple.mpegurl", ["application/x-mpegurl", "audio/mpegurl", "audio/x-mpegurl"]],
  ["application/pdf", ["application/x-pdf"]],
  ["application/rtf", ["text/rtf"]],
  ["text/csv", ["application/csv"]],
  ["text/markdown", ["text/x-markdown"]],
  ["application/zip", ["application/x-zip-compressed"]],
  ["application/gzip", ["application/x-gzip"]],
  ["application/vnd.rar", ["application/x-rar-compressed", "application/x-rar"]],
];

const USUAL: ReadonlyMap<string, string> = new Map(OTHER_SPELLINGS.flatMap(([usual, others]) => others.map((other) => [other, usual])));

/** The extensions of a page. A plain-text answer never gets one, because a browser would then run it as a page. */
const PAGE_EXTENSIONS: ReadonlySet<string> = new Set(["html", "htm", "xhtml", "xht"]);

/**
 * The usual spelling of a media type: without parameters, trimmed, in lower
 * case, and with another spelling replaced. Null when there is none. Applying
 * it twice gives what it gives once.
 */
export function usualMediaType(type: string | null): string | null {
  const bare = (type ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return bare === "" ? null : (USUAL.get(bare) ?? bare);
}

/** True for the two media types that Slurpo treats as an HTML page. */
export function isPage(mediaType: string | null): boolean {
  const type = usualMediaType(mediaType);
  return type === "text/html" || type === "application/xhtml+xml";
}

/** True when a name with this extension may keep it for an answer of this type. The type is in its usual spelling. */
export function extensionFits(type: string | null, extension: string): boolean {
  const lower = extension.toLowerCase();
  const fitting = type === null ? undefined : TYPES.get(type);
  if (fitting !== undefined) return fitting.includes(lower);
  return type !== "text/plain" || !PAGE_EXTENSIONS.has(lower);
}

/** The extension that is added when the name has none that fits. The type is in its usual spelling. */
export function defaultExtension(type: string | null): string {
  if (type === "text/plain") return "txt";
  return (type === null ? undefined : TYPES.get(type)?.[0]) ?? "bin";
}

/**
 * The table read backwards. An extension belongs to the type it is the default
 * of, and otherwise to the first type that lists it: `xml` is
 * `application/xml`, although RSS and Atom list it too.
 */
const BY_EXTENSION: ReadonlyMap<string, string> = (() => {
  const types = new Map([["txt", "text/plain"]]);
  for (const [type, [first]] of TYPES) types.set(first as string, type);
  for (const [type, extensions] of TYPES) {
    for (const extension of extensions) if (!types.has(extension)) types.set(extension, type);
  }
  return types;
})();

/**
 * The media type to serve a file of the mirror with, from the extension of its
 * name. Takes a file name or a path with `/`. `application/octet-stream` for
 * an extension the table does not know, and for a name without one.
 */
export function mediaTypeOfExtension(name: string): string {
  const extension = EXTENSION.exec(name.slice(name.lastIndexOf("/") + 1))?.[2];
  return (extension === undefined ? undefined : BY_EXTENSION.get(extension.toLowerCase())) ?? "application/octet-stream";
}
