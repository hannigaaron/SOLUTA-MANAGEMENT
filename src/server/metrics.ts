import { and, eq, gte, lt, sql, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";

export type Period = "today" | "week" | "month" | "last_month";

export function periodRange(period: Period, now = new Date()): { from: Date; to: Date; label: string } {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (period === "today") return { from: new Date(y, m, d), to: new Date(y, m, d + 1), label: "Heute" };
  if (period === "week") {
    const dow = (now.getDay() + 6) % 7;
    return { from: new Date(y, m, d - dow), to: new Date(y, m, d - dow + 7), label: "Diese Woche" };
  }
  if (period === "last_month") return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1), label: "Letzter Monat" };
  return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1), label: "Dieser Monat" };
}

/** Nur echte Daten aus der Datenbank. Was nicht erfasst wird, wird als nicht verfügbar ausgewiesen. */
export async function businessMetrics(ctx: Ctx, period: Period = "month") {
  const { from, to, label } = periodRange(period);
  const ws = ctx.workspaceId;
  const inRange = (col: typeof schema.leads.createdAt) => and(gte(col, from), lt(col, to));

  const [leadsRow] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.leads).where(and(eq(schema.leads.workspaceId, ws), inRange(schema.leads.createdAt)));
  const [customersRow] = await db.select({ n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${schema.leads.dealValueCents}),0)::bigint` }).from(schema.leads).where(and(eq(schema.leads.workspaceId, ws), gte(schema.leads.customerSince, from), lt(schema.leads.customerSince, to)));
  const [activeCustomers] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.leads).where(and(eq(schema.leads.workspaceId, ws), sql`${schema.leads.customerSince} is not null`));
  const [tasksRow] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.tasks).where(and(eq(schema.tasks.workspaceId, ws), isNull(schema.tasks.doneAt)));
  const [overdue] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.tasks).where(and(eq(schema.tasks.workspaceId, ws), isNull(schema.tasks.doneAt), sql`${schema.tasks.dueAt} < now()`));
  const [subs] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.formSubmissions).where(and(eq(schema.formSubmissions.workspaceId, ws), gte(schema.formSubmissions.createdAt, from), lt(schema.formSubmissions.createdAt, to)));
  const [views] = await db.select({ n: sql<number>`coalesce(sum(${schema.pages.views}),0)::int` }).from(schema.pages).where(eq(schema.pages.workspaceId, ws));
  const bySource = await db.select({ source: schema.leads.source, n: sql<number>`count(*)::int` }).from(schema.leads).where(and(eq(schema.leads.workspaceId, ws), inRange(schema.leads.createdAt))).groupBy(schema.leads.source).orderBy(sql`count(*) desc`).limit(6);
  const [stale] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.leads).leftJoin(schema.pipelineStages, eq(schema.pipelineStages.id, schema.leads.stageId)).where(and(eq(schema.leads.workspaceId, ws), sql`(${schema.pipelineStages.kind} is null or ${schema.pipelineStages.kind} = 'open')`, sql`${schema.leads.lastActivityAt} < now() - interval '7 days'`));
  const [failedRuns] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.automationRuns).where(and(eq(schema.automationRuns.workspaceId, ws), eq(schema.automationRuns.status, "failed"), eq(schema.automationRuns.isTest, false), gte(schema.automationRuns.createdAt, from), lt(schema.automationRuns.createdAt, to)));
  const [activeAutos] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.automations).where(and(eq(schema.automations.workspaceId, ws), eq(schema.automations.status, "active")));
  const [pendingMsgs] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.outboundMessages).where(and(eq(schema.outboundMessages.workspaceId, ws), eq(schema.outboundMessages.status, "draft")));

  const leads = leadsRow.n;
  const newCustomers = customersRow.n;
  return {
    period: label,
    range: { from, to },
    leads,
    newCustomers,
    activeCustomers: activeCustomers.n,
    /** Neue Kunden im Zeitraum geteilt durch neue Leads im Zeitraum. Nur eine grobe Kennzahl, da Kunden aus früheren Leads stammen können. */
    conversionRate: leads > 0 ? Math.round((newCustomers / leads) * 1000) / 10 : null,
    capturedDealValueEur: Number(customersRow.value) / 100,
    openTasks: tasksRow.n,
    overdueTasks: overdue.n,
    formSubmissions: subs.n,
    pageViewsTotal: views.n,
    leadsBySource: bySource,
    staleLeads7d: stale.n,
    failedAutomationRuns: failedRuns.n,
    activeAutomations: activeAutos.n,
    draftEmailsWaiting: pendingMsgs.n,
    notAvailable: ["Umsatz aus Zahlungen (Stripe nicht verbunden)", "Werbeausgaben und Kosten pro Lead (keine Werbekonten verbunden)", "Ausgaben"],
  };
}
