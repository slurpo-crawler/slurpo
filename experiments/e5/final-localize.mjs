// Marks every document as localised, as `slurpo localize` would, so that the `files` view has rows to return.
import * as F from './final-lib.mjs';
const db = F.open(`${F.L.OUT}final.db`);
const t = performance.now();
const r = db.prepare('UPDATE urls SET out_hash = hash, out_size = size, localized_at = fetched_at WHERE store = 2').run();
console.log(JSON.stringify({ localised: Number(r.changes), seconds: +((performance.now() - t) / 1000).toFixed(1) }));
db.close();
