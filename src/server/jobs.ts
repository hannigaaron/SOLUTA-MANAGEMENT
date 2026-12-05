import { sql, eq } from "drizzle-orm";
import { db, schema } from "@/db";

export type Job = typeof schema.jobs.$inferSelect;
type Handler = {
  run: (job: Job) => Promise<void>;
  /** Wird aufgerufen, wenn alle Versuche aufgebraucht sind. Darf nicht still scheitern. */
  onFailed?: (job: Job, error: string) => Promise<void>;
};
const handlers = new Map<string, Handler>();

export function registerHandler(type: string, handler: Handler) {
  handlers.set(type, handler);
}

export async function enqueue(
  type: string,
  payload: Record<string, unknown>,
  opts: { workspaceId?: string; runAt?: Date; dedupeKey?: string; maxAttempts?: number } = {},
) {
  const rows = await db
    .insert(schema.jobs)
    .values({
      type,
      payload,
      workspaceId: opts.workspaceId ?? null,
      runAt: opts.runAt ?? new Date(),
      dedupeKey: opts.dedupeKey,
      maxAttempts: opts.maxAttempts ?? 4,
    })
    .onConflictDoNothing()
    .returning({ id: schema.jobs.id });
  return rows[0]?.id ?? null; // null = Duplikat, bereits eingeplant
}

const LOCK_TIMEOUT_MIN = 5;

async function claim(): Promise<Job | null> {
  const res = await db.execute(sql`
    update jobs set status = 'running', locked_at = now(), attempts = attempts + 1
    where id = (
      select id from jobs
      where (status = 'pending' and run_at <= now())
         or (status = 'running' and locked_at < now() - make_interval(mins => ${LOCK_TIMEOUT_MIN}))
      order by run_at
      limit 1
      for update skip locked
    )
    returning id, workspace_id as "workspaceId", type, payload, status, run_at as "runAt", attempts,
              max_attempts as "maxAttempts", locked_at as "lockedAt", last_error as "lastError",
              dedupe_key as "dedupeKey", created_at as "createdAt", finished_at as "finishedAt"
  `);
  return (res.rows[0] as Job | undefined) ?? null;
}

export function backoffMs(attempt: number): number {
  if (process.env.JOB_BACKOFF_MS) return Number(process.env.JOB_BACKOFF_MS);
  return Math.min(30_000 * 2 ** (attempt - 1), 3_600_000);
}

/** Verarbeitet fällige Jobs. Gibt die Anzahl bearbeiteter Jobs zurück. */
const tickers: (() => Promise<unknown>)[] = [];
/** Regelmäßige Prüfungen (z. B. fällige Zeitpläne), die bei jedem Worker-Durchlauf laufen. */
export function registerTicker(fn: () => Promise<unknown>) {
  tickers.push(fn);
}

export async function processJobs(limit = 25): Promise<number> {
  for (const t of tickers) {
    try { await t(); } catch (e) { console.error("[ticker]", e); }
  }
  let n = 0;
  while (n < limit) {
    const job = await claim();
    if (!job) break;
    n += 1;
    const handler = handlers.get(job.type);
    try {
      if (!handler) throw new Error(`Kein Handler für Job-Typ "${job.type}"`);
      await handler.run(job);
      await db.update(schema.jobs).set({ status: "done", finishedAt: new Date(), lockedAt: null, lastError: null }).where(eq(schema.jobs.id, job.id));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const permanent = e instanceof Error && e.name === "PermanentError";
      if (permanent || job.attempts >= job.maxAttempts) {
        await db.update(schema.jobs).set({ status: "failed", lastError: message, finishedAt: new Date(), lockedAt: null }).where(eq(schema.jobs.id, job.id));
        try {
          await handler?.onFailed?.(job, message);
        } catch (hookErr) {
          console.error("[jobs] onFailed-Hook fehlgeschlagen", hookErr);
        }
      } else {
        await db
          .update(schema.jobs)
          .set({ status: "pending", lastError: message, lockedAt: null, runAt: new Date(Date.now() + backoffMs(job.attempts)) })
          .where(eq(schema.jobs.id, job.id));
      }
    }
  }
  return n;
}

/** Fehler, bei denen ein erneuter Versuch nichts ändert (z. B. fehlende Konfiguration). */
export class PermanentError extends Error {
  constructor(message: string, public hint?: string) {
    super(message);
    this.name = "PermanentError";
  }
}

let started = false;
export function startWorkerLoop(intervalMs = 5000) {
  if (started) return;
  started = true;
  const tick = async () => {
    try {
      await processJobs();
    } catch (e) {
      console.error("[worker] Fehler", e);
    } finally {
      setTimeout(tick, intervalMs).unref?.();
    }
  };
  setTimeout(tick, 1000).unref?.();
}
