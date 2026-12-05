import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listFunnels } from "@/server/funnels";
import { Badge, Card, EmptyState, Field, inputCls, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { aiFunnelAction, createFunnelAction } from "@/app/actions";
import { aiConfigured } from "@/server/ai/client";
import { can } from "@/lib/rbac";

export const metadata = { title: "Funnels" };
export const dynamic = "force-dynamic";

export default async function FunnelsPage() {
  const { ctx, active } = await requireCtx();
  const funnels = await listFunnels(ctx);
  const write = can(ctx.role, "funnels:write");
  const base = process.env.APP_URL || "";
  return (
    <div>
      <PageHeader title="Funnels" subtitle="Landingpage, Formular und Dankesseite in einem Schritt. Neue Anfragen landen automatisch im CRM." />
      {funnels.length === 0 ? <EmptyState title="Noch kein Funnel" text="Erstelle unten deinen ersten Funnel. In unter einer Minute hast du einen Entwurf." /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {funnels.map((f) => (
            <Card key={f.id} title={f.name}>
              <ul className="space-y-2">{f.pages.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0"><Link href={`/funnels/pages/${p.id}`} className="font-medium text-brand hover:underline">{p.kind === "thanks" ? "Dankesseite" : "Landingpage"}</Link>
                    <span className="block truncate text-xs text-muted">{p.published ? `${base}/p/${active.slug}/${p.slug}` : "Nicht veröffentlicht"} · {p.views} Aufrufe</span></span>
                  <Badge tone={p.published ? "ok" : "neutral"}>{p.published ? "Live" : "Entwurf"}</Badge>
                </li>))}</ul>
            </Card>
          ))}
        </div>
      )}
      {write && (
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <Card title="Funnel mit KI entwerfen">
            {aiConfigured() ? (
              <ActionForm action={aiFunnelAction} className="space-y-3">
                <Field label="Was verkaufst du?" hint="Beispiel: Ich verkaufe ein viermonatiges Online-Coaching für Unternehmer, die abnehmen und Muskeln aufbauen möchten."><textarea name="idea" rows={4} required className={inputCls} /></Field>
                <SubmitButton>Entwurf erstellen</SubmitButton>
              </ActionForm>
            ) : <Notice tone="neutral">Die KI ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt). Nutze rechts die Vorlage ohne KI.</Notice>}
          </Card>
          <Card title="Funnel aus Vorlage">
            <ActionForm action={createFunnelAction} className="space-y-3">
              <Field label="Name"><input name="name" required className={inputCls} placeholder="z. B. Kostenloses Erstgespräch" /></Field>
              <Field label="Dein Angebot (Überschrift)"><input name="offer" className={inputCls} /></Field>
              <Field label="Für wen?"><input name="audience" className={inputCls} placeholder="z. B. Unternehmer, die fitter werden wollen" /></Field>
              <Field label="Vorteile (einer pro Zeile)"><textarea name="benefits" rows={3} className={inputCls} /></Field>
              <SubmitButton variant="secondary">Funnel anlegen</SubmitButton>
            </ActionForm>
          </Card>
        </div>
      )}
    </div>
  );
}
