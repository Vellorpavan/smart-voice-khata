import type { AppConfig } from "../config";
import type { Db } from "../db/client";
import type { AuthProvider } from "../auth/provider";
import type { OutboxHub } from "../data/outbox";
import type { VoiceProviderBundle } from "../voice/types";

export type AppEnv = { Variables: { userId: string } };

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /**
   * Optional provider override. Production passes nothing and the real Google
   * provider is constructed from config; tests inject a deterministic fake so
   * the entire sign-in path is exercised without Google's servers.
   */
  providers?: { google?: AuthProvider };
  outboxHub?: OutboxHub;
  voice?: VoiceProviderBundle;
}
