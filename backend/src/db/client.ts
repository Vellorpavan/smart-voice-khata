import postgres, { type Sql } from "postgres";

export type Db = Sql<Record<string, unknown>>;
export type Executor = Db;

export function createDb(url: string, options: { max?: number } = {}): Db {
  return postgres(url, {
    max: options.max ?? 10,
    onnotice: () => {
      // Postgres NOTICE chatter is noise in tests and dev logs.
    },
  }) as Db;
}
