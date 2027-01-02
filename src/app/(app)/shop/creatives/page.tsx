import { requireCtx } from "@/lib/session";
import { listCreatives } from "@/server/shop-ops";
import { listProductReports } from "@/server/shop";
import { can } from "@/lib/rbac";
import { CREATIVE_KIND, CREATIVE_STATUS } from "@/lib/shop-labels";
import { Badge, Card, EmptyState, Field, inputCls, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { saveCreativeAction, deleteCreativeAction } from "@/app/actions";

export const metadata = { title: "Creatives" };
export const dynamic = "force-dynamic";
const TONE = { idea: "neutral", produced: "neutral", live: "ok", paused: "warn", winner: "ok", loser: "danger" } as const;

export default async function CreativesPage() {
  const { ctx } = await requireCtx();
  const [rows, prods] = await Promise.all([listCreatives(ctx), listProductReports(ctx)]);
  const write = can(ctx.role, "shop:write");
  return (
    <div>
      <PageHeader title="Creatives" subtitle="Deine Videos, Bilder und Anzeigentexte je Produkt. Halte fest, was läuft, was gewinnt und was nicht." />
      {write && prods.length > 0 && (
        <Card title="Neues Creative">
          <ActionForm action={saveCreativeAction} className="space-y-3" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Produkt"><select name="productId" className={inputCls}>{prods.map((r) => <option key={r.product.id} value={r.product.id}>{r.product.name}</option>)}</select></Field>
              <Field label="Name"><input name="name" required className={inputCls} placeholder="Video 1: Vorher/Nachher" /></Field>
              <Field label="Art"><select name="kind" className={inputCls}>{Object.entries(CREATIVE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Status"><select name="status" className={inputCls}>{Object.entries(CREATIVE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            </div>
            <Field label="Einstieg (erste 3 Sekunden)"><input name="hook" className={inputCls} /></Field>
            <Field label="Notizen"><textarea name="notes" rows={2} className={inputCls} /></Field>
            <SubmitButton>Speichern</SubmitButton>
          </ActionForm>
        </Card>
      )}
      {prods.length === 0 && <EmptyState title="Erst ein Produkt anlegen" text="Creatives gehören zu einem Produkt. Lege zuerst ein Produkt an." />}
      <div className="mt-6 space-y-3">
        {rows.map(({ c, productName }) => (
          <Card key={c.id}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.name}</span><span className="text-sm text-muted">{productName} · {CREATIVE_KIND[c.kind]}</span><span className="flex-1" /><Badge tone={TONE[c.status as keyof typeof TONE]}>{CREATIVE_STATUS[c.status]}</Badge></div>
            {c.hook && <p className="mt-1 text-sm">Einstieg: {c.hook}</p>}
            {c.notes && <p className="mt-1 text-sm text-muted">{c.notes}</p>}
            {write && (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <ActionForm action={saveCreativeAction} className="flex items-end gap-2">
                  <input type="hidden" name="id" value={c.id} /><input type="hidden" name="productId" value={c.productId} /><input type="hidden" name="name" value={c.name} /><input type="hidden" name="kind" value={c.kind} /><input type="hidden" name="hook" value={c.hook ?? ""} /><input type="hidden" name="notes" value={c.notes ?? ""} />
                  <label className="text-xs text-muted">Status<select name="status" defaultValue={c.status} className="mt-1 block rounded-lg border border-line px-2 py-1.5 text-sm text-ink">{Object.entries(CREATIVE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  <SubmitButton variant="secondary">Ändern</SubmitButton>
                </ActionForm>
                <ActionForm action={deleteCreativeAction}><input type="hidden" name="id" value={c.id} /><ConfirmButton message="Creative löschen?">Löschen</ConfirmButton></ActionForm>
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
