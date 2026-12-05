import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listAutomations, listRuns } from "@/server/automations/engine";
import { TEMPLATES } from "@/server/automations/templates";
import { TRIGGER_LABEL, type TriggerType } from "@/server/automations/trigger";
import { Badge, Card, EmptyState, PageHeader, ButtonLink, fmtDate, btn, cx, Notice } from "@/components/ui";
import { createFromTemplateAction, pauseAllAction } from "@/app/actions";
import { RUN_LABEL, RUN_TONE } from "@/server/automations/meta";
import { getWorkspace } from "@/server/workspace";
import { can } from "@/lib/rbac";

export const metadata = { title: "Automationen" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: "ok" | "neutral" | "warn" | "danger" }> = { active: { label: "Aktiv", tone: "ok" }, paused: { label: "Pausiert", tone: "warn" }, draft: { label: "Entwurf", tone: "neutral" } };
export default async function AutomationsPage() {
  const { ctx } = await requireCtx();
  const [autos, runs, w] = await Promise.all([listAutomations(ctx), listRuns(ctx, undefined, 15), getWorkspace(ctx)]);
  const write = can(ctx.role, "automations:write");
  return (
    <div>
      <PageHeader title="Automationen" subtitle="Wenn etwas passiert, erledigt Soluta die nächsten Schritte. Erst testen, dann aktivieren."
        actions={<>{write && <form action={pauseAllAction}><input type="hidden" name="paused" value={w.automationsPaused ? "0" : "1"} /><button className={cx(btn.base, w.automationsPaused ? btn.primary : btn.danger)}>{w.automationsPaused ? "Alle fortsetzen" : "Alle pausieren (Not-Aus)"}</button></form>}{write && <ButtonLink href="/automations/new">Eigene erstellen</ButtonLink>}</>} />
      {w.automationsPaused && <div className="mb-4"><Notice tone="warn">Alle Automationen sind pausiert. Laufende und neue Läufe warten, bis du sie fortsetzt.</Notice></div>}
      {autos.length === 0 ? <EmptyState title="Noch keine Automatisierung" text="Starte mit einer Vorlage unten. Sie wird als Entwurf angelegt." /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {autos.map((a) => (
            <Link key={a.id} href={`/automations/${a.id}`} className="rounded-xl border border-line bg-surface p-4 hover:border-brand/40">
              <div className="flex items-start justify-between gap-2"><p className="font-medium">{a.name}</p><Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge></div>
              <p className="mt-1 text-sm text-muted">Auslöser: {TRIGGER_LABEL[a.triggerType as TriggerType]} · {a.steps.length} Schritte{a.createdBy === "ai" ? " · von KI erstellt" : ""}</p>
            </Link>
          ))}
        </div>
      )}
      {write && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold">Vorlagen</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {TEMPLATES.map((t) => (
              <Card key={t.key}>
                <p className="font-medium">{t.name}</p><p className="mt-1 text-sm text-muted">{t.description}</p>
                {t.needs && <p className="mt-1 text-xs text-muted">Empfohlen: {t.needs.join(", ")}</p>}
                <form action={createFromTemplateAction} className="mt-3"><input type="hidden" name="key" value={t.key} /><button className={cx(btn.base, btn.secondary)}>Vorlage verwenden</button></form>
              </Card>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Weitere Vorlagen (Termin-Erinnerung, Zahlung fehlgeschlagen, Wochenbericht) brauchen Kalender-, Zahlungs- oder Zeitplan-Integrationen und sind noch nicht verfügbar.</p>
        </section>
      )}
      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold">Letzte Läufe</h2>
        {runs.length === 0 ? <p className="text-sm text-muted">Noch keine Läufe.</p> : (
          <Card className="p-0"><ul className="divide-y divide-line">{runs.map(({ run, name }) => (
            <li key={run.id}><Link href={`/automations/runs/${run.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm hover:bg-stone-50"><span>{name}{run.isTest && <span className="ml-2 text-xs text-muted">(Trockenlauf)</span>}</span><span className="flex items-center gap-3"><span className="text-xs text-muted">{fmtDate(run.createdAt, true)}</span><Badge tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status]}</Badge></span></Link></li>
          ))}</ul></Card>
        )}
      </section>
    </div>
  );
}
