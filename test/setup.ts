// Loaded before every test file (see the "test" script in package.json).
//
// Tests never contact a real site. This switch makes the HTTP module refuse
// every address that is not on this machine, so a test that tried would fail.
process.env.SLURPO_TEST_OFFLINE = "1";

// Output is compared with snapshots, so it must not depend on the terminal.
process.env.NO_COLOR = "1";
delete process.env.SLURPO_STATE_DIR;
