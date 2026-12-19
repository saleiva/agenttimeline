import { timingSafeEqual } from 'node:crypto';

export const env = {
  get databaseUrl() {
    return process.env.DATABASE_URL || undefined;
  },
  get ingestToken() {
    return process.env.INGEST_TOKEN || undefined;
  },
  get ignoreSkills(): Set<string> {
    return new Set(
      (process.env.IGNORE_SKILLS ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
  },
  get orphanTimeoutMinutes() {
    const n = Number(process.env.ORPHAN_TIMEOUT_MINUTES);
    return Number.isFinite(n) && n > 0 ? n : 120;
  },
};

/** Constant-time check of a presented secret against INGEST_TOKEN. */
export function tokenMatches(presented: string | null | undefined): boolean {
  const expected = env.ingestToken;
  if (!expected || !presented) return false;
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
