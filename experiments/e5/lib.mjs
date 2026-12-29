import { DatabaseSync } from 'node:sqlite';
import { rmSync, statSync } from 'node:fs';
import { loadavg } from 'node:os';
import { LINKS, URLS } from './schema.mjs';
import * as d from './data.mjs';

export const OUT = new URL('./out/', import.meta.url).pathname;

export function open(file, o = {}) {
  const db = new DatabaseSync(file, { timeout: o.busy ?? 5000 });
  db.exec('PRAGMA journal_mode=WAL');
  db.exec(`PRAGMA synchronous=${o.sync ?? 'NORMAL'}`);
  if (o.cacheKiB) db.exec(`PRAGMA cache_size=-${o.cacheKiB}`);
  if (o.autockpt !== undefined) db.exec(`PRAGMA wal_autocheckpoint=${o.autockpt}`);
  if (o.jsl !== undefined) db.exec(`PRAGMA journal_size_limit=${o.jsl}`);
  if (o.fullfsync) db.exec('PRAGMA fullfsync=ON; PRAGMA checkpoint_fullfsync=ON');
  return db;
}
export function create(file, variant = 'norowid', o = {}) {
  remove(file);
  const db = open(file, o);
  db.exec(URLS + LINKS[variant]);
  return db;
}
export function remove(file) {
  for (const s of ['', '-wal', '-shm']) rmSync(file + s, { force: true });
}
export const size = (f) => { try { return statSync(f).size; } catch { return 0; } };
export const load = () => loadavg()[0].toFixed(1);

// Writes what a crawler writes for one fetched page: discover, record links, update the row.
export class Writer {
  constructor(db, cap = Infinity) {
    this.db = db; this.cap = cap;
    this.ins = db.prepare('INSERT OR IGNORE INTO urls (url, host, kind, state, depth, discovered_at) VALUES (?, ?, ?, ?, ?, ?)');
    this.get = db.prepare('SELECT id FROM urls WHERE url = ?');
    this.link = db.prepare('INSERT INTO links (from_id, seq, to_id, kind) VALUES (?, ?, ?, ?)');
    this.done = db.prepare('UPDATE urls SET state = ?, attempts = attempts + 1, status = 200, etag = ?, media_type = ?, charset = ?, hash = ?, size = ?, path = ?, fetched_at = ? WHERE id = ?');
    this.known = db.prepare('SELECT coalesce(max(id), 0) v FROM urls').get().v;
    this.page = db.prepare('SELECT coalesce(max(from_id), 0) v FROM links').get().v + 1;
    this.urls = 0; this.links = 0; this.updates = 0; this.tag = 0;
    if (this.known === 0) {
      db.exec('BEGIN');
      for (let i = 1; i <= d.MENU; i++) this.discover(i);
      db.exec('COMMIT');
    }
  }
  discover(id) {
    const u = d.url(id);
    const r = this.ins.run(u, d.host(id), 1, d.QUEUED, 2, this.tag);
    if (r.changes) { this.urls++; this.known = Number(r.lastInsertRowid); return this.known; }
    return this.get.get(u).id;
  }
  doPage() {
    const p = this.page++;
    const list = d.targets(p, this.known, this.cap);
    const ids = list.map((t) => this.discover(t));
    for (let s = 0; s < ids.length; s++) { this.link.run(p, s, ids[s], 1); this.links++; }
    this.done.run(d.DONE, p % 3 ? null : `"${p.toString(16)}-etag"`, 'text/html', 'utf-8', d.hash(p), 1000 + (p % 90000), d.path(p), this.tag || 1_750_000_000 + p, p);
    this.updates++;
  }
  get rows() { return this.urls + this.links + this.updates; }
  // One transaction of at least `n` written rows, ending on a page boundary.
  batch(n, maxPage = Infinity) {
    const start = this.rows;
    this.db.exec('BEGIN IMMEDIATE');
    while (this.rows - start < n && this.page <= maxPage) this.doPage();
    this.db.exec('COMMIT');
  }
}
