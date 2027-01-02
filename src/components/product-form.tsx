import { ActionForm, SubmitButton } from "./action-form";
import { Field, inputCls } from "./ui";
import { saveShopProductAction } from "@/app/actions";
import type { shopProducts } from "@/db/schema";

type P = typeof shopProducts.$inferSelect;
const eur = (c: number | null | undefined) => (c === null || c === undefined ? "" : (c / 100).toFixed(2).replace(".", ","));
const pct = (v: string | null | undefined, d = "") => (v === null || v === undefined ? d : String(Number(v)).replace(".", ","));

/** Formular für Produktdaten und Annahmen. Beträge in Euro mit Komma. Wird für neu und bearbeiten genutzt. */
export function ProductForm({ p, disabled }: { p?: P; disabled?: boolean }) {
  return (
    <ActionForm action={saveShopProductAction} className="space-y-5">
      {p && <input type="hidden" name="id" value={p.id} />}
      <fieldset disabled={disabled} className="space-y-4">
        <Field label="Produktname" hint="Am besten genau wie im Shop. Dann ordnet Soluta Bestellungen und Kampagnen von selbst zu."><input name="name" required defaultValue={p?.name} className={inputCls} placeholder="z. B. Nackenmassagegerät" /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Verkaufspreis (€)" hint="Was der Kunde zahlt"><input name="sellPrice" required defaultValue={eur(p?.sellPriceCents)} className={inputCls} inputMode="decimal" placeholder="29,90" /></Field>
          <Field label="Einkaufspreis (€)" hint="Was der Lieferant verlangt"><input name="cogs" required defaultValue={eur(p?.cogsCents)} className={inputCls} inputMode="decimal" placeholder="8,00" /></Field>
          <Field label="Versand (€)" hint="Was der Lieferant dafür verlangt"><input name="shippingCost" defaultValue={eur(p?.shippingCostCents ?? 0)} className={inputCls} inputMode="decimal" placeholder="3,50" /></Field>
        </div>
      </fieldset>
      <details className="rounded-xl border border-line p-4">
        <summary className="cursor-pointer text-sm font-medium text-brand">Weitere Angaben (übliche Werte sind schon eingetragen)</summary>
        <fieldset disabled={disabled} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Testbudget (€)" hint="Mehr verlierst du höchstens"><input name="testBudget" defaultValue={eur(p?.testBudgetCents ?? 15000)} className={inputCls} inputMode="decimal" /></Field>
            <Field label="Testdauer in Tagen"><input name="testDays" defaultValue={p?.testDays ?? 7} className={inputCls} inputMode="numeric" /></Field>
            <Field label="Retourenquote in %" hint="Schätze eher zu hoch"><input name="returnRatePct" defaultValue={pct(p?.returnRatePct, "10")} className={inputCls} inputMode="decimal" /></Field>
            <Field label="Umsatzsteuer in %" hint="In Deutschland meist 19"><input name="vatPct" defaultValue={pct(p?.vatPct, "19")} className={inputCls} inputMode="decimal" /></Field>
            <Field label="Zahlungsgebühr in %" hint="Steht beim Zahlungsanbieter"><input name="feePct" defaultValue={pct(p?.feePct, "2,9")} className={inputCls} inputMode="decimal" /></Field>
            <Field label="Zahlungsgebühr fix (€)" hint="Pro Bestellung"><input name="feeFixed" defaultValue={eur(p?.feeFixedCents ?? 30)} className={inputCls} inputMode="decimal" /></Field>
            <Field label="Erwarteter Klickpreis (€)" hint="Optional"><input name="assumedCpc" defaultValue={eur(p?.assumedCpcCents)} className={inputCls} inputMode="decimal" placeholder="0,60" /></Field>
            <Field label="Käufer je 100 Klicks" hint="Optional"><input name="assumedCvrPct" defaultValue={pct(p?.assumedCvrPct)} className={inputCls} inputMode="decimal" placeholder="1,5" /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shopify-Kennung" hint="Nur nötig, wenn der Name im Shop anders ist: SKU oder genauer Titel"><input name="shopifyRef" defaultValue={p?.shopifyRef ?? ""} className={inputCls} /></Field>
            <Field label="Kampagnenname bei Meta" hint="Nur nötig, wenn der Produktname nicht im Kampagnennamen steht"><input name="metaRef" defaultValue={p?.metaRef ?? ""} className={inputCls} /></Field>
            <Field label="Link zum Lieferanten" hint="Optional"><input name="supplierUrl" defaultValue={p?.supplierUrl ?? ""} className={inputCls} /></Field>
          </div>
          <Field label="Notizen" hint="Zum Beispiel Eigenschaften und Zielgruppe. Die KI-Texte nutzen diese Angaben."><textarea name="notes" rows={2} defaultValue={p?.notes ?? ""} className={inputCls} /></Field>
        </fieldset>
      </details>
      {!disabled && <SubmitButton>{p ? "Speichern und neu berechnen" : "Produkt anlegen"}</SubmitButton>}
    </ActionForm>
  );
}
