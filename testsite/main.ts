// `npm run testsite`: serve the test website for looking at by hand.
// Usage: node testsite/main.ts [--port N]

import { DEFAULT_PORT, startTestsite } from "./server.ts";

const portFlag = process.argv.indexOf("--port");
const port = portFlag === -1 ? DEFAULT_PORT : Number(process.argv[portFlag + 1]);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("Usage: node testsite/main.ts [--port N]");
  process.exit(2);
}

try {
  const site = await startTestsite({ port });
  console.log(`Slurpo test website: ${site.url}/_scenarios`);
  console.log(`Scenarios: ${site.scenarios.join(", ")}`);
  console.log("Press Ctrl-C to stop.");
  const stop = (): void => {
    site.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;
  console.error(code === "EADDRINUSE" ? `Port ${port} is already in use. Try --port with another number.` : String(error));
  process.exit(1);
}
