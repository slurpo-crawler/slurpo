// node final-crash-writer.mjs file sync sitemapFirst: crawls until killed. Says which URL was saved, after the commit.
import { writeSync } from 'node:fs';
import * as F from './final-lib.mjs';
const [file, sync, sitemap] = process.argv.slice(2);
const db = F.open(file, { sync });
const c = new F.Crawler(db);
if (+sitemap) {
  // One transaction of 50,000 new URLs and 50,000 link rows, from a URL claimed for it.
  const row = c.claimNext();
  writeSync(1, `map-begin ${row.id}\n`);
  c.tx(() => {
    const first = c.known + 1;
    db.prepare("UPDATE urls SET state = 2, due = NULL, outcome = 'saved', links_key = 'k1' WHERE id = ?").run(row.id);
    for (let i = 0; i < 50_000; i++) c.s.link.run(row.id, i, c.discover(first + i, 1, row.id, 5), 8);
  });
  writeSync(1, `map-commit ${row.id}\n`);
}
for (;;) writeSync(1, `saved ${c.step()}\n`);
