import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listTickets } from "@/server/shop-ops";
import { can } from "@/lib/rbac";
import { CopyText } from "@/components/copy-text";
import { Badge, Card, EmptyState, Field, fmtDate, inputCls, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { addTicketAction, ticketStatusAction } from "@/app/actions";

export const metadata = { title: "Kundenservice" };
export const dynamic = "force-dynamic";
const today = () => new Date().toISOString().slice(0, 10);

export default async function ServicePage() {
  const { ctx } = await requireCtx();
  const tickets = await listTickets(ctx);
  const write = can(ctx.role, "shop:write");
  const open = tickets.filter((t) => t.status === "open");
  const done = tickets.filter((t) => t.status === "done");
  return (
    <div>
      <PageHeader title="Kundenservice" subtitle="Trage die Frage und die Bestellnummer ein. Soluta schreibt die Antwort mit den echten Bestelldaten vor. Du prüfst, kopierst und sendest sie." />
      <p className="mb-4 text-sm"><Link href="/shop/vorlagen" className="text-brand hover:underline">Zu den Antwortvorlagen</Link></p>
      {write && (
        <Card title="Neue Anfrage">
          <ActionForm action={addTicketAction} className="space-y-3" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem_10rem]">
              <Field label="Worum geht es?"><input name="subject" required className={inputCls} placeholder="z. B. Paket nicht angekommen" /></Field>
              <Field label="Bestellnummer" hint="Optional"><input name="orderNo" className={inputCls} placeholder="#1001" /></Field>
              <Field label="Antworten bis" hint="Leer: in 2 Tagen"><input name="dueOn" type="date" min={today()} className={inputCls} /></Field>
            </div>
            <Field label="Notiz"><textarea name="note" rows={2} className={inputCls} /></Field>
            <SubmitButton>Anfrage speichern</SubmitButton>
          </ActionForm>
        </Card>
      )}
      <h2 className="mb-3 mt-8 text-lg font-semibold">Offen ({open.length})</h2>
      {open.length === 0 ? <EmptyState title="Nichts offen" text="Alle Anfragen sind beantwortet." /> : (
        <div className="space-y-3">{open.map((t) => (
          <Card key={t.id}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{t.subject}</span>{t.orderNo && <span className="text-sm text-muted">Bestellung {t.orderNo}</span>}<span className="flex-1" />{t.overdue && <Badge tone="danger">Überfällig</Badge>}<span className="text-xs text-muted">Frist {fmtDate(t.dueOn)}</span></div>
            {t.note && <p className="mt-1 text-sm text-muted">{t.note}</p>}
            <p className="mb-1 mt-3 text-xs font-medium text-muted">Vorbereitete Antwort</p>
            <CopyText key={t.reply.text} text={t.reply.text} label={`Antwort zu ${t.subject}`} rows={8} />
            {write && <ActionForm action={ticketStatusAction} className="mt-2"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value="done" /><SubmitButton>Beantwortet, erledigt</SubmitButton></ActionForm>}
          </Card>))}</div>
      )}
      {done.length > 0 && <details className="mt-6"><summary className="cursor-pointer text-sm font-medium text-brand">Erledigt ({done.length})</summary><ul className="mt-2 space-y-1 text-sm text-muted">{done.slice(0, 30).map((t) => <li key={t.id}>{t.subject}{t.orderNo ? ` (${t.orderNo})` : ""}</li>)}</ul></details>}
    </div>
  );
}
