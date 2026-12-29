CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value ANY
) STRICT, WITHOUT ROWID;

CREATE TABLE hosts (
  id         INTEGER PRIMARY KEY,
  host       TEXT    NOT NULL UNIQUE,
  delay_ms   INTEGER,
  not_before INTEGER,
  backoffs   INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE robots (
  host_id       INTEGER NOT NULL,
  scheme        TEXT    NOT NULL,
  status        INTEGER,
  body          BLOB,
  fetched_at    INTEGER NOT NULL,
  etag          TEXT,
  last_modified TEXT,
  PRIMARY KEY (host_id, scheme)
) STRICT, WITHOUT ROWID;

CREATE TABLE urls (
  id              INTEGER PRIMARY KEY,
  url             TEXT    NOT NULL UNIQUE,
  host_id         INTEGER NOT NULL,
  kind            INTEGER NOT NULL,
  state           INTEGER NOT NULL,
  due             INTEGER,
  depth           INTEGER NOT NULL,
  hops            INTEGER NOT NULL DEFAULT 0,
  via_id          INTEGER,
  reason          TEXT,
  error           TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  status          INTEGER,
  target_id       INTEGER,
  etag            TEXT,
  last_modified   TEXT,
  sitemap_lastmod TEXT,
  media_type      TEXT,
  charset         TEXT,
  store           INTEGER,
  hash            BLOB,
  size            INTEGER,
  path            TEXT,
  links_key       TEXT,
  out_hash        BLOB,
  out_size        INTEGER,
  discovered_at   INTEGER NOT NULL,
  fetched_at      INTEGER,
  localized_at    INTEGER,
  run             INTEGER
) STRICT;
CREATE INDEX urls_due    ON urls(due, host_id, depth, id) WHERE due IS NOT NULL;
CREATE INDEX urls_state  ON urls(state);
CREATE INDEX urls_target ON urls(target_id) WHERE target_id IS NOT NULL;

CREATE TABLE links (
  from_id INTEGER NOT NULL,
  seq     INTEGER NOT NULL,
  to_id   INTEGER NOT NULL,
  kind    INTEGER NOT NULL,
  PRIMARY KEY (from_id, seq)
) STRICT, WITHOUT ROWID;
CREATE INDEX links_to ON links(to_id);

CREATE TABLE paths (
  key     TEXT    PRIMARY KEY,
  path    TEXT    NOT NULL,
  url_id  INTEGER NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0
) STRICT, WITHOUT ROWID;

CREATE TABLE runs (
  id         INTEGER PRIMARY KEY,
  command    TEXT    NOT NULL,
  run_id     TEXT,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER,
  outcome    TEXT,
  pid        INTEGER NOT NULL,
  hostname   TEXT    NOT NULL,
  version    TEXT    NOT NULL
) STRICT;

CREATE VIEW files AS
SELECT id AS url_id, url, kind, media_type, charset, path,
       CASE store WHEN 2 THEN out_hash ELSE hash END AS hash,
       CASE store WHEN 2 THEN out_size ELSE size END AS size,
       store, hash AS source_hash, size AS source_size,
       fetched_at, localized_at
FROM urls
WHERE path IS NOT NULL
  AND ((store = 1 AND hash IS NOT NULL) OR (store = 2 AND out_hash IS NOT NULL));
