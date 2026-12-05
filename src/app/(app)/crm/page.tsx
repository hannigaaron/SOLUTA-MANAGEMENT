import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listLeads, listStages } from "@/server/crm";
import { Badge, Card, EmptyState, Field, inputCls, PageHeader, btn, cx, fmtDate } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { addStageAction, createLeadAction, moveLeadAction, renameStageAction } from "@/app/actions";
import { can } from "@/lib/rbac";

export const metadata = { title: "CRM" };
export const dynamic = "force-dynamic";

export default async function CrmPage({ searchParams }: { searchParams: Promise<{ q?: string; neu?: string; ansicht?: string }> }) {
  const { ctx } = await requireCtx();
  const sp = await searchParams;
  const [stages, leads] = await Promise.all([listStages(ctx), listLeads(ctx, { q: sp.q })]);
  const write = can(ctx.role, "crm:write");
  const list = sp.ansicht === "liste";
  const catTone = (c: string | null) => (c === "heiß" ? "danger" : c === "warm" ? "warn" : c === "kalt" ? "neutral" : "neutral") as "danger" | "warn" | "neutral";

  return (
    <div>
      <PageHeader title="CRM" subtitle="Alle Leads und Kunden in deiner Pipeline. Phasen kannst du unten anpassen."
        actions={<>
          <Link href={`/crm?ansicht=${list ? "board" : "liste"}`} className={cx(btn.base, btn.secondary)}>{list ? "Board-Ansicht" : "Listen-Ansicht"}</Link>
          {write && <a href="#neuer-lead" className={cx(btn.base, btn.primary)}>Neuer Lead</a>}
        </>} />
      <form className="mb-4"><label className="sr-only" htmlFor="q">Suche</label><input id="q" name="q" defaultValue={sp.q} placeholder="Suche nach Name, E-Mail oder Firma" className={cx(inputCls, "max-w-sm")} /></form>

      {leads.length === 0 && !sp.q ? (
        <EmptyState title="Noch keine Leads" text="Lege einen Lead an, importiere später Kontakte oder erstelle einen Funnel mit Formular. Neue Anfragen landen automatisch hier." />
      ) : list ? (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase text-muted"><th className="px-4 py-2">Name</th><th>Phase</th><th>Quelle</th><th>Kategorie</th><th>Letzte Aktivität</th></tr></thead>
            <tbody>{leads.map((l) => <tr key={l.id} className="border-b border-line last:border-0 hover:bg-stone-50"><td className="px-4 py-2"><Link href={`/crm/${l.id}`} className="font-medium text-brand hover:underline">{l.name}</Link><div className="text-xs text-muted">{l.email}</div></td><td>{stages.find((s) => s.id === l.stageId)?.name}</td><td>{l.source}</td><td>{l.category ? <Badge tone={catTone(l.category)}>{l.category}</Badge> : "–"}</td><td className="text-muted">{fmtDate(l.lastActivityAt)}</td></tr>)}</tbody>
          </table>
        </Card>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-3" role="list" aria-label="Pipeline">
          {stages.map((s) => {
            const col = leads.filter((l) => l.stageId === s.id);
            return (
              <section key={s.id} role="listitem" className="w-64 shrink-0 rounded-xl border border-line bg-stone-100/60 p-2" aria-label={s.name}>
                <h2 className="flex items-center justify-between px-2 py-1.5 text-sm font-semibold">{s.name}<span className="text-xs font-normal text-muted">{col.length}</span></h2>
                <div className="space-y-2">
                  {col.map((l) => (
                    <article key={l.id} className="rounded-lg border border-line bg-surface p-3 shadow-sm">
                      <Link href={`/crm/${l.id}`} className="block text-sm font-medium hover:underline">{l.name}</Link>
                      <p className="truncate text-xs text-muted">{l.company ?? l.email ?? l.source}</p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {l.category ? <Badge tone={catTone(l.category)}>{l.category}</Badge> : <span />}
                        {write && (
                          <form action={moveLeadAction} className="flex items-center gap-1">
                            <input type="hidden" name="leadId" value={l.id} />
                            <label className="sr-only" htmlFor={`m-${l.id}`}>Phase von {l.name}</label>
                            <select id={`m-${l.id}`} name="stageId" defaultValue={s.id} className="max-w-[7.5rem] rounded border border-line bg-surface px-1 py-1 text-xs">{stages.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
                            <button className="rounded border border-line px-1.5 py-1 text-xs hover:bg-stone-50" aria-label="Verschieben">OK</button>
                          </form>
                        )}
                      </div>
                    </article>
                  ))}
                  {col.length === 0 && <p className="px-2 py-3 text-xs text-muted">Leer</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {write && (
        <div className="mt-8 grid gap-4 lg:grid-cols-3">
          <Card title="Neuer Lead" className="lg:col-span-2"><div id="neuer-lead" />
            <ActionForm action={createLeadAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Name"><input name="name" required className={inputCls} /></Field>
              <Field label="E-Mail"><input name="email" type="email" className={inputCls} /></Field>
              <Field label="Telefon"><input name="phone" className={inputCls} /></Field>
              <Field label="Firma"><input name="company" className={inputCls} /></Field>
              <Field label="Quelle"><input name="source" defaultValue="manual" className={inputCls} /></Field>
              <Field label="Auftragswert (€)" hint="Optional"><input name="value" inputMode="decimal" className={inputCls} /></Field>
              <div className="sm:col-span-2"><Field label="Notizen"><textarea name="notes" rows={2} className={inputCls} /></Field></div>
              <div className="sm:col-span-2"><SubmitButton>Lead anlegen</SubmitButton></div>
            </ActionForm>
          </Card>
          <Card title="Phasen anpassen">
            <ul className="space-y-2">{stages.map((s) => <li key={s.id}><ActionForm action={renameStageAction} className="flex gap-2"><input type="hidden" name="stageId" value={s.id} /><input name="name" defaultValue={s.name} aria-label={`Name der Phase ${s.name}`} className={inputCls} /><SubmitButton variant="secondary">OK</SubmitButton></ActionForm></li>)}</ul>
            <ActionForm action={addStageAction} className="mt-3 flex gap-2"><input name="name" placeholder="Neue Phase" aria-label="Neue Phase" className={inputCls} /><SubmitButton variant="secondary">Hinzufügen</SubmitButton></ActionForm>
          </Card>
        </div>
      )}
    </div>
  );
}
