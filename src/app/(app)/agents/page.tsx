import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listAgents } from "@/server/workspace";
import { Badge, Card, EmptyState, PageHeader, Notice } from "@/components/ui";
import { AgentForm } from "@/components/agent-form";
import { getPlan } from "@/lib/plans";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { can } from "@/lib/rbac";

export const metadata = { title: "KI-Agenten" };
export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const { ctx } = await requireCtx();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  if (!plan.features.agents) return <div><PageHeader title="KI-Agenten" /><Notice tone="neutral">KI-Agenten sind ab dem Pro-Tarif verfügbar. Dein Tarif: {plan.name}.</Notice></div>;
  const agents = await listAgents(ctx);
  return (
    <div>
      <PageHeader title="KI-Agenten" subtitle="Eigene Assistenten mit klarer Aufgabe, eigenem Chat und nur den Rechten, die du ihnen gibst." />
      {agents.length === 0 ? <EmptyState title="Noch kein Agent" text="Erstelle unten deinen ersten Agenten." /> : <div className="grid gap-3 md:grid-cols-2">{agents.map((a) => <Link key={a.id} href={`/agents/${a.id}`} className="rounded-xl border border-line bg-surface p-4 hover:border-brand/40"><div className="flex justify-between gap-2"><p className="font-medium">{a.name}</p><Badge tone={a.enabled ? "ok" : "neutral"}>{a.enabled ? "Aktiv" : "Aus"}</Badge></div><p className="mt-1 text-sm text-muted">{a.role}</p><p className="mt-2 text-xs text-muted">{a.allowedTools.length} Werkzeuge</p></Link>)}</div>}
      {can(ctx.role, "agents:write") && <Card title="Neuer Agent" className="mt-8"><AgentForm /></Card>}
    </div>
  );
}
