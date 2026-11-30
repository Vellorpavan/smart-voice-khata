import { Hono } from "hono";
import { loadConfig } from "./backend/src/config";
import { OutboxHub } from "./backend/src/data/outbox";
import { createDb } from "./backend/src/db/client";
import { createApp } from "./backend/src/http/app";

const config = loadConfig();
const db = createDb(config.databaseUrl, { max: 3 });
const app = new Hono();
app.route("/", createApp({ db, config, outboxHub: new OutboxHub() }));

export default app;
