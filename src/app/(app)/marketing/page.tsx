import { requireCtx } from "@/lib/session";
import { listContent } from "@/server/workspace";
import { Badge, Card, EmptyState, Field, inputCls, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { deleteContentAction, generateContentPlanAction, saveContentAction } from "@/app/actions";
import { aiConfigured } from "@/server/ai/client";
import { ConfirmButton } from "@/components/confirm-button";
import { can } from "@/lib/rbac";

export const metadata = { title: "Marketing" };
export const dynamic = "force-dynamic";

const STATUS = { idea: "Idee", draft: "Entwurf", approved: "Freigegeben", published: "Veröffentlicht" } as const;
const PLATFORMS = ["instagram", "linkedin", "facebook", "newsletter", "blog", "other"];

export default async function MarketingPage() {
  const { ctx } = await requireCtx();
  const items = await listContent(ctx);
  const write = can(ctx.role, "content:write");
  return (
    <div>
      <PageHeader title="Marketing" subtitle="Dein Redaktionsplan: Ideen, Entwürfe und Termine an einem Ort." />
      <Notice tone="neutral">Direktes Veröffentlichen auf Instagram, Facebook oder LinkedIn ist noch nicht verfügbar. Du kopierst fertige Texte und markierst sie hier als veröffentlicht.</Notice>
      {write && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Contentplan mit KI erzeugen">
            {aiConfigured() ? <ActionForm action={generateContentPlanAction} className="space-y-3">
              <Field label="Thema oder Schwerpunkt"><input name="topic" className={inputCls} placeholder="z. B. Mythen über Krafttraining" /></Field>
              <div className="grid grid-cols-2 gap-3"><Field label="Plattform"><select name="platform" className={inputCls}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></Field><Field label="Tage"><input name="days" type="number" min={3} max={30} defaultValue={14} className={inputCls} /></Field></div>
              <SubmitButton>Entwürfe erzeugen</SubmitButton></ActionForm> : <Notice tone="neutral">Die KI ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt). Du kannst rechts manuell planen.</Notice>}
          </Card>
          <Card title="Eintrag hinzufügen">
            <ActionForm action={saveContentAction} resetOnSuccess className="space-y-3">
              <div className="grid grid-cols-2 gap-3"><Field label="Plattform"><select name="platform" className={inputCls}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></Field><Field label="Status"><select name="status" className={inputCls}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field></div>
              <Field label="Titel / Hook"><input name="title" required className={inputCls} /></Field>
              <Field label="Text"><textarea name="body" rows={3} className={inputCls} /></Field>
              <Field label="Geplant für"><input name="scheduledFor" type="datetime-local" className={inputCls} /></Field>
              <SubmitButton variant="secondary">Speichern</SubmitButton>
            </ActionForm>
          </Card>
        </div>
      )}
      <section className="mt-8">
        {items.length === 0 ? <EmptyState title="Noch keine Inhalte" text="Lege Ideen an oder lass die KI einen Plan entwerfen." /> : (
          <div className="grid gap-3 md:grid-cols-2">{items.map((c) => (
            <Card key={c.id}>
              <div className="flex items-start justify-between gap-2"><p className="font-medium">{c.title}</p><Badge tone={c.status === "published" ? "ok" : c.status === "approved" ? "brand" : "neutral"}>{STATUS[c.status as keyof typeof STATUS] ?? c.status}</Badge></div>
              <p className="mt-1 text-xs text-muted">{c.platform} · {c.format} · {c.scheduledFor ? fmtDate(c.scheduledFor, true) : "kein Termin"}{c.createdBy === "ai" ? " · von KI" : ""}</p>
              {c.body && <details className="mt-2"><summary className="cursor-pointer text-sm text-brand">Text anzeigen</summary><p className="mt-2 whitespace-pre-wrap text-sm">{c.body}</p></details>}
              {write && <div className="mt-3 flex flex-wrap gap-2">
                {c.status !== "published" && <ActionForm action={saveContentAction}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="platform" value={c.platform} /><input type="hidden" name="format" value={c.format} /><input type="hidden" name="title" value={c.title} /><input type="hidden" name="body" value={c.body} /><input type="hidden" name="status" value={c.status === "idea" ? "draft" : c.status === "draft" ? "approved" : "published"} /><input type="hidden" name="scheduledFor" value={c.scheduledFor ? c.scheduledFor.toISOString() : ""} /><SubmitButton variant="secondary">{c.status === "idea" ? "Als Entwurf" : c.status === "draft" ? "Freigeben" : "Als veröffentlicht markieren"}</SubmitButton></ActionForm>}
                <form action={deleteContentAction}><input type="hidden" name="id" value={c.id} /><ConfirmButton message="Eintrag löschen?" variant="secondary">Löschen</ConfirmButton></form>
              </div>}
            </Card>))}</div>
        )}
      </section>
    </div>
  );
}
