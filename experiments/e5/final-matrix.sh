#!/bin/sh
cd "$(dirname "$0")" || exit 1
mkdir -p out; : > out/final-build.jsonl
run() { node final-build.mjs "$@" >> out/final-build.jsonl; }
drop() { rm -f "out/$1.db" "out/$1.db-wal" "out/$1.db-shm"; }
# name sync cacheKiB checkpoint_fullfsync fraction
run final NORMAL 65536 1          # the settings of the specification; kept for the later tests
run f     NORMAL 65536 0; drop f  # the same without checkpoint_fullfsync
# one setting changed at a time, on a fifth of the size
run f NORMAL 65536 1 0.2; drop f
run f NORMAL 65536 0 0.2; drop f
run f FULL   65536 1 0.2; drop f
run f FULL   65536 0 0.2; drop f
run f NORMAL 0     1 0.2; drop f
run f NORMAL 262144 1 0.2; drop f
