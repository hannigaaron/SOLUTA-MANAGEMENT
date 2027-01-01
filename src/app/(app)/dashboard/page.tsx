import { isShopEdition } from "@/lib/edition";
import { RUN_LABEL } from "@/server/automations/meta";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, and } from "drizzle-orm";
import { requireCtx } from "@/lib/session";
import { businessMetrics, type Period } from "@/server/metrics";
import { listOpenTasks } from "@/server/crm";
import { db, schema } from "@/db";
import { ButtonLink, Card, Badge, Stat, fmtDate, EmptyState } from "@/components/ui";
import { toggleTaskAction } from "@/app/actions";
import { aiConfigured } from "@/server/ai/client";
import { getWorkspace } from "@/server/workspace";
import { emailConfigured } from "@/server/mail";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const PERIODS: { key: Period; label: string }[] = [
  { key: "today", label: "Heute" }, { key: "week", label: "Woche" }, { key: "month", label: "Monat" }, { key: "last_month", label: "Letzter Monat" },
];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { ctx, user } = await requireCtx();
  const w = await getWorkspace(ctx);
  if (isShopEdition()) redirect("/shop");
  if (!w.onboardingCompleted) redirect("/onboarding");
  const sp = await searchParams;
  const period = (PERIODS.find((x) => x.key === sp.p)?.key ?? "month") as Period;
  const m = await businessMetrics(ctx, period);
  const tasks = await listOpenTasks(ctx, 6);
  const activity = await db.select({ a: schema.leadActivities, lead: schema.leads.name }).from(schema.leadActivities).innerJoin(schema.leads, eq(schema.leads.id, schema.leadActivities.leadId)).where(eq(schema.leadActivities.workspaceId, ctx.workspaceId)).orderBy(desc(schema.leadActivities.createdAt)).limit(6);
  const autos = await db.select().from(schema.automations).where(eq(schema.automations.workspaceId, ctx.workspaceId));
  const [lastRun] = await db.select().from(schema.automationRuns).where(and(eq(schema.automationRuns.workspaceId, ctx.workspaceId), eq(schema.automationRuns.isTest, false))).orderBy(desc(schema.automationRuns.createdAt)).limit(1);
  const mailOk = await emailConfigured(ctx.workspaceId);

  // Hinweise: ausschließlich regelbasiert aus echten Daten, keine KI-Schätzung
  const hints: { text: string; href: string }[] = [];
  if (m.staleLeads7d > 0) hints.push({ text: `${m.staleLeads7d} Lead(s) in offenen Phasen ohne Aktivität seit 7 Tagen.`, href: "/crm" });
  if (m.failedAutomationRuns > 0) hints.push({ text: `${m.failedAutomationRuns} Automatisierungs-Lauf/Läufe sind fehlgeschlagen.`, href: "/automations" });
  if (m.draftEmailsWaiting > 0) hints.push({ text: `${m.draftEmailsWaiting} E-Mail-Entwurf/Entwürfe warten auf deine Freigabe.`, href: "/inbox" });
  if (m.overdueTasks > 0) hints.push({ text: `${m.overdueTasks} Aufgabe(n) sind überfällig.`, href: "/crm" });
  if (m.activeAutomations === 0) hints.push({ text: "Du hast noch keine aktive Automatisierung. Starte mit der Vorlage „Neuer Lead“.", href: "/automations" });
  if (!mailOk) hints.push({ text: "E-Mail-Versand ist nicht eingerichtet. Freigegebene E-Mails werden nicht gesendet.", href: "/integrations" });

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Hallo {user.name.split(" ")[0]}</h1>
          <p className="text-sm text-muted">{w.name} · {m.period}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/crm?neu=1">Lead anlegen</ButtonLink>
          <ButtonLink href="/funnels" variant="secondary">Funnel erstellen</ButtonLink>
          <ButtonLink href="/assistant" variant="secondary">KI fragen</ButtonLink>
        </div>
      </div>

      <nav className="mb-4 flex gap-1 overflow-x-auto" aria-label="Zeitraum">
        {PERIODS.map((x) => (
          <Link key={x.key} href={`/dashboard?p=${x.key}`} aria-current={x.key === period ? "page" : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${x.key === period ? "bg-ink text-white" : "text-muted hover:bg-stone-100"}`}>{x.label}</Link>
        ))}
      </nav>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Neue Leads" value={m.leads} hint={`${m.formSubmissions} über Formulare`} />
        <Stat label="Neue Kunden" value={m.newCustomers} hint={`${m.activeCustomers} Kunden insgesamt`} />
        <Stat label="Konversion" value={m.conversionRate === null ? "–" : `${m.conversionRate} %`} hint="Neue Kunden / neue Leads im Zeitraum" />
        <Stat label="Erfasster Auftragswert" value={`${m.capturedDealValueEur.toLocaleString("de-DE")} €`} hint="Aus Leads, die Kunde wurden. Kein Zahlungseingang." />
      </div>
      <p className="mt-2 text-xs text-muted">Umsatz aus Zahlungen, Werbeausgaben und Kosten pro Lead werden erst angezeigt, wenn Stripe bzw. Werbekonten verbunden sind. Diese Integrationen sind noch nicht verfügbar.</p>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card title="Hinweise für dich" className="lg:col-span-2">
          {hints.length === 0 ? <p className="text-sm text-muted">Alles im grünen Bereich. Es liegt nichts Dringendes an.</p> : (
            <ul className="space-y-2">{hints.map((h) => <li key={h.text}><Link href={h.href} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-stone-50"><span aria-hidden>→</span><span>{h.text}</span></Link></li>)}</ul>
          )}
          {!aiConfigured() && <p className="mt-3 text-xs text-muted">Die KI-Analyse ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt). Diese Hinweise sind regelbasiert.</p>}
        </Card>
        <Card title="Automationen" action={<Link href="/automations" className="text-sm text-brand underline">Alle</Link>}>
          <p className="text-sm"><span className="text-2xl font-semibold tabular-nums">{m.activeAutomations}</span> aktiv von {autos.length}</p>
          {lastRun ? <p className="mt-2 text-xs text-muted">Letzter Lauf: {fmtDate(lastRun.createdAt, true)} <Badge tone={lastRun.status === "failed" ? "danger" : lastRun.status === "succeeded" ? "ok" : "neutral"}>{RUN_LABEL[lastRun.status] ?? lastRun.status}</Badge></p> : <p className="mt-2 text-xs text-muted">Noch keine Läufe.</p>}
          {w.automationsPaused && <p className="mt-2"><Badge tone="warn">Alle pausiert</Badge></p>}
        </Card>

        <Card title="Anstehende Aufgaben" className="lg:col-span-2" action={<span className="text-xs text-muted">{m.openTasks} offen</span>}>
          {tasks.length === 0 ? <EmptyState title="Keine offenen Aufgaben" text="Aufgaben entstehen manuell, durch Automationen oder durch den KI-Assistenten." /> : (
            <ul className="divide-y divide-line">
              {tasks.map(({ task, leadName }) => (
                <li key={task.id} className="flex items-center gap-3 py-2">
                  <form action={toggleTaskAction}><input type="hidden" name="taskId" value={task.id} /><input type="hidden" name="done" value="1" /><button aria-label={`Aufgabe erledigen: ${task.title}`} className="h-5 w-5 rounded border border-stone-300 hover:bg-brand-soft" /></form>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm">{task.title}</p>{leadName && <p className="text-xs text-muted">{leadName}</p>}</div>
                  <span className={`text-xs ${task.dueAt && task.dueAt < new Date() ? "text-danger" : "text-muted"}`}>{task.dueAt ? fmtDate(task.dueAt) : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Leads nach Quelle">
          {m.leadsBySource.length === 0 ? <p className="text-sm text-muted">Noch keine Leads in diesem Zeitraum.</p> : (
            <ul className="space-y-2">{m.leadsBySource.map((s) => <li key={s.source}><div className="flex justify-between text-sm"><span className="truncate">{s.source}</span><span className="tabular-nums">{s.n}</span></div><div className="mt-1 h-1.5 rounded bg-stone-100"><div className="h-1.5 rounded bg-brand" style={{ width: `${Math.round((s.n / m.leadsBySource[0].n) * 100)}%` }} /></div></li>)}</ul>
          )}
        </Card>

        <Card title="Letzte Aktivitäten" className="lg:col-span-3">
          {activity.length === 0 ? <p className="text-sm text-muted">Sobald Leads angelegt werden, siehst du hier den Verlauf.</p> : (
            <ul className="divide-y divide-line">{activity.map(({ a, lead }) => <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span><strong className="font-medium">{lead}</strong> · {a.summary}</span><span className="text-xs text-muted">{fmtDate(a.createdAt, true)}</span></li>)}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}
