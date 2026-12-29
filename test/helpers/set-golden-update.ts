// Loaded by `npm run golden:update` before every test file. It makes
// `matchGolden` write the golden trees of test/golden/ again where it would
// otherwise compare with them.
process.env.SLURPO_GOLDEN_UPDATE = "1";
