// The write pattern of docs/spec/state-store.md: claim, path claim, save. Three transactions per URL, nothing batched.
import { DatabaseSync } from 'node:sqlite';
import * as L from './lib.mjs';
import * as d from './data.mjs';
import { SCHEMA } from './schema-final.mjs';
export { L, d };

export function open(file, o = {}) {
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=OFF');
  db.exec(`PRAGMA synchronous=${o.sync ?? 'NORMAL'}`);
  db.exec(`PRAGMA checkpoint_fullfsync=${o.ckfull ?? 1}`);
  const cache = o.cacheKiB ?? 65536;
  if (cache) db.exec(`PRAGMA cache_size=-${cache}`);
  db.exec(`PRAGMA wal_autocheckpoint=${o.autockpt ?? 1000}; PRAGMA journal_size_limit=${o.jsl ?? 67108864}`);
  return db;
}
export function create(file, o) {
  L.remove(file);
  const db = open(file, o);
  db.exec('PRAGMA application_id=0x534C5550');
  db.exec(SCHEMA);
  return db;
}
export const kindOf = (id) => (d.mix(id ^ 0x99) % 5 === 0 ? 2 : 1);   // one URL in five is a needed file
export const linkCount = (p) => 12 + (p & 1);
const fold = (p) => p.normalize('NFC').toLowerCase();

export class Crawler {
  constructor(db, cap = Infinity) {
    this.db = db; this.cap = cap;
    const q = (s) => db.prepare(s);
    this.s = {
      head: q('SELECT id, ((kinds & 2) = 0) AS page_only, depth FROM urls WHERE due = 1 AND host_id = ? ORDER BY ((kinds & 2) = 0), depth, id LIMIT 1'),
      claim: q('UPDATE urls SET due = 2 WHERE id = ? AND due = 1 RETURNING *'),
      holder: q('SELECT * FROM paths WHERE key = ?'),
      held: q('SELECT * FROM paths WHERE url_id = ?'),
      take: q('INSERT INTO paths (key, path, url_id, candidate, media_type, page, run, wanted) VALUES (?, ?, ?, 0, ?, 1, 1, NULL)'),
      setPath: q('UPDATE urls SET path = ? WHERE id = ?'),
      save: q(`UPDATE urls SET state = 1, due = NULL, store = 2, hash = ?, size = ?, media_type = ?, charset = ?, etag = ?, last_modified = NULL,
        fetched_at = ?, outcome = 'saved', status = 200, attempts = 1, marks = 0, run = 1, links_key = 'k1' WHERE id = ? AND due = 2`),
      find: q('SELECT * FROM urls WHERE url = ?'),
      host: q('SELECT id FROM hosts WHERE host = ?'),
      newHost: q('INSERT INTO hosts (host) VALUES (?)'),
      insert: q(`INSERT INTO urls (url, host_id, kinds, state, due, depth, chain, hops, via_id, source, reason, rule, discovered_at)
        VALUES (?, ?, ?, 0, 1, ?, 0, 0, ?, ?, 'in-scope', 0, ?) RETURNING *`),
      merge: q('UPDATE urls SET kinds = ?, depth = ?, redo = ? WHERE id = ?'),
      unlink: q('DELETE FROM links WHERE from_id = ?'),
      link: q('INSERT INTO links (from_id, seq, to_id, code, flags) VALUES (?, ?, ?, 1, ?)'),
    };
    this.known = q('SELECT coalesce(max(id), 0) v FROM urls').get().v;
    this.urls = 0; this.links = 0; this.saved = 0; this.merged = 0;
    this.ms = [0, 0, 0];
    if (this.known === 0) this.tx(() => { for (let i = 1; i <= d.MENU; i++) this.discover(i, 0, null, 1); });
    this.hosts = q('SELECT id FROM hosts').all().map((h) => h.id);
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    const r = fn();
    this.db.exec('COMMIT');
    return r;
  }
  discover(t, depth, via, source) {
    const u = d.url(t), kinds = kindOf(t);
    let row = this.s.find.get(u);
    if (!row) {
      const host = d.host(t);
      let h = this.s.host.get(host)?.id;
      if (h === undefined) { h = Number(this.s.newHost.run(host).lastInsertRowid); this.hosts?.push(h); }
      row = this.s.insert.get(u, h, kinds, depth, via, source, Date.now());
      this.known = row.id; this.urls++;
    } else if (row.depth > depth || (row.kinds | kinds) !== row.kinds) {
      this.s.merge.run(row.kinds | kinds, Math.min(row.depth, depth), row.links_key === null ? row.redo : 1, row.id);
      this.merged++;
    }
    return row.id;
  }
  claimNext(ready = this.hosts) {
    return this.tx(() => {
      let best = null;
      for (const h of ready) {
        const x = this.s.head.get(h);
        if (x && (!best || (x.page_only - best.page_only || x.depth - best.depth || x.id - best.id) < 0)) best = x;
      }
      return best && this.s.claim.get(best.id);
    });
  }
  claimPath(id) {
    const path = d.path(id), key = fold(path);
    this.tx(() => {
      if (this.s.held.get(id)) return;          // claimed before a kill
      this.s.holder.get(key);
      this.s.take.run(key, path, id, 'text/html');
      this.s.setPath.run(path, id);
    });
  }
  save(row) {
    const p = row.id;
    this.tx(() => {
      this.s.save.run(d.hash(p), 1000 + (p % 90000), 'text/html', 'utf-8', p % 3 ? null : `"${p.toString(16)}-etag"`, Date.now(), p);
      this.s.unlink.run(p);
      const list = d.targets(p, this.known, this.cap);
      for (let seq = 0; seq < list.length; seq++) {
        const to = this.discover(list[seq], row.depth + 1, p, 2);
        this.s.link.run(p, seq, to, kindOf(to) === 2 ? 1 : 0);
        this.links++;
      }
    });
    this.saved++;
  }
  // One whole URL. Returns its id, or null when the queue is empty.
  step() {
    const a = performance.now();
    const row = this.claimNext();
    if (!row) return null;
    const b = performance.now();
    this.claimPath(row.id);
    const c = performance.now();
    this.save(row);
    this.ms[0] += b - a; this.ms[1] += c - b; this.ms[2] += performance.now() - c;
    return row.id;
  }
}

// The checkpoint policy of section 14: every 60 s a passive one, and RESTART when the WAL has more than 16,384 frames.
export function checkpointer(db, everyMs = 60_000) {
  const stats = { passive: 0, passiveMaxMs: 0, restarts: 0, restartMaxMs: 0, restartBusy: 0, framesMax: 0 };
  let last = performance.now();
  return {
    stats,
    tick() {
      const now = performance.now();
      if (now - last < everyMs) return;
      last = now;
      const r = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
      stats.passive++;
      stats.passiveMaxMs = Math.max(stats.passiveMaxMs, Math.round(performance.now() - now));
      stats.framesMax = Math.max(stats.framesMax, r.log);
      if (r.log <= 16384) return;
      const t = performance.now();
      db.exec('PRAGMA busy_timeout=1000');
      const x = db.prepare('PRAGMA wal_checkpoint(RESTART)').get();
      db.exec('PRAGMA busy_timeout=5000');
      stats.restarts++; stats.restartBusy += x.busy;
      stats.restartMaxMs = Math.max(stats.restartMaxMs, Math.round(performance.now() - t));
    },
  };
}
