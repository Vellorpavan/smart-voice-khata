import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Db } from "./client";

/**
 * Minimal, forward-only migration runner. Each file is applied once inside a
 * transaction and recorded in schema_migrations. No down migrations in MVP —
 * rollback is a restored snapshot (documented in STATE.md).
 */
export async function migrate(db: Db, dir = "migrations"): Promise<string[]> {
  await db`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const applied: string[] = [];

  for (const file of files) {
    const existing = await db`SELECT 1 FROM schema_migrations WHERE version = ${file}`;
    if (existing.length > 0) continue;
    const sql = await readFile(join(dir, file), "utf8");
    await db.begin(async (tx) => {
      await tx.unsafe(sql);
      await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
    });
    applied.push(file);
  }

  return applied;
}
