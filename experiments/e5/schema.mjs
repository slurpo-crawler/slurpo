// The schema under test. Change it here and rerun `node run.mjs all`.
// The statements in lib.mjs and query.mjs name the columns, so a renamed column needs a change there too.
export const URLS = `
CREATE TABLE urls (
  id INTEGER PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  host TEXT NOT NULL,
  kind INTEGER NOT NULL,
  state INTEGER NOT NULL,
  depth INTEGER NOT NULL,
  reason TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  status INTEGER,
  etag TEXT, last_modified TEXT,
  media_type TEXT, charset TEXT,
  hash BLOB, size INTEGER,
  path TEXT,
  discovered_at INTEGER, fetched_at INTEGER,
  sitemap_lastmod TEXT
);
CREATE INDEX urls_queue ON urls(state, host, id);
CREATE UNIQUE INDEX urls_path ON urls(path) WHERE path IS NOT NULL;
`;
const LINK_COLUMNS = `
  from_id INTEGER NOT NULL, seq INTEGER NOT NULL,
  to_id INTEGER NOT NULL, kind INTEGER NOT NULL,
  PRIMARY KEY (from_id, seq)`;
export const LINKS = {
  norowid: `CREATE TABLE links (${LINK_COLUMNS}) WITHOUT ROWID; CREATE INDEX links_to ON links(to_id);`,
  rowid: `CREATE TABLE links (${LINK_COLUMNS}); CREATE INDEX links_to ON links(to_id);`,
};
