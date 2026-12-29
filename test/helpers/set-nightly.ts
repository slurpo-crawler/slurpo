// Loaded by `npm run test:nightly` before every test file. The nightly tests
// are the files named `*.nightly.ts` under test/: the ones too slow for every
// push, such as the crawl of 50,000 pages and the store's benchmark. Code they
// share with the ordinary tests can ask `isNightly()`.
process.env.SLURPO_TEST_NIGHTLY = "1";
