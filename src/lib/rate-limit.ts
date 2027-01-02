import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Fixed-Window-Limiter mit gemeinsamem Speicher in Postgres (Tabelle rate_limits).
 * Mehrere Serverinstanzen teilen so dieselben Zähler. Fällt die Datenbank aus,
 * greift ein Limiter im Speicher, damit Login und Formulare geschützt bleiben.
 */
const memory = new Map<string, { count: number; resetAt: number }>();

function memoryLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const b = memory.get(key);
  if (!b || b.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowMs });
    if (memory.size > 10_000) for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
    return { ok: true, retryAfterSec: 0 };
  }
  b.count += 1;
  return { ok: b.count <= limit, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}

export async function rateLimit(key: string, limit: number, windowMs: number): Promise<{ ok: boolean; retryAfterSec: number }> {
  try {
    const res = await db.execute(sql`
      insert into rate_limits (key, count, reset_at)
      values (${key}, 1, now() + (${windowMs} * interval '1 millisecond'))
      on conflict (key) do update set
        count = case when rate_limits.reset_at <= now() then 1 else rate_limits.count + 1 end,
        reset_at = case when rate_limits.reset_at <= now() then excluded.reset_at else rate_limits.reset_at end
      returning count, extract(epoch from (reset_at - now())) as retry_sec
    `);
    const row = res.rows[0] as { count: number; retry_sec: string | number };
    // Abgelaufene Einträge gelegentlich entfernen.
    if (Math.random() < 0.01) void db.execute(sql`delete from rate_limits where reset_at < now() - interval '1 day'`).catch(() => {});
    return { ok: Number(row.count) <= limit, retryAfterSec: Math.max(1, Math.ceil(Number(row.retry_sec))) };
  } catch (e) {
    console.error("[rate-limit] Datenbank nicht erreichbar, nutze Speicher:", (e as Error).message);
    return memoryLimit(key, limit, windowMs);
  }
}

export async function resetRateLimits() {
  memory.clear();
  await db.execute(sql`delete from rate_limits`);
}
