import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { requireCtx } from "@/lib/session";
import { db, schema } from "@/db";
import { PageHeader, Field, inputCls } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { saveProductAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx } = await requireCtx();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [p] = await db.select().from(schema.products).where(and(eq(schema.products.id, id), eq(schema.products.workspaceId, ctx.workspaceId))).limit(1);
  if (!p) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-2 text-sm"><Link href="/products" className="text-muted hover:text-ink">← Produkte</Link></p>
      <PageHeader title={p.title} subtitle="Bearbeite den Text. Zum Weitergeben: Seite drucken und als PDF speichern (Drucken > Als PDF)." />
      <ActionForm action={saveProductAction} className="space-y-3">
        <input type="hidden" name="id" value={p.id} /><input type="hidden" name="kind" value={p.kind} />
        <Field label="Titel"><input name="title" defaultValue={p.title} className={inputCls} /></Field>
        <Field label="Zielgruppe"><input name="audience" defaultValue={p.audience ?? ""} className={inputCls} /></Field>
        <Field label="Gliederung (ein Kapitel pro Zeile)"><textarea name="outline" rows={6} defaultValue={p.outline.join("\n")} className={inputCls} /></Field>
        <Field label="Inhalt (Markdown)"><textarea name="content" rows={24} defaultValue={p.content} className={`${inputCls} font-mono`} /></Field>
        <SubmitButton>Speichern</SubmitButton>
      </ActionForm>
    </div>
  );
}
