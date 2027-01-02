import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/session";
import { runDetail } from "@/server/automations/engine";
import { ACTIONS } from "@/server/automations/actions";
import { RUN_LABEL, RUN_TONE } from "@/server/automations/meta";
import { Badge, Card, PageHeader, fmtDate, Notice, btn, cx } from "@/components/ui";
import { cancelRunAction } from "@/app/actions";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const { ctx } = await requireCtx();
  const d = await runDetail(ctx, runId);
  if (!d) notFound();
  const [a] = await db.select().from(schema.automations).where(eq(schema.automations.id, d.run.automationId)).limit(1);
  const { run, steps } = d;
  const active = ["queued", "running", "waiting"].includes(run.status);
  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-2 text-sm"><Link href={`/automations/${run.automationId}`} className="text-muted hover:text-ink">← {a?.name ?? "Automatisierung"}</Link></p>
      <PageHeader title="Ablaufprotokoll" subtitle={`${fmtDate(run.createdAt, true)}${run.isTest ? " · Trockenlauf (keine echten Aktionen)" : ""}`}
        actions={<>{<Badge tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status]}</Badge>}{active && can(ctx.role, "automations:write") && <form action={cancelRunAction}><input type="hidden" name="runId" value={run.id} /><button className={cx(btn.base, btn.danger)}>Abbrechen</button></form>}</>} />
      {run.error && <div className="mb-4"><Notice tone={run.status === "failed" ? "danger" : "neutral"}>{run.error}</Notice></div>}
      <Card>
        <ol className="space-y-4">
          {run.stepsSnapshot.map((st, i) => {
            const logs = steps.filter((s) => s.stepIndex === i);
            const last = logs.at(-1);
            const status = last?.status ?? (i < run.currentStep ? "succeeded" : "pending");
            return (
              <li key={i} className="flex gap-3">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${status === "succeeded" ? "bg-ok-soft text-ok" : status === "failed" ? "bg-danger-soft text-danger" : status === "skipped" ? "bg-warn-soft text-warn" : "bg-stone-100 text-stone-500"}`}>{status === "succeeded" ? "✓" : status === "failed" ? "!" : i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{ACTIONS[st.type]?.label ?? st.type}</p>
                  {logs.map((l) => (
                    <div key={l.id} className="mt-1 text-sm">
                      {l.error ? <p className="text-danger">Versuch {l.attempt}: {l.error}</p> : <p className="break-words text-muted">{String((l.output as { preview?: string; note?: string }).preview ?? JSON.stringify(l.output))}</p>}
                    </div>
                  ))}
                  {status === "pending" && <p className="text-sm text-muted">{run.status === "waiting" && i === run.currentStep ? "Wartet auf den nächsten Zeitpunkt" : "Noch nicht ausgeführt"}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      </Card>
      {run.status === "failed" && <p className="mt-4 text-sm text-muted">So behebst du das: Prüfe die Fehlermeldung oben, passe den Schritt an und starte die Automatisierung erneut (neues Ereignis oder manueller Start).</p>}
    </div>
  );
}
