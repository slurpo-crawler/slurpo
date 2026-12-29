import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const UN = JSON.parse(readFileSync(new URL("./unassigned15.json", import.meta.url), "utf8"));
const UNASSIGNED = new RegExp("[" + UN.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join("") + "]", "gu");
export const NAMING_VERSION = 1;
const TYPES = {
  "text/html": ["html", "htm"],
  "application/xhtml+xml": ["xhtml", "xht", "html", "htm"],
  "text/css": ["css"],
  "text/javascript": ["js", "mjs", "cjs"],
  "application/json": ["json", "map", "webmanifest", "geojson", "jsonld"],
  "application/manifest+json": ["webmanifest", "json"],
  "application/ld+json": ["jsonld", "json"],
  "application/xml": ["xml", "rss", "atom", "xsl", "xslt", "xsd", "rdf", "kml", "gpx", "svg"],
  "application/rss+xml": ["rss", "xml"],
  "application/atom+xml": ["atom", "xml"],
  "application/wasm": ["wasm"],
  "image/jpeg": ["jpg", "jpeg", "jpe", "jfif"],
  "image/png": ["png", "apng"],
  "image/apng": ["apng", "png"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
  "image/avif": ["avif"],
  "image/heic": ["heic", "heif"],
  "image/svg+xml": ["svg", "svgz"],
  "image/x-icon": ["ico", "cur"],
  "image/bmp": ["bmp", "dib"],
  "image/tiff": ["tif", "tiff"],
  "font/woff": ["woff"],
  "font/woff2": ["woff2"],
  "font/ttf": ["ttf", "otf"],
  "font/otf": ["otf", "ttf"],
  "application/vnd.ms-fontobject": ["eot"],
  "audio/mpeg": ["mp3", "mpga", "mp2"],
  "audio/mp4": ["m4a", "mp4", "m4b"],
  "audio/aac": ["aac"],
  "audio/ogg": ["ogg", "oga", "opus"],
  "audio/wav": ["wav"],
  "audio/flac": ["flac"],
  "audio/webm": ["weba", "webm"],
  "video/mp4": ["mp4", "m4v"],
  "video/webm": ["webm"],
  "video/ogg": ["ogv", "ogg"],
  "video/quicktime": ["mov", "qt"],
  "video/mp2t": ["ts", "m2ts"],
  "application/vnd.apple.mpegurl": ["m3u8", "m3u"],
  "text/vtt": ["vtt"],
  "application/pdf": ["pdf"],
  "application/epub+zip": ["epub"],
  "application/rtf": ["rtf"],
  "application/msword": ["doc", "dot"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
  "text/csv": ["csv"],
  "text/markdown": ["md", "markdown"],
  "text/calendar": ["ics"],
  "application/zip": ["zip", "jar", "apk", "epub", "docx", "xlsx", "pptx", "odt", "ods", "odp", "cbz", "kmz", "xpi"],
  "application/gzip": ["gz", "tgz", "svgz"],
  "application/x-tar": ["tar"],
  "application/x-7z-compressed": ["7z"],
  "application/vnd.rar": ["rar", "cbr"],
  "application/x-bzip2": ["bz2", "tbz2"],
  "application/x-xz": ["xz", "txz"],
};
const ALIASES = {
  "application/javascript": "text/javascript", "application/x-javascript": "text/javascript", "application/ecmascript": "text/javascript", "text/ecmascript": "text/javascript", "text/x-javascript": "text/javascript",
  "text/json": "application/json", "text/xml": "application/xml",
  "image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg", "image/x-png": "image/png", "image/vnd.microsoft.icon": "image/x-icon", "image/ico": "image/x-icon", "image/x-ms-bmp": "image/bmp", "image/heif": "image/heic", "image/svg": "image/svg+xml",
  "application/font-woff": "font/woff", "application/x-font-woff": "font/woff", "application/font-woff2": "font/woff2", "application/x-font-ttf": "font/ttf", "application/x-font-truetype": "font/ttf", "font/sfnt": "font/ttf", "application/x-font-otf": "font/otf", "application/x-font-opentype": "font/otf",
  "audio/mp3": "audio/mpeg", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4", "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "audio/x-flac": "audio/flac", "application/ogg": "audio/ogg", "video/x-m4v": "video/mp4",
  "application/x-mpegurl": "application/vnd.apple.mpegurl", "audio/mpegurl": "application/vnd.apple.mpegurl", "audio/x-mpegurl": "application/vnd.apple.mpegurl",
  "application/x-pdf": "application/pdf", "text/rtf": "application/rtf", "application/csv": "text/csv", "text/x-markdown": "text/markdown",
  "application/x-zip-compressed": "application/zip", "application/x-gzip": "application/gzip", "application/x-rar-compressed": "application/vnd.rar", "application/x-rar": "application/vnd.rar",
};
export { TYPES, ALIASES };
const PAGE_EXT = new Set(["html", "htm", "xhtml", "xht"]);
export const fold = (s) => s.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC");
const bytes = (s) => Buffer.byteLength(s, "utf8");
export const hash = (s, n) => createHash("sha256").update(s, "utf8").digest("hex").slice(0, n);
const EXT = /^(.+)\.(?=[A-Za-z0-9]*[A-Za-z])([A-Za-z0-9]{1,12})$/s;
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)( *)(?=\.|$)/i;
const OWN = new Set(["_slurpo", "_generated", "_long"]);
const NAME = 200, PATH = 240, HOST = 100, QUERY = 64, ROOM = 60;

export function decode(raw) {
  const b = [];
  const src = Buffer.from(raw, "utf8");
  for (let i = 0; i < src.length; i++) {
    const h = src[i] === 0x25 ? /^[0-9A-Fa-f]{2}$/.exec(src.toString("latin1", i + 1, i + 3)) : null;
    if (h) { b.push(parseInt(h[0], 16)); i += 2; } else b.push(src[i]);
  }
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(b)); }
  catch { return raw.replace(/%([0-7][0-9A-Fa-f])/g, (_, x) => String.fromCharCode(parseInt(x, 16))); }
}
const forbid = (s) => s.normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g, "_").replace(UNASSIGNED, "_");
const device = (s) => s.replace(DEVICE, "$1$2_");
const SHORT = /^(?=[^.]{3,8}(?:\.[^.]{0,3})?$)([^.]+~[0-9]+)(?=\.|$)/;
const short = (s) => s.replace(SHORT, "$1_");
function clean(text) {
  const s = forbid(text).replace(/[ .]+$/, (t) => "_".repeat(t.length));
  return s === "" ? "_" : device(s);
}
function cut(s, maxBytes, maxUnits = Infinity) {
  let out = "", b = 0;
  for (const c of s) { b += bytes(c); if (b > maxBytes || out.length + c.length > maxUnits) break; out += c; }
  return out;
}
export function folderName(raw, isHost = false) {
  let s = fold(clean(isHost ? raw : decode(raw)));
  s = short(device(s));
  if (OWN.has(s) || (isHost && s === "index.html")) s += "_";
  if (!isHost && EXT.test(s)) s += "_";
  const max = isHost ? HOST : NAME;
  if (bytes(s) > max) s = `${cut(s, max - 13)}~${hash(raw, 12)}`;
  return s;
}
export function candidates({ url, mediaType = null, page, folder = false }) {
  const ascii = url.replace(/[^\x00-\x7f]+/g, (t) => [...Buffer.from(t, "utf8")].map((x) => "%" + x.toString(16).toUpperCase().padStart(2, "0")).join(""));
  const id = ascii.replace(/^https?:\/\//, "");
  const m = /^([^/?]*)(\/[^?]*)?(?:\?(.*))?$/s.exec(id);
  const host = folderName(m[1], true);
  const segs = (m[2] ?? "/").slice(1).split("/");
  const query = m[3];
  const last = segs.pop();
  const slash = last === "";
  let type = mediaType ? mediaType.split(";")[0].trim().toLowerCase() : "";
  type = ALIASES[type] ?? type;
  page ??= type === "text/html" || type === "application/xhtml+xml";
  if (page && type !== "application/xhtml+xml") type = "text/html";
  const dirs = [host, ...segs.map((s) => folderName(s))];
  let text = slash ? "index" : clean(decode(last));
  const e = EXT.exec(text);
  if (page && !slash && !e && folder) { dirs.push(folderName(last)); text = "index"; }
  let stem = text, ext;
  const has = e?.[2].toLowerCase();
  let ok, dflt;
  if (TYPES[type]) { ok = TYPES[type].includes(has); dflt = TYPES[type][0]; }
  else if (type === "text/plain") { ok = has !== undefined && !PAGE_EXT.has(has); dflt = "txt"; }
  else { ok = has !== undefined; dflt = "bin"; }
  if (e && ok) { stem = e[1]; ext = e[2]; } else ext = dflt;
  if (query !== undefined) {
    const q = forbid(decode(query));
    stem += "@" + (bytes(q) > QUERY ? hash(query, 12) : q);
  }
  if (!stem.includes(".")) stem = short(stem);
  const dir = dirs.join("/");
  let plain = `${stem}.${ext}`;
  const looksMarked = /~([0-9a-f]{12}|[0-9a-f]{24})$/.test(fold(stem));
  const tooLong = bytes(plain) > NAME || dir.length + 1 + plain.length > PATH;
  plain = `${dir}/${plain}`;
  const exact = plain === `${host}/${[...segs, last].map(decode).join("/")}${slash ? `index.${ext}` : ""}`;
  const marked = (n) => {
    const tail = `~${hash(id, n)}.${ext}`;
    let d = dir, room = PATH - d.length - 1;
    if (room < ROOM) { d = `${host}/_long`; room = PATH - d.length - 1; }
    return `${d}/${cut(stem, NAME - tail.length, room - tail.length)}${tail}`;
  };
  return { id, plain, paths: [...(looksMarked || tooLong ? [] : [plain]), marked(12), marked(24)], rank: [slash && query === undefined ? 0 : 1, exact ? 0 : 1, id] };
}
/** Rank: smaller flags win, then the greater id. */
export const before = (a, b) => a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] > b[2];
/** taken: Map key -> {c, level, settled}. */
export function claim(taken, c, level = 0) {
  for (; level < c.paths.length; level++) {
    const key = fold(c.paths[level]);
    const h = taken.get(key);
    if (h?.c.id === c.id) return;
    if (!h) { taken.set(key, { c, level, settled: false }); return; }
    if (!h.settled && before(c.rank, h.c.rank)) { taken.set(key, { c, level, settled: false }); claim(taken, h.c, h.level + 1); return; }
  }
  throw new Error("no free path for " + c.id);
}
export function assign(inputs) {
  const taken = new Map();
  for (const i of inputs) claim(taken, candidates(i));
  const out = new Map(); for (const h of taken.values()) out.set(h.c.id, h.c.paths[h.level]);
  return out;
}
