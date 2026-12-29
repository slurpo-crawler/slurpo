#!/bin/sh
# All the insert runs, one after another. Each prints one JSON line into out/build.jsonl.
cd "$(dirname "$0")" || exit 1
mkdir -p out; : > out/build.jsonl
run() { node build.mjs "$@" >> out/build.jsonl; }
drop() { rm -f "out/$1.db" "out/$1.db-wal" "out/$1.db-shm"; }
# name sync batch cacheKiB variant fraction fullfsync
run full  NORMAL 1000  65536            # kept: the database for the query, crash and reader tests
run rowid NORMAL 1000  65536 rowid      # kept until query.mjs has read it
for s in NORMAL FULL; do for b in 100 1000 10000; do run m $s $b 0; drop m; done; done
for b in 100 10000; do run m NORMAL $b 65536; drop m; done
run m FULL 1000 65536; drop m
run m NORMAL 1000 262144; drop m
for b in 100 1000 10000; do run m FULL $b 65536 norowid 0.1 1; drop m; run m FULL $b 65536 norowid 0.1 0; drop m; done
