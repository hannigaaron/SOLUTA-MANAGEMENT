import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/session";
import { getAutomation, listRuns } from "@/server/automations/engine";
import { AutomationBuilder } from "@/components/automation-builder";
import { ACTION_META, RUN_LABEL, RUN_TONE } from "@/server/automations/meta";
import { Badge, Card, PageHeader, btn, cx, fmtDate, Notice } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { automationStatusAction, deleteAutomationAction, testAutomationAction } from "@/app/actions";
import { can } from "@/lib/rbac";
import { getWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

export default async function AutomationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  const { ctx } = await requireCtx();
  const a = await getAutomation(ctx, id);
  if (!a) notFound();
  const [runs, w] = await Promise.all([listRuns(ctx, id, 20), getWorkspace(ctx)]);
  const write = can(ctx.role, "automations:write");
  const statusForm = (status: string, label: string, primary = false) => (
    <form action={automationStatusAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value={status} /><button className={cx(btn.base, primary ? btn.primary : btn.secondary)}>{label}</button></form>
  );
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/automations" className="text-muted hover:text-ink">← Automationen</Link></p>
      <PageHeader title={a.name} subtitle={<span className="flex items-center gap-2"><Badge tone={a.status === "active" ? "ok" : a.status === "paused" ? "warn" : "neutral"}>{a.status === "active" ? "Aktiv" : a.status === "paused" ? "Pausiert" : "Entwurf"}</Badge>{a.createdBy === "ai" && <Badge tone="brand">von KI erstellt</Badge>}</span>}
        actions={write ? <>
          <form action={testAutomationAction}><input type="hidden" name="id" value={a.id} /><button className={cx(btn.base, btn.secondary)}>Testen (Trockenlauf)</button></form>
          {a.status === "active" ? statusForm("paused", "Pausieren") : statusForm("active", "Aktivieren", true)}
        </> : null} />
      {error && <div className="mb-4"><Notice tone="danger">{error}</Notice></div>}
      {w.automationsPaused && <div className="mb-4"><Notice tone="warn">Alle Automationen sind pausiert (Not-Aus). Auch diese läuft erst nach „Alle fortsetzen“.</Notice></div>}
      {a.status !== "active" && <div className="mb-4"><Notice tone="neutral">Der Trockenlauf prüft alle Schritte mit deinem neuesten Lead, ohne etwas zu verändern oder zu senden. Echte Aktionen laufen erst nach „Aktivieren“.</Notice></div>}
      <AutomationBuilder id={a.id} name={a.name} description={a.description ?? ""} triggerType={a.triggerType} schedule={a.triggerConfig as never} toStage={String((a.triggerConfig as { toStage?: string }).toStage ?? "")} initialSteps={a.steps} actions={ACTION_META} readOnly={!write} />
      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold">Läufe</h2>
        {runs.length === 0 ? <p className="text-sm text-muted">Noch keine Läufe.</p> : <Card className="p-0"><ul className="divide-y divide-line">{runs.map(({ run }) => <li key={run.id}><Link href={`/automations/runs/${run.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm hover:bg-stone-50"><span className="text-muted">{fmtDate(run.createdAt, true)}{run.isTest ? " · Trockenlauf" : ""}</span><Badge tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status]}</Badge></Link></li>)}</ul></Card>}
      </section>
      {write && <form action={deleteAutomationAction} className="mt-8"><input type="hidden" name="id" value={a.id} /><ConfirmButton message="Automatisierung und Protokoll endgültig löschen?">Automatisierung löschen</ConfirmButton></form>}
    </div>
  );
}
