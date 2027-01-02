import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listOutbox } from "@/server/workspace";
import { listPending } from "@/server/ai/tools";
import { Badge, Card, EmptyState, PageHeader, inputCls, Notice } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { approveMessageAction, rejectMessageAction, updateDraftAction, retrySendAction } from "@/app/actions";
import { emailConfigured } from "@/server/mail";
import { can } from "@/lib/rbac";
import { PendingActionCard } from "@/components/pending-action";

export const metadata = { title: "Freigaben" };
export const dynamic = "force-dynamic";

const LABEL: Record<string, string> = { draft: "Entwurf", approved: "Freigegeben", sent: "Gesendet", failed: "Fehlgeschlagen", rejected: "Abgelehnt" };

export default async function Inbox() {
  const { ctx } = await requireCtx();
  const [msgs, pending, mailOk] = await Promise.all([listOutbox(ctx), listPending(ctx), emailConfigured(ctx.workspaceId)]);
  const canDecide = can(ctx.role, "approvals:decide");
  const drafts = msgs.filter((m) => m.status === "draft");
  const rest = msgs.filter((m) => m.status !== "draft");
  return (
    <div>
      <PageHeader title="Freigaben" subtitle="Hier wartet alles, was erst nach deiner Bestätigung passiert: E-Mails und Aktionen der KI." />
      {!mailOk && <div className="mb-4"><Notice tone="warn">Kein E-Mail-Versand eingerichtet. Freigegebene E-Mails werden nicht gesendet. <Link href="/integrations" className="underline">Jetzt einrichten</Link></Notice></div>}
      {pending.length > 0 && (
        <section className="mb-6"><h2 className="mb-2 text-sm font-semibold">Aktionen der KI</h2>
          <ul className="space-y-2">{pending.map((p) => <li key={p.id}><PendingActionCard id={p.id} summary={p.summary} tool={p.tool} canDecide={canDecide} /></li>)}</ul></section>
      )}
      <section><h2 className="mb-2 text-sm font-semibold">E-Mail-Entwürfe ({drafts.length})</h2>
        {drafts.length === 0 ? <EmptyState title="Keine Entwürfe" text="Automationen und der KI-Assistent legen E-Mails hier als Entwurf ab. Du prüfst und gibst frei." /> : (
          <div className="space-y-3">{drafts.map((m) => (
            <Card key={m.id}>
              <p className="mb-2 text-xs text-muted">An: {m.toEmail} · {m.purpose === "marketing" ? "Marketing (nur mit Einwilligung)" : "Service-Nachricht"} · erstellt von {m.createdBy === "ai" ? "KI" : m.createdBy === "automation" ? "Automatisierung" : "dir"}</p>
              <ActionForm action={updateDraftAction} className="space-y-2"><input type="hidden" name="id" value={m.id} />
                <input name="subject" defaultValue={m.subject} aria-label="Betreff" className={inputCls} disabled={!canDecide} />
                <textarea name="body" defaultValue={m.body} rows={6} aria-label="Text" className={inputCls} disabled={!canDecide} />
                {canDecide && <SubmitButton variant="secondary">Änderungen speichern</SubmitButton>}
              </ActionForm>
              {canDecide && <div className="mt-3 flex gap-2"><ActionForm action={approveMessageAction}><input type="hidden" name="id" value={m.id} /><SubmitButton>Freigeben und senden</SubmitButton></ActionForm><ActionForm action={rejectMessageAction}><input type="hidden" name="id" value={m.id} /><SubmitButton variant="ghost">Verwerfen</SubmitButton></ActionForm></div>}
            </Card>))}</div>
        )}
      </section>
      {rest.length > 0 && (
        <section className="mt-8"><h2 className="mb-2 text-sm font-semibold">Verlauf</h2>
          <Card className="p-0"><ul className="divide-y divide-line">{rest.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"><span className="min-w-0"><span className="block truncate">{m.subject}</span><span className="text-xs text-muted">{m.toEmail}{m.error ? ` · ${m.error}` : ""}</span></span>
              <span className="flex items-center gap-2"><Badge tone={m.status === "sent" ? "ok" : m.status === "failed" ? "danger" : m.status === "approved" ? "warn" : "neutral"}>{LABEL[m.status]}</Badge>
                {m.status === "approved" && canDecide && <ActionForm action={retrySendAction}><input type="hidden" name="id" value={m.id} /><SubmitButton variant="secondary">Erneut senden</SubmitButton></ActionForm>}</span></li>))}</ul></Card>
        </section>
      )}
    </div>
  );
}
