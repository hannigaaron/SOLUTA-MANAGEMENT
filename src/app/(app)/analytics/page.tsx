import { requireCtx } from "@/lib/session";
import { businessMetrics } from "@/server/metrics";
import { Card, Notice, PageHeader, Stat } from "@/components/ui";
import { db, schema } from "@/db";
import { and, eq, sql, desc } from "drizzle-orm";

export const metadata = { title: "Analytics" };
export const dynamic = "force-dynamic";

export default async function Analytics() {
  const { ctx } = await requireCtx();
  const [month, last] = await Promise.all([businessMetrics(ctx, "month"), businessMetrics(ctx, "last_month")]);
  const pipeline = await db.select({ name: schema.pipelineStages.name, n: sql<number>`count(${schema.leads.id})::int`, value: sql<number>`coalesce(sum(${schema.leads.dealValueCents}),0)::bigint` })
    .from(schema.pipelineStages).leftJoin(schema.leads, eq(schema.leads.stageId, schema.pipelineStages.id))
    .where(eq(schema.pipelineStages.workspaceId, ctx.workspaceId)).groupBy(schema.pipelineStages.id, schema.pipelineStages.name, schema.pipelineStages.position).orderBy(schema.pipelineStages.position);
  const pages = await db.select().from(schema.pages).where(and(eq(schema.pages.workspaceId, ctx.workspaceId), eq(schema.pages.published, true))).orderBy(desc(schema.pages.views));
  const forms = await db.select().from(schema.forms).where(eq(schema.forms.workspaceId, ctx.workspaceId));
  const max = Math.max(1, ...pipeline.map((p) => p.n));
  const delta = (a: number, b: number) => (b === 0 ? "–" : `${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)} % zum Vormonat`);
  return (
    <div>
      <PageHeader title="Analytics" subtitle="Nur echte Daten aus deinem Soluta-Konto. Fehlende Datenquellen sind ausgewiesen." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Leads (Monat)" value={month.leads} hint={delta(month.leads, last.leads)} />
        <Stat label="Neue Kunden (Monat)" value={month.newCustomers} hint={delta(month.newCustomers, last.newCustomers)} />
        <Stat label="Konversion (Monat)" value={month.conversionRate === null ? "–" : `${month.conversionRate} %`} />
        <Stat label="Formular-Einsendungen" value={month.formSubmissions} />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card title="Pipeline">
          <ul className="space-y-2">{pipeline.map((p) => <li key={p.name}><div className="flex justify-between text-sm"><span>{p.name}</span><span className="tabular-nums">{p.n}{Number(p.value) > 0 ? ` · ${(Number(p.value) / 100).toLocaleString("de-DE")} €` : ""}</span></div><div className="mt-1 h-1.5 rounded bg-stone-100"><div className="h-1.5 rounded bg-brand" style={{ width: `${(p.n / max) * 100}%` }} /></div></li>)}</ul>
        </Card>
        <Card title="Seiten und Formulare">
          {pages.length === 0 ? <p className="text-sm text-muted">Keine veröffentlichten Seiten.</p> : <ul className="space-y-1 text-sm">{pages.map((p) => <li key={p.id} className="flex justify-between"><span className="truncate">{p.title}</span><span className="tabular-nums text-muted">{p.views} Aufrufe</span></li>)}</ul>}
          {forms.length > 0 && <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">{forms.map((f) => <li key={f.id} className="flex justify-between"><span className="truncate">{f.name}</span><span className="tabular-nums text-muted">{f.submissionsCount} Einsendungen</span></li>)}</ul>}
        </Card>
      </div>
      <div className="mt-6"><Notice tone="neutral">Nicht verfügbar: {month.notAvailable.join("; ")}. Sobald diese Integrationen existieren und verbunden sind, erscheinen die Kennzahlen hier. Es werden keine Werte geschätzt oder erfunden.</Notice></div>
    </div>
  );
}
