// Deterministic synthetic crawl data: everything about URL number `id` can be recomputed from `id`.
export const TOTAL = 500_000;      // URL rows in the full database
export const FETCHED = 400_000;    // pages fetched; the rest stay queued
export const MENU = 5;             // ids 1..5 are linked from every page
export const QUEUED = 0, DONE = 1;

export function mix(a) {           // 32-bit integer hash
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b);
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35);
  return (a ^ (a >>> 16)) >>> 0;
}
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; return mix(s) / 4294967296; };
}
const WORDS = 'ghost story night river house old summer train window garden letter silver mountain forest winter child village road moon paper stone lantern'.split(' ');
const HOSTS = Array.from({ length: 20 }, (_, i) => i === 0 ? 'www.example-stories.test' : `cdn${i}.example-assets-${i}.test`);
export const BIG_HOST = HOSTS[0];
export function host(id) {         // 70% on one host
  const h = mix(id);
  return h % 10 < 7 ? HOSTS[0] : HOSTS[1 + (mix(h) % 19)];
}
function slug(seed, length) {
  let s = '', a = seed;
  while (s.length < length) { a = mix(a + 1); s += WORDS[a % WORDS.length] + '-'; }
  return s.slice(0, length);
}
export function url(id) {          // 60 to 120 characters
  const head = `https://${host(id)}/`, tail = `-${id}/`;
  const want = 60 + (mix(id ^ 0x5555) % 61);
  return head + slug(id, Math.max(1, want - head.length - tail.length)) + tail;
}
export function path(id) {         // 40 to 100 characters
  const head = `${host(id)}/`, tail = `-${id}/index.html`;
  const want = 40 + (mix(id ^ 0x3333) % 61);
  return head + slug(id ^ 0x7777, Math.max(1, want - head.length - tail.length)) + tail;
}
export function hash(id) {
  const b = Buffer.allocUnsafe(32);
  for (let i = 0; i < 8; i++) b.writeUInt32LE(mix(id * 8 + i), i * 4);
  return b;
}
// Targets of page p. `known` is the highest id discovered so far; new ids are known+1, known+2.
export function targets(p, known, cap) {
  const r = rng(p * 2654435761);
  const n = 12 + (p & 1);
  const out = [];
  for (let i = 1; i <= MENU; i++) out.push(i);
  for (let i = 0, next = known; i < 2 && next < cap; i++) out.push(++next);
  while (out.length < n) {
    // half: skewed to old pages (log-uniform); half: near the current page
    const t = r() < 0.5 ? Math.floor(known ** r()) : Math.max(1, Math.min(known, p + Math.floor((r() - 0.5) * 2000)));
    out.push(Math.max(1, t));
  }
  return out;
}
