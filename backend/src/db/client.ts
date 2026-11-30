import postgres, { type Sql } from "postgres";

export type Db = Sql<Record<string, unknown>>;
export type Executor = Db;

export function createDb(url: string, options: { max?: number } = {}): Db {
  const isSupabase = url.includes("supabase.co") || url.includes("supabase.com");
  const isPooler = url.includes(":6543");
  return postgres(url, {
    max: options.max ?? 10,
    ...(isSupabase && !url.includes("sslmode=disable") ? { ssl: "require" as const } : {}),
    ...(isPooler ? { prepare: false } : {}),
    onnotice: () => {
      // Postgres NOTICE chatter is noise in tests and dev logs.
    },
  }) as Db;
}
