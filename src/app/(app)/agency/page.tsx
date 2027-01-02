import { requireCtx } from "@/lib/session";
import { agencyOverview } from "@/server/agency";
import { Badge, Card, Notice, PageHeader, fmtDate } from "@/components/ui";
import { switchWorkspaceAction } from "@/app/actions";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { getPlan } from "@/lib/plans";
import Link from "next/link";

export const metadata = { title: "Agentur" };
export const dynamic = "force-dynamic";

export default async function AgencyPage() {
  const { ctx, user } = await requireCtx();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  if (!getPlan(org.plan).features.agency) {
    return (
      <div>
        <PageHeader title="Agentur" subtitle="Alle Kunden in einer Übersicht." />
        <Notice tone="neutral">Das Agentur-Dashboard gibt es im Agency-Tarif. Dein Tarif: {getPlan(org.plan).name}.</Notice>
      </div>
    );
  }
  const rows = await agencyOverview(user.id, ctx.organizationId);
  const sum = (k: "leads" | "newLeads30" | "openTasks" | "pendingApprovals" | "failedRuns7") => rows.reduce((a, r) => a + r[k], 0);
  const attention = rows.filter((r) => r.failedRuns7 > 0 || r.overdueTasks > 0 || r.pendingApprovals > 0);
  return (
    <div>
      <PageHeader title="Agentur" subtitle={`${rows.length} Kunden. Zahlen kommen direkt aus den Daten jedes Kunden.`} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[["Leads gesamt", sum("leads")], ["Neue Leads (30 Tage)", sum("newLeads30")], ["Offene Aufgaben", sum("openTasks")], ["Wartet auf Freigabe", sum("pendingApprovals")], ["Fehlgeschlagene Läufe (7 Tage)", sum("failedRuns7")]].map(([l, v]) => (
          <Card key={String(l)}><p className="text-xs font-medium uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-2xl font-semibold">{v}</p></Card>
        ))}
      </div>
      {attention.length > 0 && <Notice tone="warn">Aufmerksamkeit nötig bei: {attention.map((r) => r.name).join(", ")}.</Notice>}
      <Card className="mt-4 overflow-x-auto p-0">
        <table className="w-full min-w-[60rem] text-sm">
          <thead><tr className="border-b border-line text-left text-xs uppercase text-muted"><th className="px-3 py-2 font-medium">Kunde</th><th className="px-3 py-2 font-medium">Leads</th><th className="px-3 py-2 font-medium">Neu (30 T.)</th><th className="px-3 py-2 font-medium">Gewonnen (30 T.)</th><th className="px-3 py-2 font-medium">Aufgaben offen</th><th className="px-3 py-2 font-medium">Überfällig</th><th className="px-3 py-2 font-medium">Automationen</th><th className="px-3 py-2 font-medium">Fehler (7 T.)</th><th className="px-3 py-2 font-medium">Freigaben</th><th className="px-3 py-2 font-medium">Letzter Lead</th><th className="px-3 py-2 font-medium"></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 font-medium">{r.name}</td><td className="px-3">{r.leads}</td><td className="px-3">{r.newLeads30}</td><td className="px-3">{r.wonLeads30}</td><td className="px-3">{r.openTasks}</td>
              <td className="px-3">{r.overdueTasks > 0 ? <Badge tone="warn">{r.overdueTasks}</Badge> : 0}</td><td className="px-3">{r.activeAutomations}</td>
              <td className="px-3">{r.failedRuns7 > 0 ? <Badge tone="warn">{r.failedRuns7}</Badge> : 0}</td><td className="px-3">{r.pendingApprovals}</td>
              <td className="px-3 text-muted">{r.lastLeadAt ? fmtDate(r.lastLeadAt) : "–"}</td>
              <td className="px-3"><form action={switchWorkspaceAction}><input type="hidden" name="workspaceId" value={r.id} /><button className="rounded-lg border border-line px-2.5 py-1 text-sm hover:bg-stone-50">Öffnen</button></form></td>
            </tr>))}</tbody>
        </table>
      </Card>
      <p className="mt-3 text-xs text-muted">Neue Kunden legst du unter <Link href="/team" className="underline">Team</Link> an. Es werden nur Kunden gezeigt, in denen du Inhaber oder Admin bist.</p>
    </div>
  );
}
