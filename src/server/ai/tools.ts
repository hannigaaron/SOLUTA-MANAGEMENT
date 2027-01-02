import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { can, type Permission } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { createLead, createTask, deleteLead, listLeads, listOpenTasks, listStages, moveLead, staleLeads, updateLead, getLead } from "@/server/crm";
import { createFunnelWithPages, blocksSchema } from "@/server/funnels";
import { deleteAutomation, listRuns, saveAutomation, setAutomationStatus } from "@/server/automations/engine";
import { createDraft, approveAndSend } from "@/server/mail";
import { TEMPLATES } from "@/server/automations/templates";
import { getAutomation } from "@/server/automations/engine";
import { businessMetrics } from "@/server/metrics";
import { SHOP_TOOLS } from "./shop-tools";

export type ToolKind = "inform" | "prepare" | "execute";

export type ToolDef<T extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  kind: ToolKind;
  permission: Permission;
  /** Kritisch: wird nie direkt ausgeführt, sondern erst nach ausdrücklicher Bestätigung durch den Nutzer */
  critical: boolean;
  input: T;
  summarize: (input: z.infer<T>) => string;
  run: (ctx: Ctx, input: z.infer<T>) => Promise<unknown>;
};

function tool<T extends z.ZodType>(def: ToolDef<T>): ToolDef {
  return def as unknown as ToolDef;
}

const period = z.enum(["today", "week", "month", "last_month"]).default("month");

export const TOOLS: ToolDef[] = [
  tool({
    name: "get_business_metrics", kind: "inform", permission: "read", critical: false,
    description: "Liefert echte Kennzahlen aus der Datenbank: Leads, neue Kunden, Konversionsrate, offene Aufgaben, Formular-Einsendungen, erfasster Auftragswert. Umsatz aus Zahlungsanbietern ist nur verfügbar, wenn Stripe verbunden ist (aktuell nicht).",
    input: z.object({ period }),
    summarize: (i) => `Kennzahlen abrufen (${i.period})`,
    run: (ctx, i) => businessMetrics(ctx, i.period),
  }),
  tool({
    name: "list_leads", kind: "inform", permission: "read", critical: false,
    description: "Listet Leads. Optional Suche nach Name, E-Mail oder Firma und Filter nach Phase.",
    input: z.object({ query: z.string().optional(), stageName: z.string().optional(), limit: z.number().int().min(1).max(50).default(20) }),
    summarize: (i) => `Leads auflisten${i.query ? ` (Suche: ${i.query})` : ""}`,
    run: async (ctx, i) => {
      const stages = await listStages(ctx);
      const stage = i.stageName ? stages.find((s) => s.name.toLowerCase() === i.stageName!.toLowerCase()) : undefined;
      if (i.stageName && !stage) return { error: `Phase "${i.stageName}" gibt es nicht. Vorhanden: ${stages.map((s) => s.name).join(", ")}` };
      const rows = await listLeads(ctx, { q: i.query, stageId: stage?.id, limit: i.limit });
      return rows.map((l) => ({ id: l.id, name: l.name, email: l.email, phone: l.phone, company: l.company, source: l.source, category: l.category, score: l.score, phase: stages.find((s) => s.id === l.stageId)?.name, lastActivityAt: l.lastActivityAt }));
    },
  }),
  tool({
    name: "get_stale_leads", kind: "inform", permission: "read", critical: false,
    description: "Leads in offenen Phasen ohne Aktivität seit mindestens N Tagen (Standard 7).",
    input: z.object({ days: z.number().int().min(1).max(365).default(7) }),
    summarize: (i) => `Liegen gebliebene Leads (${i.days} Tage)`,
    run: async (ctx, i) => (await staleLeads(ctx, i.days)).map((r) => ({ id: r.lead.id, name: r.lead.name, email: r.lead.email, phase: r.stage, lastActivityAt: r.lead.lastActivityAt })),
  }),
  tool({
    name: "list_tasks", kind: "inform", permission: "read", critical: false,
    description: "Offene Aufgaben, sortiert nach Fälligkeit.",
    input: z.object({}),
    summarize: () => "Offene Aufgaben auflisten",
    run: async (ctx) => (await listOpenTasks(ctx, 30)).map((r) => ({ id: r.task.id, title: r.task.title, dueAt: r.task.dueAt, lead: r.leadName })),
  }),
  tool({
    name: "get_automation_runs", kind: "inform", permission: "read", critical: false,
    description: "Letzte Automatisierungs-Läufe mit Status und Fehlermeldung. Nutze das, um zu erklären, warum etwas nicht ausgeführt wurde.",
    input: z.object({ limit: z.number().int().min(1).max(30).default(10) }),
    summarize: () => "Automatisierungs-Läufe prüfen",
    run: async (ctx, i) => (await listRuns(ctx, undefined, i.limit)).map((r) => ({ automation: r.name, status: r.run.status, test: r.run.isTest, error: r.run.error, createdAt: r.run.createdAt })),
  }),
  tool({
    name: "create_lead", kind: "prepare", permission: "crm:write", critical: false,
    description: "Legt einen neuen Lead im CRM an. Keine Marketing-Einwilligung wird dabei gesetzt.",
    input: z.object({ name: z.string(), email: z.string().optional(), phone: z.string().optional(), company: z.string().optional(), source: z.string().default("KI-Assistent"), notes: z.string().optional() }),
    summarize: (i) => `Lead anlegen: ${i.name}`,
    run: async (ctx, i) => { const r = await createLead(ctx, i); return { id: r.lead.id, name: r.lead.name }; },
  }),
  tool({
    name: "update_lead", kind: "prepare", permission: "crm:write", critical: false,
    description: "Ändert Felder eines Leads (Name, Notizen, Kategorie, Telefon, Firma).",
    input: z.object({ leadId: z.string().uuid(), name: z.string().optional(), notes: z.string().optional(), category: z.string().optional(), phone: z.string().optional(), company: z.string().optional() }),
    summarize: (i) => `Lead ändern: ${i.leadId}`,
    run: async (ctx, { leadId, ...patch }) => { await updateLead(ctx, leadId, patch); return { ok: true }; },
  }),
  tool({
    name: "move_lead", kind: "prepare", permission: "crm:write", critical: false,
    description: "Verschiebt einen Lead in eine andere Pipeline-Phase (kann aktive Automatisierungen auslösen).",
    input: z.object({ leadId: z.string().uuid(), stageName: z.string() }),
    summarize: (i) => `Lead in Phase "${i.stageName}" verschieben`,
    run: async (ctx, i) => {
      const stages = await listStages(ctx);
      const st = stages.find((s) => s.name.toLowerCase() === i.stageName.toLowerCase());
      if (!st) return { error: `Phase "${i.stageName}" gibt es nicht. Vorhanden: ${stages.map((s) => s.name).join(", ")}` };
      if (!(await getLead(ctx, i.leadId))) return { error: "Lead nicht gefunden." };
      await moveLead(ctx, i.leadId, st.id);
      return { ok: true };
    },
  }),
  tool({
    name: "create_task", kind: "prepare", permission: "crm:write", critical: false,
    description: "Erstellt eine Aufgabe, optional zu einem Lead.",
    input: z.object({ title: z.string(), leadId: z.string().uuid().optional(), dueInDays: z.number().int().min(0).max(365).optional() }),
    summarize: (i) => `Aufgabe anlegen: ${i.title}`,
    run: async (ctx, i) => { const t = await createTask(ctx, { title: i.title, leadId: i.leadId, dueAt: i.dueInDays !== undefined ? new Date(Date.now() + i.dueInDays * 86400_000) : null, createdBy: "ai" }); return { id: t.id }; },
  }),
  tool({
    name: "create_content", kind: "prepare", permission: "content:write", critical: false,
    description: "Legt Content-Ideen oder fertige Beiträge im Redaktionsplan an (Status Idee oder Entwurf, nie veröffentlicht).",
    input: z.object({ items: z.array(z.object({ platform: z.enum(["instagram", "linkedin", "facebook", "newsletter", "blog", "other"]), format: z.string().default("post"), title: z.string(), body: z.string().default(""), scheduledFor: z.string().optional() })).min(1).max(30) }),
    summarize: (i) => `${i.items.length} Content-Einträge anlegen`,
    run: async (ctx, i) => {
      const rows = await db.insert(schema.contentItems).values(i.items.map((c) => ({ workspaceId: ctx.workspaceId, platform: c.platform, format: c.format, title: c.title.slice(0, 300), body: c.body, status: c.body ? "draft" : "idea", scheduledFor: c.scheduledFor && !isNaN(Date.parse(c.scheduledFor)) ? new Date(c.scheduledFor) : null, createdBy: "ai" }))).returning({ id: schema.contentItems.id });
      return { created: rows.length };
    },
  }),
  tool({
    name: "create_funnel", kind: "prepare", permission: "funnels:write", critical: false,
    description: "Erstellt einen Funnel mit Landingpage, Formular und Dankesseite als unveröffentlichten Entwurf. blocks: hero, text, bullets, form (formId wird automatisch gesetzt), cta, faq.",
    input: z.object({ name: z.string(), goal: z.string().optional(), blocks: blocksSchema.optional(), thanksHeadline: z.string().optional(), thanksBody: z.string().optional() }),
    summarize: (i) => `Funnel-Entwurf anlegen: ${i.name}`,
    run: async (ctx, i) => {
      const blocks = i.blocks?.map((b) => (b.type === "form" ? { ...b, formId: "00000000-0000-0000-0000-000000000000" } : b));
      const r = await createFunnelWithPages(ctx, { name: i.name, goal: i.goal, landingTitle: i.name, blocks: blocks as never, thanksHeadline: i.thanksHeadline, thanksBody: i.thanksBody });
      return { funnelId: r.funnel.id, landingPageId: r.landing.id, status: "Entwurf, nicht veröffentlicht" };
    },
  }),
  tool({
    name: "create_automation", kind: "prepare", permission: "automations:write", critical: false,
    description: "Erstellt eine Automatisierung als ENTWURF (inaktiv). Trigger: lead_created, form_submitted, lead_stage_changed, manual. Schritte: categorize_lead, create_task{title,dueInDays}, notify{title,body}, send_email{subject,body,mode:draft|send,purpose}, update_lead{stageName,category,addTag}, add_note{text}, wait{minutes}, condition{field,op,value}, webhook{url}. Platzhalter: {{lead.name}}, {{lead.first_name}}, {{workspace.name}}. Alternativ templateKey nutzen.",
    input: z.object({ name: z.string(), triggerType: z.enum(["lead_created", "form_submitted", "lead_stage_changed", "manual", "schedule"]), toStage: z.string().optional(), templateKey: z.enum(TEMPLATES.map((t) => t.key) as [string, ...string[]]).optional(), steps: z.array(z.object({ type: z.string(), config: z.record(z.string(), z.unknown()).default({}) })).optional() }),
    summarize: (i) => `Automatisierung als Entwurf anlegen: ${i.name}`,
    run: async (ctx, i) => {
      const tpl = i.templateKey ? TEMPLATES.find((t) => t.key === i.templateKey) : undefined;
      const a = await saveAutomation(ctx, { name: i.name, triggerType: tpl?.trigger ?? i.triggerType, triggerConfig: tpl?.triggerConfig ?? (i.toStage ? { toStage: i.toStage } : {}), steps: tpl?.steps ?? i.steps ?? [], templateKey: i.templateKey, createdBy: "ai" });
      return { id: a.id, status: "Entwurf, inaktiv. Der Nutzer muss testen und aktivieren." };
    },
  }),
  tool({
    name: "prepare_email", kind: "prepare", permission: "crm:write", critical: false,
    description: "Legt einen E-Mail-ENTWURF an einen Lead im Postausgang an. Versendet nichts.",
    input: z.object({ leadId: z.string().uuid(), subject: z.string(), body: z.string(), purpose: z.enum(["transactional", "marketing"]).default("transactional") }),
    summarize: (i) => `E-Mail-Entwurf: ${i.subject}`,
    run: async (ctx, i) => {
      const lead = await getLead(ctx, i.leadId);
      if (!lead) return { error: "Lead nicht gefunden." };
      if (!lead.email) return { error: "Der Lead hat keine E-Mail-Adresse." };
      const m = await createDraft(ctx.workspaceId, { leadId: lead.id, toEmail: lead.email, subject: i.subject, body: i.body, purpose: i.purpose, createdBy: "ai" });
      return { messageId: m.id, status: "draft" };
    },
  }),
  // ───── Kritische Aktionen: nur nach Bestätigung ─────
  tool({
    name: "send_approved_email", kind: "execute", permission: "approvals:decide", critical: true,
    description: "Gibt einen vorhandenen E-Mail-Entwurf frei und versendet ihn. KRITISCH: braucht Bestätigung des Nutzers. Marketing-Mails nur mit dokumentierter Einwilligung; ohne eingerichteten E-Mail-Versand wird nichts gesendet.",
    input: z.object({ messageId: z.string().uuid() }),
    summarize: (i) => `E-Mail ${i.messageId} freigeben und senden`,
    run: async (ctx, i) => approveAndSend(ctx, i.messageId),
  }),
  tool({
    name: "activate_automation", kind: "execute", permission: "automations:write", critical: true,
    description: "Aktiviert eine Automatisierung, sodass sie bei Ereignissen echte Aktionen ausführt. KRITISCH: braucht Bestätigung.",
    input: z.object({ automationId: z.string().uuid() }),
    summarize: (i) => `Automatisierung ${i.automationId} aktivieren`,
    run: async (ctx, i) => { await setAutomationStatus(ctx, i.automationId, "active"); return { ok: true }; },
  }),
  tool({
    name: "delete_lead", kind: "execute", permission: "crm:write", critical: true,
    description: "Löscht einen Lead endgültig mit Verlauf. KRITISCH: braucht Bestätigung, nicht rückgängig zu machen.",
    input: z.object({ leadId: z.string().uuid() }),
    summarize: (i) => `Lead ${i.leadId} endgültig löschen`,
    run: async (ctx, i) => { await deleteLead(ctx, i.leadId); return { ok: true }; },
  }),
  tool({
    name: "delete_automation", kind: "execute", permission: "automations:write", critical: true,
    description: "Löscht eine Automatisierung samt Protokoll. KRITISCH: braucht Bestätigung.",
    input: z.object({ automationId: z.string().uuid() }),
    summarize: (i) => `Automatisierung ${i.automationId} löschen`,
    run: async (ctx, i) => { if (!(await getAutomation(ctx, i.automationId))) return { error: "Nicht gefunden." }; await deleteAutomation(ctx, i.automationId); return { ok: true }; },
  }),
  ...SHOP_TOOLS,
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function toolsFor(ctx: Ctx, allowed?: string[]) {
  return TOOLS.filter((t) => can(ctx.role, t.permission) && (!allowed || allowed.includes(t.name)));
}

export type ToolOutcome = { status: "done" | "pending_approval" | "error"; result: unknown; pendingId?: string; summary: string };

/** Führt ein Tool aus. Berechtigung, Validierung, Freigabepflicht und Protokoll sind hier zentral. */
export async function executeTool(ctx: Ctx, name: string, rawInput: unknown, opts: { conversationId?: string; approved?: boolean; allowed?: string[] } = {}): Promise<ToolOutcome> {
  const def = TOOL_BY_NAME.get(name);
  if (!def || (opts.allowed && !opts.allowed.includes(name))) return { status: "error", result: { error: `Das Werkzeug "${name}" steht dir hier nicht zur Verfügung.` }, summary: name };
  if (!can(ctx.role, def.permission)) return { status: "error", result: { error: "Dafür fehlt dem Nutzer die Berechtigung." }, summary: def.name };
  const parsed = def.input.safeParse(rawInput ?? {});
  if (!parsed.success) return { status: "error", result: { error: "Ungültige Eingabe: " + parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, summary: def.name };
  const summary = def.summarize(parsed.data);

  if (def.critical && !opts.approved) {
    if (!ctx.userId) return { status: "error", result: { error: "Kritische Aktionen brauchen einen Nutzer." }, summary };
    const [p] = await db.insert(schema.pendingActions).values({ workspaceId: ctx.workspaceId, userId: ctx.userId, conversationId: opts.conversationId ?? null, tool: name, input: parsed.data as Record<string, unknown>, summary }).returning({ id: schema.pendingActions.id });
    return { status: "pending_approval", pendingId: p.id, summary, result: { status: "WARTET_AUF_BESTÄTIGUNG", hinweis: "Die Aktion wurde NICHT ausgeführt. Der Nutzer muss sie in der Oberfläche bestätigen. Sage ihm das ehrlich." } };
  }
  try {
    const result = await def.run(ctx, parsed.data);
    await db.insert(schema.auditLogs).values({ workspaceId: ctx.workspaceId, actorId: ctx.userId, actorType: opts.approved ? "user" : "ai", action: `ai.tool.${name}`, entity: "tool", data: { input: parsed.data as Record<string, unknown>, approved: !!opts.approved } });
    return { status: "done", result, summary };
  } catch (e) {
    const msg = e instanceof UserError ? e.message + (e.hint ? ` ${e.hint}` : "") : e instanceof Error ? e.message : String(e);
    return { status: "error", result: { error: msg }, summary };
  }
}

/** Nutzer bestätigt oder lehnt eine wartende Aktion ab. */
export async function decidePending(ctx: Ctx, pendingId: string, approve: boolean) {
  if (!ctx.userId) throw new UserError("Nur Nutzer können Aktionen bestätigen.");
  const [p] = await db.select().from(schema.pendingActions).where(and(eq(schema.pendingActions.id, pendingId), eq(schema.pendingActions.workspaceId, ctx.workspaceId))).limit(1);
  if (!p) throw new UserError("Diese Aktion gibt es nicht.");
  if (p.status !== "pending") throw new UserError("Diese Aktion wurde bereits entschieden.");
  // Atomar beanspruchen, damit ein Doppelklick nicht doppelt ausführt
  const claimed = await db.update(schema.pendingActions).set({ status: approve ? "approved" : "rejected", decidedAt: new Date() }).where(and(eq(schema.pendingActions.id, pendingId), eq(schema.pendingActions.status, "pending"))).returning({ id: schema.pendingActions.id });
  if (!claimed[0]) throw new UserError("Diese Aktion wurde bereits entschieden.");
  if (!approve) return { status: "rejected" as const };
  const out = await executeTool(ctx, p.tool, p.input, { approved: true });
  await db.update(schema.pendingActions).set({ status: out.status === "done" ? "executed" : "failed", result: out.result as never }).where(eq(schema.pendingActions.id, pendingId));
  return { status: out.status === "done" ? ("executed" as const) : ("failed" as const), result: out.result };
}

export async function listPending(ctx: Ctx) {
  return db.select().from(schema.pendingActions).where(and(eq(schema.pendingActions.workspaceId, ctx.workspaceId), eq(schema.pendingActions.status, "pending"))).orderBy(desc(schema.pendingActions.createdAt));
}
