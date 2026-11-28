import path from "node:path";
import { createConduit } from "./app.js";
import { loadConfig, ROOT, type Config } from "./config.js";

try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  // No .env: the checks below explain what is missing.
}

let cfg: Config;
try {
  cfg = loadConfig();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const conduit = createConduit(cfg);
conduit.server.on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${cfg.port} is already in use. Stop the other server, or set PORT.` : e.message);
  process.exit(1);
});
conduit.server.listen(cfg.port, cfg.host, () => {
  console.log(`Conduit MC on http://localhost:${cfg.port}`);
  console.log(`Classifier: ${cfg.anthropicApiKey ? `${cfg.classifierModel} with keyword fallback` : "keywords only (no ANTHROPIC_API_KEY)"}`);
});

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    setTimeout(() => process.exit(0), 1500).unref();
    void conduit.close().then(() => process.exit(0));
  });
