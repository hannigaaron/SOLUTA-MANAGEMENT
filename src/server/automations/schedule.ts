import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { startRun } from "./trigger";

export type ScheduleConfig = { frequency?: "daily" | "weekly"; hour?: number; weekday?: number };

const TZ = "Europe/Berlin";

function berlinParts(now: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  const weekday = ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[p.weekday];
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday };
}

/** Gibt den Zeitfenster-Schlüssel zurück, wenn die Automatisierung jetzt fällig ist, sonst null. Zeitzone: Europe/Berlin. */
export function scheduleSlot(cfg: ScheduleConfig, now = new Date()): string | null {
  const t = berlinParts(now);
  const hour = Number.isInteger(cfg.hour) ? (cfg.hour as number) : 8;
  if (t.hour < hour) return null;
  if (cfg.frequency === "weekly" && t.weekday !== (cfg.weekday ?? 1)) return null;
  return `${cfg.frequency === "weekly" ? "w" : "d"}:${t.date}`;
}

/** Startet fällige Zeitplan-Automatisierungen. Der eindeutige Schlüssel pro Fenster verhindert Doppelstarts, auch bei mehreren Prozessen. */
export async function runDueSchedules(now = new Date()): Promise<number> {
  const autos = await db.select().from(schema.automations).where(and(eq(schema.automations.triggerType, "schedule"), eq(schema.automations.status, "active")));
  let started = 0;
  for (const a of autos) {
    const slot = scheduleSlot(a.triggerConfig as ScheduleConfig, now);
    if (!slot) continue;
    const ids = await startRun(a, { scheduledFor: slot }, `schedule:${a.id}:${slot}`, false);
    started += ids.length;
  }
  return started;
}
