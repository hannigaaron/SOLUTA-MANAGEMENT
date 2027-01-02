import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/session";
import { leadDetail, listStages } from "@/server/crm";
import { listAutomations } from "@/server/automations/engine";
import { Badge, Card, Field, inputCls, PageHeader, fmtDate, btn, cx } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { addNoteAction, createTaskAction, deleteLeadAction, moveLeadAction, runAutomationOnLeadAction, toggleTaskAction, updateLeadAction } from "@/app/actions";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx } = await requireCtx();
  const d = await leadDetail(ctx, id);
  if (!d) notFound();
  const { lead, activities, tasks, messages } = d;
  const stages = await listStages(ctx);
  const stage = stages.find((s) => s.id === lead.stageId);
  const manualAutos = (await listAutomations(ctx)).filter((a) => a.triggerType === "manual" && a.status === "active");
  const write = can(ctx.role, "crm:write");

  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/crm" className="text-muted hover:text-ink">← Zurück zum CRM</Link></p>
      <PageHeader title={lead.name} subtitle={<span className="flex flex-wrap items-center gap-2">{stage && <Badge tone="brand">{stage.name}</Badge>}{lead.category && <Badge tone={lead.category === "heiß" ? "danger" : "warn"}>{lead.category}{lead.score !== null ? ` · ${lead.score}` : ""}</Badge>}<span>Quelle: {lead.source}</span>{lead.marketingConsent ? <Badge tone="ok">Marketing-Einwilligung</Badge> : <Badge>Keine Marketing-Einwilligung</Badge>}</span>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {write && (
            <Card title="Phase">
              <form action={moveLeadAction} className="flex flex-wrap gap-2"><input type="hidden" name="leadId" value={lead.id} />
                <label className="sr-only" htmlFor="stage">Phase</label>
                <select id="stage" name="stageId" defaultValue={lead.stageId ?? ""} className={cx(inputCls, "max-w-xs")}>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <button className={cx(btn.base, btn.secondary)}>Phase wechseln</button>
              </form>
            </Card>
          )}
          <Card title="Verlauf">
            {write && <ActionForm action={addNoteAction} resetOnSuccess className="mb-4 flex gap-2"><input type="hidden" name="leadId" value={lead.id} /><input name="text" placeholder="Notiz hinzufügen" aria-label="Notiz" className={inputCls} required /><SubmitButton variant="secondary">Speichern</SubmitButton></ActionForm>}
            <ul className="space-y-3">{activities.map((a) => <li key={a.id} className="flex gap-3 text-sm"><span className="w-28 shrink-0 text-xs text-muted">{fmtDate(a.createdAt, true)}</span><span>{a.summary}</span></li>)}</ul>
          </Card>
          <Card title="E-Mails">
            {messages.length === 0 ? <p className="text-sm text-muted">Noch keine E-Mails.</p> : <ul className="divide-y divide-line">{messages.map((m) => <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span className="truncate">{m.subject}</span><Badge tone={m.status === "sent" ? "ok" : m.status === "failed" ? "danger" : "neutral"}>{m.status === "draft" ? "Entwurf" : m.status === "approved" ? "Freigegeben" : m.status === "sent" ? "Gesendet" : m.status === "failed" ? "Fehlgeschlagen" : "Abgelehnt"}</Badge></li>)}</ul>}
            <p className="mt-2 text-xs text-muted"><Link href="/inbox" className="underline">Zum Postausgang</Link></p>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Daten">
            <ActionForm action={updateLeadAction} className="space-y-3"><input type="hidden" name="leadId" value={lead.id} />
              <Field label="Name"><input name="name" defaultValue={lead.name} className={inputCls} disabled={!write} /></Field>
              <Field label="E-Mail"><input name="email" defaultValue={lead.email ?? ""} className={inputCls} disabled={!write} /></Field>
              <Field label="Telefon"><input name="phone" defaultValue={lead.phone ?? ""} className={inputCls} disabled={!write} /></Field>
              <Field label="Firma"><input name="company" defaultValue={lead.company ?? ""} className={inputCls} disabled={!write} /></Field>
              <Field label="Auftragswert (€)"><input name="value" defaultValue={lead.dealValueCents ? String(lead.dealValueCents / 100) : ""} className={inputCls} disabled={!write} /></Field>
              <Field label="Notizen"><textarea name="notes" rows={3} defaultValue={lead.notes ?? ""} className={inputCls} disabled={!write} /></Field>
              {write && <SubmitButton>Speichern</SubmitButton>}
            </ActionForm>
          </Card>
          <Card title="Aufgaben">
            <ul className="space-y-2">{tasks.map((t) => <li key={t.id} className="flex items-center gap-2 text-sm"><form action={toggleTaskAction}><input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="done" value={t.doneAt ? "0" : "1"} /><button aria-label={t.doneAt ? "Wieder öffnen" : "Erledigen"} className={`h-5 w-5 rounded border ${t.doneAt ? "border-brand bg-brand text-white" : "border-stone-300"}`}>{t.doneAt ? "✓" : ""}</button></form><span className={t.doneAt ? "text-muted line-through" : ""}>{t.title}</span></li>)}</ul>
            {write && <ActionForm action={createTaskAction} resetOnSuccess className="mt-3 space-y-2"><input type="hidden" name="leadId" value={lead.id} /><input name="title" placeholder="Neue Aufgabe" aria-label="Neue Aufgabe" required className={inputCls} /><input name="due" type="date" aria-label="Fällig am" className={inputCls} /><SubmitButton variant="secondary">Aufgabe anlegen</SubmitButton></ActionForm>}
          </Card>
          {write && manualAutos.length > 0 && (
            <Card title="Automatisierung starten">
              <ActionForm action={runAutomationOnLeadAction} className="space-y-2"><input type="hidden" name="leadId" value={lead.id} /><select name="automationId" aria-label="Automatisierung" className={inputCls}>{manualAutos.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><SubmitButton variant="secondary">Starten</SubmitButton></ActionForm>
            </Card>
          )}
          {write && (
            <Card title="Datenschutz">
              <p className="mb-2 text-xs text-muted">Löscht den Lead mit Verlauf, Aufgaben und Einwilligungsnachweisen endgültig.</p>
              <form action={deleteLeadAction}><input type="hidden" name="leadId" value={lead.id} /><ConfirmButton message="Lead endgültig löschen? Das kann nicht rückgängig gemacht werden.">Lead endgültig löschen</ConfirmButton></form>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
