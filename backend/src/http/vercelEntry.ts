import { loadConfig } from "../config";
import { OutboxHub } from "../data/outbox";
import { createDb } from "../db/client";
import { createApp } from "./app";

const config = loadConfig();
const db = createDb(config.databaseUrl, { max: 3 });
export default createApp({ db, config, outboxHub: new OutboxHub() });
