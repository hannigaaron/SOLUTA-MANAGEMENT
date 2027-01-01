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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Produktname"><input name="name" required defaultValue={p?.name} disabled={disabled} className={inputCls} placeholder="z. B. Nackenmassagegerät" /></Field>
        <Field label="Shopify-Kennung" hint="SKU oder genauer Produkttitel im Shop. So ordnet der Abgleich Bestellungen zu."><input name="shopifyRef" defaultValue={(p as { shopifyRef?: string | null } | undefined)?.shopifyRef ?? ""} disabled={disabled} className={inputCls} /></Field>
        <Field label="Link zum Lieferanten" hint="Optional"><input name="supplierUrl" defaultValue={p?.supplierUrl ?? ""} disabled={disabled} className={inputCls} /></Field>
      </div>
      <fieldset className="rounded-xl border border-line p-4" disabled={disabled}>
        <legend className="px-1 text-sm font-semibold">Kosten und Preis pro Bestellung (in Euro)</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Verkaufspreis brutto" hint="Was der Kunde zahlt, inklusive Steuer"><input name="sellPrice" required defaultValue={eur(p?.sellPriceCents)} className={inputCls} inputMode="decimal" placeholder="29,90" /></Field>
          <Field label="Einkaufspreis" hint="Was der Lieferant pro Stück verlangt"><input name="cogs" required defaultValue={eur(p?.cogsCents)} className={inputCls} inputMode="decimal" placeholder="8,00" /></Field>
          <Field label="Versand durch Lieferanten" hint="Kosten pro Bestellung"><input name="shippingCost" defaultValue={eur(p?.shippingCostCents ?? 0)} className={inputCls} inputMode="decimal" placeholder="3,50" /></Field>
          <Field label="Umsatzsteuer in %" hint="In Deutschland meist 19"><input name="vatPct" required defaultValue={pct(p?.vatPct, "19")} className={inputCls} inputMode="decimal" /></Field>
          <Field label="Zahlungsgebühr in %" hint="Prüfe das bei deinem Zahlungsanbieter"><input name="feePct" required defaultValue={pct(p?.feePct, "2,9")} className={inputCls} inputMode="decimal" /></Field>
          <Field label="Zahlungsgebühr fix pro Bestellung"><input name="feeFixed" defaultValue={eur(p?.feeFixedCents ?? 30)} className={inputCls} inputMode="decimal" /></Field>
          <Field label="Erwartete Retourenquote in %" hint="Schätze eher zu hoch"><input name="returnRatePct" required defaultValue={pct(p?.returnRatePct, "10")} className={inputCls} inputMode="decimal" /></Field>
        </div>
      </fieldset>
      <fieldset className="rounded-xl border border-line p-4" disabled={disabled}>
        <legend className="px-1 text-sm font-semibold">Test-Regeln und Annahmen</legend>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Testbudget gesamt (Euro)" hint="Mehr verlierst du höchstens"><input name="testBudget" required defaultValue={eur(p?.testBudgetCents ?? 15000)} className={inputCls} inputMode="decimal" /></Field>
          <Field label="Testdauer in Tagen"><input name="testDays" required defaultValue={p?.testDays ?? 7} className={inputCls} inputMode="numeric" /></Field>
          <Field label="Erwarteter Klickpreis" hint="Optional, in Euro"><input name="assumedCpc" defaultValue={eur(p?.assumedCpcCents)} className={inputCls} inputMode="decimal" placeholder="0,60" /></Field>
          <Field label="Erwartete Conversion in %" hint="Optional, Anteil Käufer je Klick"><input name="assumedCvrPct" defaultValue={pct(p?.assumedCvrPct)} className={inputCls} inputMode="decimal" placeholder="1,5" /></Field>
        </div>
      </fieldset>
      <Field label="Notizen" hint="Zum Beispiel Hinweise zum Lieferanten oder zur Zielgruppe"><textarea name="notes" rows={2} defaultValue={p?.notes ?? ""} disabled={disabled} className={inputCls} /></Field>
      {!disabled && <SubmitButton>{p ? "Speichern und neu berechnen" : "Produkt anlegen"}</SubmitButton>}
    </ActionForm>
  );
}
