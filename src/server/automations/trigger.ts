import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueue } from "@/server/jobs";

export type TriggerType = "lead_created" | "form_submitted" | "lead_stage_changed" | "manual" | "schedule";

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  lead_created: "Neuer Lead",
  form_submitted: "Formular abgeschickt",
  lead_stage_changed: "Lead wechselt die Phase",
  manual: "Manuell gestartet",
  schedule: "Nach Zeitplan",
};

/**
 * Löst alle aktiven Automatisierungen eines Workspaces für ein Ereignis aus.
 * eventKey macht den Aufruf idempotent: derselbe Event startet jede Automatisierung höchstens einmal.
 */
export async function fireTrigger(
  workspaceId: string,
  type: TriggerType,
  payload: Record<string, unknown>,
  eventKey: string,
): Promise<string[]> {
  const autos = await db
    .select()
    .from(schema.automations)
    .where(and(eq(schema.automations.workspaceId, workspaceId), eq(schema.automations.triggerType, type), eq(schema.automations.status, "active")));
  const runIds: string[] = [];
  for (const a of autos) {
    if (type === "lead_stage_changed") {
      const want = (a.triggerConfig as { toStage?: string }).toStage;
      if (want && want !== payload.toStageName) continue;
    }
    runIds.push(...(await startRun(a, payload, eventKey, false)));
  }
  return runIds;
}

export async function startRun(
  automation: typeof schema.automations.$inferSelect,
  payload: Record<string, unknown>,
  eventKey: string,
  isTest: boolean,
): Promise<string[]> {
  const inserted = await db
    .insert(schema.automationRuns)
    .values({
      workspaceId: automation.workspaceId,
      automationId: automation.id,
      idempotencyKey: eventKey,
      payload,
      stepsSnapshot: automation.steps,
      isTest,
    })
    .onConflictDoNothing()
    .returning({ id: schema.automationRuns.id });
  if (!inserted[0]) return []; // doppeltes Ereignis
  await enqueue("run_automation", { runId: inserted[0].id }, { workspaceId: automation.workspaceId, dedupeKey: `run:${inserted[0].id}:0` });
  return [inserted[0].id];
}
