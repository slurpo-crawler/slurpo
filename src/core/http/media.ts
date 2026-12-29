// The media type of an answer (docs/spec/urls-and-rules.md, section 11, "What
// counts as a page"), in its usual spelling (docs/spec/naming.md, section 4).
// This is the one place where another spelling is replaced, before the type is
// stored or compared.

/**
 * naming.md, section 4, "Other spellings": the usual type, and what it is also
 * sent as.
 *
 * TODO(package 1): this table belongs to `naming/media-types.ts`. When that
 * file is merged, delete the table and the function below it, and import
 * `usualMediaType` from there. The signature is the same (engine.md, section
 * 1). Until then a test compares this copy with the table in naming.md.
 */
const OTHER_SPELLINGS: Record<string, readonly string[]> = {
  "text/javascript": ["application/javascript", "application/x-javascript", "application/ecmascript", "text/ecmascript", "text/x-javascript"],
  "application/json": ["text/json"],
  "application/xml": ["text/xml"],
  "image/jpeg": ["image/jpg", "image/pjpeg"],
  "image/png": ["image/x-png"],
  "image/x-icon": ["image/vnd.microsoft.icon", "image/ico"],
  "image/bmp": ["image/x-ms-bmp"],
  "image/heic": ["image/heif"],
  "image/svg+xml": ["image/svg"],
  "font/woff": ["application/font-woff", "application/x-font-woff"],
  "font/woff2": ["application/font-woff2"],
  "font/ttf": ["application/x-font-ttf", "application/x-font-truetype", "font/sfnt"],
  "font/otf": ["application/x-font-otf", "application/x-font-opentype"],
  "audio/mpeg": ["audio/mp3"],
  "audio/mp4": ["audio/x-m4a", "audio/m4a"],
  "audio/wav": ["audio/x-wav", "audio/wave"],
  "audio/flac": ["audio/x-flac"],
  "audio/ogg": ["application/ogg"],
  "video/mp4": ["video/x-m4v"],
  "application/vnd.apple.mpegurl": ["application/x-mpegurl", "audio/mpegurl", "audio/x-mpegurl"],
  "application/pdf": ["application/x-pdf"],
  "application/rtf": ["text/rtf"],
  "text/csv": ["application/csv"],
  "text/markdown": ["text/x-markdown"],
  "application/zip": ["application/x-zip-compressed"],
  "application/gzip": ["application/x-gzip"],
  "application/vnd.rar": ["application/x-rar-compressed", "application/x-rar"],
};
const USUAL = new Map(Object.entries(OTHER_SPELLINGS).flatMap(([usual, others]) => others.map((other) => [other, usual] as const)));

function usualMediaType(type: string | null): string | null {
  return type === null ? null : (USUAL.get(type) ?? type);
}

/** How many bytes `mediaTypeOf` looks at. The caller holds back this many when the header is missing. */
export const SNIFF_BYTES = 512;

const MEDIA_TYPE = /^[a-z0-9!#$%&'+.^_`|~-]+\/[a-z0-9!#$%&'*+.^_`|~-]+$/;
const HTML_START = /^[\t\n\f\r ]*<(?:!doctype html|html|head|body|title|meta|script|!--)/i;

/** The start of a body as text. A byte order mark says which encoding it is in, and is left out. */
function startAsText(bytes: Uint8Array): string {
  const start = bytes.subarray(0, SNIFF_BYTES);
  let encoding = "utf-8";
  if (start[0] === 0xff && start[1] === 0xfe) encoding = "utf-16le";
  else if (start[0] === 0xfe && start[1] === 0xff) encoding = "utf-16be";
  return new TextDecoder(encoding).decode(start);
}

/**
 * The media type of an answer, or null when there is none. `contentType` is
 * the header as received, `first512` the first bytes of the decoded body (or
 * all of a shorter one), and `urlPath` the path of the URL without its query.
 * The bytes and the path are looked at only when the header is missing or is
 * not a media type.
 */
export function mediaTypeOf(contentType: string | null, first512: Uint8Array, urlPath: string): string | null {
  const written = (contentType ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (MEDIA_TYPE.test(written)) return usualMediaType(written);
  if (HTML_START.test(startAsText(first512))) return "text/html";
  return /\.css$/i.test(urlPath) ? "text/css" : null;
}
