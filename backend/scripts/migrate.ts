import { loadConfig } from "../src/config";
import { createDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";

const config = loadConfig();
const db = createDb(config.databaseUrl, { max: 1 });

const applied = await migrate(db, new URL("../migrations", import.meta.url).pathname);
console.log(applied.length > 0 ? `Applied: ${applied.join(", ")}` : "No pending migrations.");

await db.end({ timeout: 5 });
