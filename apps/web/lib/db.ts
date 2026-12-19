import postgres from 'postgres';
import { env } from './env';

export type Sql = postgres.Sql;

const g = globalThis as unknown as { __atSql?: Sql; __atSqlUrl?: string };

/**
 * One small pool per server instance. `prepare: false` keeps it working
 * through Supabase's transaction pooler, where prepared statements break.
 */
export function getSql(): Sql | null {
  const url = env.databaseUrl;
  if (!url) return null;
  if (!g.__atSql || g.__atSqlUrl !== url) {
    g.__atSql = postgres(url, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10 });
    g.__atSqlUrl = url;
  }
  return g.__atSql;
}
