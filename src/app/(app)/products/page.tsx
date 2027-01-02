import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listProducts } from "@/server/workspace";
import { Card, EmptyState, Field, inputCls, Notice, PageHeader, Badge } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { generateProductAction } from "@/app/actions";
import { aiConfigured } from "@/server/ai/client";

export const metadata = { title: "Produkte" };
export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const { ctx } = await requireCtx();
  const items = await listProducts(ctx);
  return (
    <div>
      <PageHeader title="Digitale Produkte" subtitle="E-Books, Guides, Checklisten und Mini-Kurse: von der Idee zum fertigen Text." />
      <Card title="Neue Produktidee">
        {aiConfigured() ? <ActionForm action={generateProductAction} className="space-y-3">
          <Field label="Art"><select name="kind" className={inputCls}>{["guide", "ebook", "checkliste", "workbook", "mini-kurs", "vorlage"].map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Deine Idee"><textarea name="idea" rows={3} required className={inputCls} placeholder="z. B. 7-Tage-Ernährungsguide für Berufstätige ohne Zeit zum Kochen" /></Field>
          <SubmitButton>Entwurf mit KI erstellen</SubmitButton>
        </ActionForm> : <Notice tone="neutral">Die KI ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt). Produkte kannst du trotzdem manuell anlegen, sobald die KI-Funktionen aktiv sind oder über „Manuell“.</Notice>}
        <p className="mt-3 text-xs text-muted">Die KI erfindet keine Quellen oder Studien. Prüfe fachliche Aussagen immer selbst, bevor du ein Produkt verkaufst.</p>
      </Card>
      <section className="mt-6">
        {items.length === 0 ? <EmptyState title="Noch keine Produkte" text="Beschreibe oben deine Idee." /> : <div className="grid gap-3 md:grid-cols-2">{items.map((p) => <Link key={p.id} href={`/products/${p.id}`} className="rounded-xl border border-line bg-surface p-4 hover:border-brand/40"><div className="flex justify-between gap-2"><p className="font-medium">{p.title}</p><Badge>{p.kind}</Badge></div><p className="mt-1 text-sm text-muted">{p.audience}</p></Link>)}</div>}
      </section>
    </div>
  );
}
