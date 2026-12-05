import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueue, PermanentError, registerHandler, registerTicker, type Job } from "@/server/jobs";
import { systemCtx } from "@/server/accounts";
import { audit } from "@/lib/audit";
import { ACTIONS } from "./actions";
import { startRun } from "./trigger";
import { runDueSchedules } from "./schedule";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { getPlan } from "@/lib/plans";
import { randomUUID } from "node:crypto";

const MAX_STEPS = 40;

async function finishRun(runId: string, status: "succeeded" | "failed" | "cancelled", error?: string) {
  await db.update(schema.automationRuns).set({ status, error: error ?? null, finishedAt: new Date() }).where(eq(schema.automationRuns.id, runId));
}

export async function executeRun(runId: string, attempt: number): Promise<void> {
  const [run] = await db.select().from(schema.automationRuns).where(eq(schema.automationRuns.id, runId)).limit(1);
  if (!run || ["succeeded", "failed", "cancelled"].includes(run.status)) return;

  const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, run.workspaceId)).limit(1);
  if (!ws) return finishRun(runId, "failed", "Workspace existiert nicht mehr.");

  // Not-Aus: Pausierte Workspaces führen echte Läufe nicht aus. Der Lauf bleibt erhalten und wird später fortgesetzt.
  if (ws.automationsPaused && !run.isTest) {
    await db.update(schema.automationRuns).set({ status: "waiting" }).where(eq(schema.automationRuns.id, runId));
    await enqueue("run_automation", { runId }, { workspaceId: ws.id, runAt: new Date(Date.now() + 10 * 60_000), dedupeKey: `run:${runId}:paused:${Date.now()}` });
    return;
  }

  const ctx = await systemCtx(run.workspaceId, { type: "automation", id: run.automationId });
  const steps = run.stepsSnapshot;
  await db.update(schema.automationRuns).set({ status: "running", startedAt: run.startedAt ?? new Date() }).where(eq(schema.automationRuns.id, runId));

  let i = run.currentStep;
  let guard = 0;
  while (i < steps.length) {
    if (++guard > MAX_STEPS) return finishRun(runId, "failed", "Zu viele Schritte in einem Lauf.");
    const [fresh] = await db.select({ status: schema.automationRuns.status }).from(schema.automationRuns).where(eq(schema.automationRuns.id, runId)).limit(1);
    if (fresh?.status === "cancelled") return;

    const step = steps[i];
    // Idempotenz: war der Schritt bei einem früheren Versuch schon erfolgreich, nicht erneut ausführen.
    const [done] = await db.select().from(schema.automationRunSteps).where(and(eq(schema.automationRunSteps.runId, runId), eq(schema.automationRunSteps.stepIndex, i), eq(schema.automationRunSteps.status, "succeeded"))).limit(1);
    if (done) {
      i += 1;
      await db.update(schema.automationRuns).set({ currentStep: i }).where(eq(schema.automationRuns.id, runId));
      continue;
    }

    const action = ACTIONS[step.type];
    const leadId = (run.payload as { leadId?: string }).leadId;
    const lead = leadId ? (await db.select().from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.workspaceId, run.workspaceId))).limit(1))[0] ?? null : null;
    try {
      if (!action) throw new PermanentError(`Unbekannter Schritt "${step.type}".`);
      const result = await Promise.race([
        action.run({ ctx, runId, dry: run.isTest, config: step.config, payload: run.payload, lead, workspaceName: ws.name }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Zeitlimit von 30 Sekunden überschritten.")), 30_000).unref?.()),
      ]);
      await db.insert(schema.automationRunSteps).values({ runId, workspaceId: run.workspaceId, stepIndex: i, stepType: step.type, status: result.waitMinutes ? "waiting" : result.stop ? "skipped" : "succeeded", attempt, output: result.output });
      i += 1;
      if (result.waitMinutes) {
        // Warteschritt zählt als erledigt, sobald er eingeplant ist.
        await db.update(schema.automationRunSteps).set({ status: "succeeded" }).where(and(eq(schema.automationRunSteps.runId, runId), eq(schema.automationRunSteps.stepIndex, i - 1)));
        await db.update(schema.automationRuns).set({ status: "waiting", currentStep: i }).where(eq(schema.automationRuns.id, runId));
        await enqueue("run_automation", { runId }, { workspaceId: run.workspaceId, runAt: new Date(Date.now() + result.waitMinutes * 60_000), dedupeKey: `run:${runId}:${i}` });
        return;
      }
      if (result.stop) {
        await db.update(schema.automationRuns).set({ currentStep: i }).where(eq(schema.automationRuns.id, runId));
        return finishRun(runId, "succeeded", "Beendet: Bedingung nicht erfüllt.");
      }
      await db.update(schema.automationRuns).set({ currentStep: i }).where(eq(schema.automationRuns.id, runId));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const hint = e instanceof PermanentError && e.hint ? ` ${e.hint}` : "";
      await db.insert(schema.automationRunSteps).values({ runId, workspaceId: run.workspaceId, stepIndex: i, stepType: step.type, status: "failed", attempt, error: message + hint });
      if (e instanceof PermanentError) {
        await finishRun(runId, "failed", `Schritt ${i + 1} (${action?.label ?? step.type}): ${message}${hint}`);
        await notifyFailure(run.workspaceId, run.automationId, runId, message);
        return;
      }
      throw e; // Job-Queue wiederholt mit Backoff
    }
  }
  await finishRun(runId, "succeeded");
}

async function notifyFailure(workspaceId: string, automationId: string, runId: string, error: string) {
  const [a] = await db.select({ name: schema.automations.name }).from(schema.automations).where(eq(schema.automations.id, automationId)).limit(1);
  const members = await db.select({ userId: schema.memberships.userId }).from(schema.memberships).where(and(eq(schema.memberships.workspaceId, workspaceId), sql`${schema.memberships.role} in ('owner','admin')`));
  for (const m of members) {
    await db.insert(schema.notifications).values({ workspaceId, userId: m.userId, title: `Automatisierung fehlgeschlagen: ${a?.name ?? ""}`, body: error, href: `/automations/${automationId}` });
  }
  await audit(workspaceId, { type: "automation", id: automationId }, "automation.run_failed", "run", runId, { error });
}

registerHandler("run_automation", {
  run: async (job: Job) => executeRun((job.payload as { runId: string }).runId, job.attempts),
  onFailed: async (job: Job, error: string) => {
    const runId = (job.payload as { runId: string }).runId;
    const [run] = await db.select().from(schema.automationRuns).where(eq(schema.automationRuns.id, runId)).limit(1);
    if (!run || run.status === "succeeded" || run.status === "cancelled") return;
    await finishRun(runId, "failed", `Nach ${job.attempts} Versuchen aufgegeben: ${error}`);
    await notifyFailure(run.workspaceId, run.automationId, runId, error);
  },
});

// ───────────── Verwaltung ─────────────

export async function listAutomations(ctx: Ctx) {
  return db.select().from(schema.automations).where(eq(schema.automations.workspaceId, ctx.workspaceId)).orderBy(desc(schema.automations.createdAt));
}

export async function getAutomation(ctx: Ctx, id: string) {
  const [a] = await db.select().from(schema.automations).where(and(eq(schema.automations.id, id), eq(schema.automations.workspaceId, ctx.workspaceId))).limit(1);
  return a ?? null;
}

export function validateSteps(steps: unknown): { id: string; type: string; config: Record<string, unknown> }[] {
  if (!Array.isArray(steps) || steps.length === 0) throw new UserError("Eine Automatisierung braucht mindestens einen Schritt.");
  if (steps.length > 25) throw new UserError("Maximal 25 Schritte pro Automatisierung.");
  return steps.map((s, idx) => {
    if (!s || typeof s !== "object" || typeof (s as { type?: unknown }).type !== "string") throw new UserError(`Schritt ${idx + 1} ist ungültig.`);
    const t = (s as { type: string }).type;
    if (!ACTIONS[t]) throw new UserError(`Schritt ${idx + 1}: Unbekannter Typ "${t}".`);
    const config = ((s as { config?: unknown }).config ?? {}) as Record<string, unknown>;
    if (t === "webhook" && !/^https?:\/\//i.test(String(config.url ?? ""))) throw new UserError(`Schritt ${idx + 1}: Bitte gib eine gültige Webhook-URL an (http/https).`);
    if (t === "send_email" && (!String(config.subject ?? "").trim() || !String(config.body ?? "").trim())) throw new UserError(`Schritt ${idx + 1}: E-Mail braucht Betreff und Text.`);
    return { id: (s as { id?: string }).id ?? randomUUID(), type: t, config };
  });
}

export async function saveAutomation(
  ctx: Ctx,
  input: { id?: string; name: string; description?: string; triggerType: string; triggerConfig?: Record<string, unknown>; steps: unknown; templateKey?: string; createdBy?: string },
) {
  assertCan(ctx.role, "automations:write");
  if (!["lead_created", "form_submitted", "lead_stage_changed", "manual", "schedule"].includes(input.triggerType)) throw new UserError("Unbekannter Auslöser.");
  const name = input.name.trim();
  if (!name) throw new UserError("Bitte gib der Automatisierung einen Namen.");
  const steps = validateSteps(input.steps);
  if (input.id) {
    const res = await db.update(schema.automations).set({ name, description: input.description, triggerType: input.triggerType, triggerConfig: input.triggerConfig ?? {}, steps }).where(and(eq(schema.automations.id, input.id), eq(schema.automations.workspaceId, ctx.workspaceId))).returning();
    if (!res[0]) throw new UserError("Automatisierung nicht gefunden.");
    await audit(ctx.workspaceId, ctx.actor, "automation.updated", "automation", input.id);
    return res[0];
  }
  const [row] = await db.insert(schema.automations).values({ workspaceId: ctx.workspaceId, name, description: input.description, triggerType: input.triggerType, triggerConfig: input.triggerConfig ?? {}, steps, templateKey: input.templateKey, createdBy: input.createdBy ?? (ctx.actor.type === "ai" ? "ai" : "user") }).returning();
  await audit(ctx.workspaceId, ctx.actor, "automation.created", "automation", row.id);
  return row;
}

export async function setAutomationStatus(ctx: Ctx, id: string, status: "active" | "paused" | "draft") {
  assertCan(ctx.role, "automations:write");
  const a = await getAutomation(ctx, id);
  if (!a) throw new UserError("Automatisierung nicht gefunden.");
  if (status === "active") {
    const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
    const plan = getPlan(org.plan);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.automations).where(and(eq(schema.automations.workspaceId, ctx.workspaceId), eq(schema.automations.status, "active")));
    if (a.status !== "active" && n >= plan.maxActiveAutomations) throw new UserError(`Dein Tarif ${plan.name} erlaubt ${plan.maxActiveAutomations} aktive Automatisierungen.`, "Pausiere eine andere oder wechsle den Tarif.");
  }
  await db.update(schema.automations).set({ status }).where(and(eq(schema.automations.id, id), eq(schema.automations.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, `automation.${status}`, "automation", id);
}

export async function deleteAutomation(ctx: Ctx, id: string) {
  assertCan(ctx.role, "automations:write");
  await db.delete(schema.automations).where(and(eq(schema.automations.id, id), eq(schema.automations.workspaceId, ctx.workspaceId)));
}

/** Trockenlauf: führt alle Schritte ohne Nebenwirkungen aus und zeigt, was passieren würde. */
export async function testAutomation(ctx: Ctx, id: string, leadId?: string) {
  assertCan(ctx.role, "automations:write");
  const a = await getAutomation(ctx, id);
  if (!a) throw new UserError("Automatisierung nicht gefunden.");
  let lid = leadId;
  if (!lid) {
    const [l] = await db.select({ id: schema.leads.id }).from(schema.leads).where(eq(schema.leads.workspaceId, ctx.workspaceId)).orderBy(desc(schema.leads.createdAt)).limit(1);
    lid = l?.id;
  }
  if (!lid && a.triggerType !== "schedule") throw new UserError("Für einen Trockenlauf brauchst du mindestens einen Lead. Lege zuerst einen Lead im CRM an.");
  const payload: Record<string, unknown> = lid && a.triggerType !== "schedule" ? { leadId: lid } : {};
  const ids = await startRun(a, payload, `test:${randomUUID()}`, true);
  return ids[0];
}

/** Echter Lauf auf einem bestimmten Lead (Auslöser "Manuell"). */
export async function runManually(ctx: Ctx, id: string, leadId: string) {
  assertCan(ctx.role, "automations:write");
  const a = await getAutomation(ctx, id);
  if (!a) throw new UserError("Automatisierung nicht gefunden.");
  if (a.status === "draft") throw new UserError("Aktiviere die Automatisierung zuerst.");
  const ids = await startRun(a, { leadId }, `manual:${leadId}:${randomUUID()}`, false);
  return ids[0];
}

export async function cancelRun(ctx: Ctx, runId: string) {
  assertCan(ctx.role, "automations:write");
  await db.update(schema.automationRuns).set({ status: "cancelled", finishedAt: new Date(), error: "Von dir abgebrochen." }).where(and(eq(schema.automationRuns.id, runId), eq(schema.automationRuns.workspaceId, ctx.workspaceId), sql`${schema.automationRuns.status} in ('queued','running','waiting')`));
}

export async function listRuns(ctx: Ctx, automationId?: string, limit = 50) {
  const conds = [eq(schema.automationRuns.workspaceId, ctx.workspaceId)];
  if (automationId) conds.push(eq(schema.automationRuns.automationId, automationId));
  return db
    .select({ run: schema.automationRuns, name: schema.automations.name })
    .from(schema.automationRuns)
    .innerJoin(schema.automations, eq(schema.automations.id, schema.automationRuns.automationId))
    .where(and(...conds))
    .orderBy(desc(schema.automationRuns.createdAt))
    .limit(limit);
}

export async function runDetail(ctx: Ctx, runId: string) {
  const [run] = await db.select().from(schema.automationRuns).where(and(eq(schema.automationRuns.id, runId), eq(schema.automationRuns.workspaceId, ctx.workspaceId))).limit(1);
  if (!run) return null;
  const steps = await db.select().from(schema.automationRunSteps).where(and(eq(schema.automationRunSteps.runId, runId), eq(schema.automationRunSteps.workspaceId, ctx.workspaceId))).orderBy(asc(schema.automationRunSteps.stepIndex), asc(schema.automationRunSteps.createdAt));
  return { run, steps };
}

export async function setAutomationsPaused(ctx: Ctx, paused: boolean) {
  assertCan(ctx.role, "automations:write");
  await db.update(schema.workspaces).set({ automationsPaused: paused }).where(eq(schema.workspaces.id, ctx.workspaceId));
  await audit(ctx.workspaceId, ctx.actor, paused ? "automations.paused_all" : "automations.resumed_all", "workspace", ctx.workspaceId);
}

registerTicker(() => runDueSchedules());
