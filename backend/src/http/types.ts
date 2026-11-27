import type { AppConfig } from "../config";
import type { Db } from "../db/client";

export type AppEnv = { Variables: { userId: string } };

export interface AppDeps {
  db: Db;
  config: AppConfig;
}
