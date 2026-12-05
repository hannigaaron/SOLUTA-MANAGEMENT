import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { fireTrigger } from "@/server/automations/trigger";

export const leadInput = z.object({
  name: z.string().trim().min(1, "Bitte gib einen Namen an.").max(200),
  email: z.string().trim().toLowerCase().email("Ungültige E-Mail-Adresse.").max(320).optional().or(z.literal("").transform(() => undefined)),
  phone: z.string().trim().max(60).optional(),
  company: z.string().trim().max(200).optional(),
  source: z.string().trim().max(80).default("manual"),
  notes: z.string().trim().max(5000).optional(),
  dealValueCents: z.number().int().min(0).max(1_000_000_000).optional(),
});
export type LeadInput = z.input<typeof leadInput>;

export async function listStages(ctx: Ctx) {
  return db.select().from(schema.pipelineStages).where(eq(schema.pipelineStages.workspaceId, ctx.workspaceId)).orderBy(asc(schema.pipelineStages.position));
}

export async function addStage(ctx: Ctx, name: string) {
  assertCan(ctx.role, "crm:write");
  const stages = await listStages(ctx);
  const clean = name.trim();
  if (!clean) throw new UserError("Bitte gib einen Namen an.");
  // neue Phase vor "Kunde gewonnen"/"Verloren" einsortieren
  const firstClosed = stages.find((s) => s.kind !== "open");
  const position = firstClosed ? firstClosed.position : stages.length;
  await db.update(schema.pipelineStages).set({ position: sql`${schema.pipelineStages.position} + 1` }).where(and(eq(schema.pipelineStages.workspaceId, ctx.workspaceId), sql`${schema.pipelineStages.position} >= ${position}`));
  const [row] = await db.insert(schema.pipelineStages).values({ workspaceId: ctx.workspaceId, name: clean, position, kind: "open" }).returning();
  await audit(ctx.workspaceId, ctx.actor, "stage.created", "stage", row.id, { name: clean });
  return row;
}

export async function renameStage(ctx: Ctx, stageId: string, name: string) {
  assertCan(ctx.role, "crm:write");
  const clean = name.trim();
  if (!clean) throw new UserError("Bitte gib einen Namen an.");
  await db.update(schema.pipelineStages).set({ name: clean }).where(and(eq(schema.pipelineStages.id, stageId), eq(schema.pipelineStages.workspaceId, ctx.workspaceId)));
}

async function stageByName(ctx: Ctx, name: string) {
  const [s] = await db.select().from(schema.pipelineStages).where(and(eq(schema.pipelineStages.workspaceId, ctx.workspaceId), ilike(schema.pipelineStages.name, name))).limit(1);
  return s ?? null;
}
export { stageByName };

export async function logActivity(ctx: Pick<Ctx, "workspaceId" | "actor">, leadId: string, type: string, summary: string, data: Record<string, unknown> = {}) {
  await db.insert(schema.leadActivities).values({ workspaceId: ctx.workspaceId, leadId, type, summary, data, actorId: ctx.actor.id ?? null });
  await db.update(schema.leads).set({ lastActivityAt: new Date() }).where(and(eq(schema.leads.id, leadId), eq(schema.leads.workspaceId, ctx.workspaceId)));
}

export type CreateLeadOpts = {
  consent?: { granted: boolean; text: string; source: string; ip?: string };
  fireTrigger?: boolean;
  /** Bei bestehender E-Mail: bestehenden Lead aktualisieren statt Fehler. */
  upsertByEmail?: boolean;
};

export async function createLead(ctx: Ctx, raw: LeadInput, opts: CreateLeadOpts = {}) {
  assertCan(ctx.role, "crm:write");
  const parsed = leadInput.safeParse(raw);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const input = parsed.data;

  if (input.email) {
    const [dup] = await db.select().from(schema.leads).where(and(eq(schema.leads.workspaceId, ctx.workspaceId), sql`lower(${schema.leads.email}) = ${input.email}`)).limit(1);
    if (dup) {
      if (!opts.upsertByEmail) throw new UserError("Ein Lead mit dieser E-Mail-Adresse existiert bereits.");
      await logActivity(ctx, dup.id, "form", "Hat sich erneut gemeldet", { source: input.source });
      return { lead: dup, created: false };
    }
  }

  const stages = await listStages(ctx);
  const first = stages.find((s) => s.kind === "open") ?? stages[0] ?? null;
  const granted = opts.consent?.granted === true;
  const [lead] = await db
    .insert(schema.leads)
    .values({
      workspaceId: ctx.workspaceId,
      stageId: first?.id ?? null,
      name: input.name,
      email: input.email,
      phone: input.phone || null,
      company: input.company || null,
      source: input.source,
      notes: input.notes || null,
      dealValueCents: input.dealValueCents ?? null,
      marketingConsent: granted,
    })
    .returning();
  await db.insert(schema.leadActivities).values({ workspaceId: ctx.workspaceId, leadId: lead.id, type: "created", summary: `Lead erstellt (${input.source})`, data: {}, actorId: ctx.actor.id ?? null });
  if (opts.consent) {
    await db.insert(schema.consentLog).values({
      workspaceId: ctx.workspaceId, leadId: lead.id, email: lead.email, purpose: "marketing_email",
      granted: opts.consent.granted, text: opts.consent.text, source: opts.consent.source, ip: opts.consent.ip,
    });
  }
  await audit(ctx.workspaceId, ctx.actor, "lead.created", "lead", lead.id, { source: input.source });
  if (opts.fireTrigger !== false) {
    await fireTrigger(ctx.workspaceId, "lead_created", { leadId: lead.id }, `lead_created:${lead.id}`);
  }
  return { lead, created: true };
}

export async function getLead(ctx: Ctx, leadId: string) {
  const [lead] = await db.select().from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.workspaceId, ctx.workspaceId))).limit(1);
  return lead ?? null;
}

export async function leadDetail(ctx: Ctx, leadId: string) {
  const lead = await getLead(ctx, leadId);
  if (!lead) return null;
  const [activities, tasks, messages] = await Promise.all([
    db.select().from(schema.leadActivities).where(and(eq(schema.leadActivities.leadId, leadId), eq(schema.leadActivities.workspaceId, ctx.workspaceId))).orderBy(desc(schema.leadActivities.createdAt)).limit(100),
    db.select().from(schema.tasks).where(and(eq(schema.tasks.leadId, leadId), eq(schema.tasks.workspaceId, ctx.workspaceId))).orderBy(desc(schema.tasks.createdAt)),
    db.select().from(schema.outboundMessages).where(and(eq(schema.outboundMessages.leadId, leadId), eq(schema.outboundMessages.workspaceId, ctx.workspaceId))).orderBy(desc(schema.outboundMessages.createdAt)),
  ]);
  return { lead, activities, tasks, messages };
}

export async function listLeads(ctx: Ctx, opts: { q?: string; stageId?: string; limit?: number } = {}) {
  const conds = [eq(schema.leads.workspaceId, ctx.workspaceId)];
  if (opts.stageId) conds.push(eq(schema.leads.stageId, opts.stageId));
  if (opts.q) {
    const like = `%${opts.q.replace(/[%_]/g, "")}%`;
    conds.push(or(ilike(schema.leads.name, like), ilike(schema.leads.email, like), ilike(schema.leads.company, like))!);
  }
  return db.select().from(schema.leads).where(and(...conds)).orderBy(desc(schema.leads.createdAt)).limit(opts.limit ?? 500);
}

export async function updateLead(ctx: Ctx, leadId: string, patch: Partial<{ name: string; email: string | null; phone: string | null; company: string | null; notes: string | null; category: string | null; score: number | null; dealValueCents: number | null; tags: string[] }>) {
  assertCan(ctx.role, "crm:write");
  const lead = await getLead(ctx, leadId);
  if (!lead) throw new UserError("Lead nicht gefunden.");
  if (patch.email) {
    const e = z.string().email().safeParse(patch.email);
    if (!e.success) throw new UserError("Ungültige E-Mail-Adresse.");
    patch.email = patch.email.toLowerCase();
  }
  await db.update(schema.leads).set(patch).where(and(eq(schema.leads.id, leadId), eq(schema.leads.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "lead.updated", "lead", leadId, { fields: Object.keys(patch) });
}

export async function moveLead(ctx: Ctx, leadId: string, stageId: string) {
  assertCan(ctx.role, "crm:write");
  const lead = await getLead(ctx, leadId);
  if (!lead) throw new UserError("Lead nicht gefunden.");
  const [stage] = await db.select().from(schema.pipelineStages).where(and(eq(schema.pipelineStages.id, stageId), eq(schema.pipelineStages.workspaceId, ctx.workspaceId))).limit(1);
  if (!stage) throw new UserError("Diese Phase gibt es nicht.");
  if (lead.stageId === stage.id) return lead;
  const [from] = lead.stageId ? await db.select().from(schema.pipelineStages).where(eq(schema.pipelineStages.id, lead.stageId)).limit(1) : [];
  await db.update(schema.leads).set({ stageId: stage.id, customerSince: stage.kind === "won" ? (lead.customerSince ?? new Date()) : lead.customerSince }).where(and(eq(schema.leads.id, leadId), eq(schema.leads.workspaceId, ctx.workspaceId)));
  await logActivity(ctx, leadId, "stage_changed", `Phase: ${from?.name ?? "–"} → ${stage.name}`, { from: from?.id, to: stage.id });
  await audit(ctx.workspaceId, ctx.actor, "lead.stage_changed", "lead", leadId, { to: stage.name });
  await fireTrigger(ctx.workspaceId, "lead_stage_changed", { leadId, toStageName: stage.name, fromStageName: from?.name ?? null }, `stage:${leadId}:${stage.id}:${Date.now()}`);
  return { ...lead, stageId: stage.id };
}

export async function deleteLead(ctx: Ctx, leadId: string) {
  assertCan(ctx.role, "crm:write");
  await db.delete(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "lead.deleted", "lead", leadId);
}

export async function addNote(ctx: Ctx, leadId: string, text: string) {
  assertCan(ctx.role, "crm:write");
  if (!(await getLead(ctx, leadId))) throw new UserError("Lead nicht gefunden.");
  const clean = text.trim();
  if (!clean) throw new UserError("Die Notiz ist leer.");
  await logActivity(ctx, leadId, "note", clean.slice(0, 2000));
}

export async function createTask(ctx: Ctx, input: { title: string; leadId?: string | null; dueAt?: Date | null; assigneeId?: string | null; createdBy?: string }) {
  assertCan(ctx.role, "crm:write");
  const title = input.title.trim();
  if (!title) throw new UserError("Bitte gib einen Titel an.");
  if (input.leadId && !(await getLead(ctx, input.leadId))) throw new UserError("Lead nicht gefunden.");
  const [row] = await db.insert(schema.tasks).values({
    workspaceId: ctx.workspaceId, title: title.slice(0, 300), leadId: input.leadId ?? null, dueAt: input.dueAt ?? null,
    assigneeId: input.assigneeId ?? ctx.userId, createdBy: input.createdBy ?? (ctx.actor.type === "user" ? "user" : ctx.actor.type),
  }).returning();
  if (input.leadId) await logActivity(ctx, input.leadId, "task", `Aufgabe: ${title}`);
  return row;
}

export async function completeTask(ctx: Ctx, taskId: string, done = true) {
  assertCan(ctx.role, "crm:write");
  await db.update(schema.tasks).set({ doneAt: done ? new Date() : null }).where(and(eq(schema.tasks.id, taskId), eq(schema.tasks.workspaceId, ctx.workspaceId)));
}

export async function listOpenTasks(ctx: Ctx, limit = 50) {
  return db
    .select({ task: schema.tasks, leadName: schema.leads.name })
    .from(schema.tasks)
    .leftJoin(schema.leads, eq(schema.leads.id, schema.tasks.leadId))
    .where(and(eq(schema.tasks.workspaceId, ctx.workspaceId), isNull(schema.tasks.doneAt)))
    .orderBy(asc(sql`coalesce(${schema.tasks.dueAt}, 'infinity'::timestamptz)`))
    .limit(limit);
}

/** Leads ohne Aktivität seit N Tagen, die noch in einer offenen Phase sind. */
export async function staleLeads(ctx: Ctx, days = 7, limit = 50) {
  return db
    .select({ lead: schema.leads, stage: schema.pipelineStages.name })
    .from(schema.leads)
    .leftJoin(schema.pipelineStages, eq(schema.pipelineStages.id, schema.leads.stageId))
    .where(and(eq(schema.leads.workspaceId, ctx.workspaceId), or(isNull(schema.pipelineStages.kind), eq(schema.pipelineStages.kind, "open")), sql`${schema.leads.lastActivityAt} < now() - make_interval(days => ${days})`))
    .orderBy(asc(schema.leads.lastActivityAt))
    .limit(limit);
}

/** Transparent berechnete Regeln, keine Wahrscheinlichkeit. Jeder Punkt ist nachvollziehbar. */
export function scoreLead(l: { email?: string | null; phone?: string | null; company?: string | null; source: string; notes?: string | null; dealValueCents?: number | null }) {
  const reasons: string[] = [];
  let score = 0;
  if (l.email) { score += 20; reasons.push("E-Mail vorhanden (+20)"); }
  if (l.phone) { score += 25; reasons.push("Telefonnummer vorhanden (+25)"); }
  if (l.company) { score += 10; reasons.push("Unternehmen angegeben (+10)"); }
  if (l.notes && l.notes.length > 40) { score += 15; reasons.push("ausführliche Nachricht (+15)"); }
  if (["empfehlung", "referral", "booking", "buchung"].includes(l.source.toLowerCase())) { score += 25; reasons.push("starke Quelle (+25)"); }
  else if (l.source.toLowerCase() !== "manual") { score += 5; reasons.push("Quelle bekannt (+5)"); }
  if ((l.dealValueCents ?? 0) > 0) { score += 10; reasons.push("Auftragswert hinterlegt (+10)"); }
  score = Math.min(100, score);
  const category = score >= 60 ? "heiß" : score >= 35 ? "warm" : "kalt";
  return { score, category, reasons };
}
