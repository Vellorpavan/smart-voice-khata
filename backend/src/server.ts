import { loadConfig } from "./config";
import { OutboxHub } from "./data/outbox";
import { createDb } from "./db/client";
import { migrate } from "./db/migrate";
import { createApp } from "./http/app";

const config = loadConfig();
const db = createDb(config.databaseUrl);

const migrationsDir = new URL("../migrations", import.meta.url).pathname;
const applied = await migrate(db, migrationsDir);
if (applied.length > 0) {
  console.log(`Applied migrations: ${applied.join(", ")}`);
}

const outboxHub = new OutboxHub();
const app = createApp({ db, config, outboxHub });
const server = Bun.serve({ port: config.port, fetch: app.fetch });

// Fallback outbox poller for any undelivered rows left after a restart.
const outboxTimer = setInterval(() => {
  void outboxHub.publishPending(db).catch((err) => {
    const name = err instanceof Error ? err.name : "Error";
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[outbox] ${name}: ${msg}`);
  });
}, 2000);

console.log(`khata api listening on http://localhost:${server.port} (${config.env})`);
if (config.authProvider === "dev") {
  console.warn("AUTH_PROVIDER=dev — development login stub is active.");
}

const shutdown = async (): Promise<void> => {
  clearInterval(outboxTimer);
  await server.stop();
  await db.end({ timeout: 5 });
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
