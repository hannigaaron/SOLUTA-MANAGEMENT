import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { getPlan } from "@/lib/plans";

export async function getWorkspace(ctx: Ctx) {
  const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId)).limit(1);
  return ws;
}

export async function saveProfile(ctx: Ctx, input: { name?: string; industry?: string; profile: Record<string, string>; completeOnboarding?: boolean }) {
  assertCan(ctx.role, "workspace:manage");
  const ws = await getWorkspace(ctx);
  const clean: Record<string, string> = { ...(ws.profile as Record<string, string>) };
  for (const [k, v] of Object.entries(input.profile)) clean[k] = String(v ?? "").trim().slice(0, 1500);
  await db.update(schema.workspaces).set({
    name: input.name?.trim() ? input.name.trim().slice(0, 120) : ws.name,
    industry: input.industry?.trim() || ws.industry,
    profile: clean,
    onboardingCompleted: input.completeOnboarding ? true : ws.onboardingCompleted,
  }).where(eq(schema.workspaces.id, ctx.workspaceId));
  await audit(ctx.workspaceId, ctx.actor, "workspace.profile_saved", "workspace", ctx.workspaceId);
}

// ───── Content ─────
export async function listContent(ctx: Ctx) {
  return db.select().from(schema.contentItems).where(eq(schema.contentItems.workspaceId, ctx.workspaceId)).orderBy(desc(schema.contentItems.createdAt)).limit(200);
}
export async function saveContent(ctx: Ctx, input: { id?: string; platform: string; format?: string; title: string; body?: string; status?: string; scheduledFor?: string | null }) {
  assertCan(ctx.role, "content:write");
  if (!input.title.trim()) throw new UserError("Bitte gib einen Titel an.");
  if (input.status && !["idea", "draft", "approved", "published"].includes(input.status)) throw new UserError("Ungültiger Status.");
  const values = { platform: input.platform || "other", format: input.format || "post", title: input.title.trim().slice(0, 300), body: input.body ?? "", status: input.status ?? "idea", scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null };
  if (input.id) {
    await db.update(schema.contentItems).set(values).where(and(eq(schema.contentItems.id, input.id), eq(schema.contentItems.workspaceId, ctx.workspaceId)));
    return input.id;
  }
  const [row] = await db.insert(schema.contentItems).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: schema.contentItems.id });
  return row.id;
}
export async function deleteContent(ctx: Ctx, id: string) {
  assertCan(ctx.role, "content:write");
  await db.delete(schema.contentItems).where(and(eq(schema.contentItems.id, id), eq(schema.contentItems.workspaceId, ctx.workspaceId)));
}

// ───── Agenten ─────
export async function listAgents(ctx: Ctx) {
  return db.select().from(schema.aiAgents).where(eq(schema.aiAgents.workspaceId, ctx.workspaceId)).orderBy(desc(schema.aiAgents.createdAt));
}
export async function saveAgent(ctx: Ctx, input: { id?: string; name: string; role: string; instructions: string; tone?: string; allowedTools: string[]; enabled?: boolean }) {
  assertCan(ctx.role, "agents:write");
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  if (!getPlan(org.plan).features.agents) throw new UserError("KI-Agenten sind ab dem Pro-Tarif verfügbar.");
  if (!input.name.trim() || !input.instructions.trim()) throw new UserError("Name und Anweisungen sind Pflicht.");
  const { TOOL_BY_NAME } = await import("@/server/ai/tools");
  const tools = input.allowedTools.filter((t) => TOOL_BY_NAME.has(t));
  const values = { name: input.name.trim().slice(0, 100), role: input.role.trim().slice(0, 200), instructions: input.instructions.trim().slice(0, 6000), tone: input.tone?.trim() || null, allowedTools: tools, enabled: input.enabled ?? true };
  if (input.id) {
    await db.update(schema.aiAgents).set(values).where(and(eq(schema.aiAgents.id, input.id), eq(schema.aiAgents.workspaceId, ctx.workspaceId)));
    return input.id;
  }
  const [row] = await db.insert(schema.aiAgents).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: schema.aiAgents.id });
  await audit(ctx.workspaceId, ctx.actor, "agent.created", "agent", row.id);
  return row.id;
}
export async function deleteAgent(ctx: Ctx, id: string) {
  assertCan(ctx.role, "agents:write");
  await db.delete(schema.aiAgents).where(and(eq(schema.aiAgents.id, id), eq(schema.aiAgents.workspaceId, ctx.workspaceId)));
}

// ───── Produkte ─────
export async function listProducts(ctx: Ctx) {
  return db.select().from(schema.products).where(eq(schema.products.workspaceId, ctx.workspaceId)).orderBy(desc(schema.products.createdAt));
}
export async function saveProduct(ctx: Ctx, input: { id?: string; title: string; kind: string; audience?: string; outline?: string[]; content?: string }) {
  assertCan(ctx.role, "content:write");
  if (!input.title.trim()) throw new UserError("Bitte gib einen Titel an.");
  const values = { title: input.title.trim().slice(0, 200), kind: input.kind, audience: input.audience ?? null, outline: input.outline ?? [], content: input.content ?? "" };
  if (input.id) {
    await db.update(schema.products).set(values).where(and(eq(schema.products.id, input.id), eq(schema.products.workspaceId, ctx.workspaceId)));
    return input.id;
  }
  const [row] = await db.insert(schema.products).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: schema.products.id });
  return row.id;
}

// ───── Benachrichtigungen, Postausgang, Audit ─────
export async function listNotifications(ctx: Ctx, limit = 30) {
  return db.select().from(schema.notifications).where(and(eq(schema.notifications.workspaceId, ctx.workspaceId), eq(schema.notifications.userId, ctx.userId!))).orderBy(desc(schema.notifications.createdAt)).limit(limit);
}
export async function markNotificationsRead(ctx: Ctx) {
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(eq(schema.notifications.workspaceId, ctx.workspaceId), eq(schema.notifications.userId, ctx.userId!)));
}
export async function listOutbox(ctx: Ctx) {
  return db.select().from(schema.outboundMessages).where(eq(schema.outboundMessages.workspaceId, ctx.workspaceId)).orderBy(desc(schema.outboundMessages.createdAt)).limit(100);
}
export async function listAudit(ctx: Ctx, limit = 100) {
  return db.select().from(schema.auditLogs).where(eq(schema.auditLogs.workspaceId, ctx.workspaceId)).orderBy(desc(schema.auditLogs.createdAt)).limit(limit);
}

// ───── DSGVO: Export & Löschung ─────
export async function exportWorkspaceData(ctx: Ctx) {
  assertCan(ctx.role, "data:export");
  const ws = ctx.workspaceId;
  const q = async <T>(t: { workspaceId: unknown }, table: unknown) => db.select().from(table as never).where(eq((t as { workspaceId: never }).workspaceId, ws));
  const s = schema;
  const out = {
    exportedAt: new Date().toISOString(),
    workspace: (await db.select().from(s.workspaces).where(eq(s.workspaces.id, ws)))[0],
    leads: await q(s.leads, s.leads),
    leadActivities: await q(s.leadActivities, s.leadActivities),
    tasks: await q(s.tasks, s.tasks),
    consentLog: await q(s.consentLog, s.consentLog),
    forms: await q(s.forms, s.forms),
    formSubmissions: await q(s.formSubmissions, s.formSubmissions),
    funnels: await q(s.funnels, s.funnels),
    pages: await q(s.pages, s.pages),
    automations: await q(s.automations, s.automations),
    automationRuns: await q(s.automationRuns, s.automationRuns),
    outboundMessages: await q(s.outboundMessages, s.outboundMessages),
    contentItems: await q(s.contentItems, s.contentItems),
    products: await q(s.products, s.products),
    aiAgents: await q(s.aiAgents, s.aiAgents),
    shopProducts: await q(s.shopProducts, s.shopProducts),
    shopOrders: await q(s.shopOrders, s.shopOrders),
    shopAdSpend: await q(s.shopAdSpend, s.shopAdSpend),
    shopSuppliers: await q(s.shopSuppliers, s.shopSuppliers),
    shopTickets: await q(s.shopTickets, s.shopTickets),
    shopCosts: await q(s.shopCosts, s.shopCosts),
    shopCreatives: await q(s.shopCreatives, s.shopCreatives),
    auditLogs: await q(s.auditLogs, s.auditLogs),
    // Zugangsdaten sind bewusst nicht enthalten.
    integrations: (await q(s.integrations, s.integrations)).map((i) => ({ ...(i as object), credentialsEnc: undefined })),
  };
  await audit(ctx.workspaceId, ctx.actor, "data.exported", "workspace", ws);
  return out;
}

export async function deleteWorkspace(ctx: Ctx, confirmName: string) {
  assertCan(ctx.role, "workspace:delete");
  const w = await getWorkspace(ctx);
  if (confirmName.trim() !== w.name) throw new UserError("Der eingegebene Name stimmt nicht mit dem Unternehmensnamen überein.");
  await db.delete(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId));
  await audit(null, ctx.actor, "workspace.deleted", "workspace", ctx.workspaceId, { name: w.name });
}
