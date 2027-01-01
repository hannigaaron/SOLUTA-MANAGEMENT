import { requireCtx } from "@/lib/session";
import { listSuppliers } from "@/server/shop-ops";
import { can } from "@/lib/rbac";
import { Card, Field, inputCls, PageHeader, EmptyState } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { saveSupplierAction, deleteSupplierAction } from "@/app/actions";

export const metadata = { title: "Lieferanten" };
export const dynamic = "force-dynamic";

function SupplierForm({ s }: { s?: Awaited<ReturnType<typeof listSuppliers>>[number] }) {
  return (
    <ActionForm action={saveSupplierAction} className="space-y-3" resetOnSuccess={!s}>
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input name="name" required defaultValue={s?.name} className={inputCls} /></Field>
        <Field label="Kontakt" hint="E-Mail, WhatsApp oder Ansprechpartner"><input name="contact" defaultValue={s?.contact ?? ""} className={inputCls} /></Field>
        <Field label="Link"><input name="url" defaultValue={s?.url ?? ""} className={inputCls} /></Field>
        <Field label="Lieferzeit in Tagen" hint="Bis das Paket beim Kunden ist"><input name="leadTimeDays" defaultValue={s?.leadTimeDays ?? ""} inputMode="numeric" className={inputCls} /></Field>
      </div>
      <Field label="Notizen" hint="Mindestbestellmenge, Retourenregeln, Erfahrungen"><textarea name="notes" rows={2} defaultValue={s?.notes ?? ""} className={inputCls} /></Field>
      <SubmitButton variant={s ? "secondary" : "primary"}>{s ? "Speichern" : "Lieferant anlegen"}</SubmitButton>
    </ActionForm>
  );
}

export default async function SuppliersPage() {
  const { ctx } = await requireCtx();
  const list = await listSuppliers(ctx);
  const write = can(ctx.role, "shop:write");
  return (
    <div>
      <PageHeader title="Lieferanten" subtitle="Wer liefert was, wie schnell, und wie erreichst du ihn. Die Lieferzeit bestimmt, wann eine Sendung als überfällig gilt." />
      {list.length === 0 && <EmptyState title="Noch kein Lieferant" text="Lege unten deinen ersten Lieferanten an und ordne ihn im Produkt zu." />}
      <div className="space-y-4">
        {list.map((s) => (
          <Card key={s.id} title={`${s.name} (${s.products} ${s.products === 1 ? "Produkt" : "Produkte"})`}>
            {write ? <SupplierForm s={s} /> : <p className="text-sm">{s.contact} {s.leadTimeDays ? `· ${s.leadTimeDays} Tage` : ""}</p>}
            {write && <ActionForm action={deleteSupplierAction} className="mt-3"><input type="hidden" name="id" value={s.id} /><ConfirmButton message="Lieferant löschen? Die Produkte bleiben erhalten.">Lieferant löschen</ConfirmButton></ActionForm>}
          </Card>
        ))}
      </div>
      {write && <Card title="Neuer Lieferant" className="mt-6"><SupplierForm /></Card>}
    </div>
  );
}
