import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listFulfillment, fulfillmentCounts, supplierBatches } from "@/server/shop-ops";
import { can } from "@/lib/rbac";
import { eur } from "@/lib/format";
import { FULFILL_LABEL, FULFILL_ORDER } from "@/lib/shop-labels";
import { CopyText } from "@/components/copy-text";
import { Badge, Card, EmptyState, fmtDate, inputCls, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { updateFulfillmentAction, markOrderedAction, importTrackingAction } from "@/app/actions";

export const metadata = { title: "Bestellungen" };
export const dynamic = "force-dynamic";
const TONE = { new: "warn", ordered: "neutral", shipped: "neutral", delivered: "ok", problem: "danger" } as const;

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const { ctx } = await requireCtx();
  const [rows, c, batches] = await Promise.all([listFulfillment(ctx, status), fulfillmentCounts(ctx), supplierBatches(ctx)]);
  const write = can(ctx.role, "shop:write");
  const tabs = [["", "Alle"], ...FULFILL_ORDER.map((s) => [s, FULFILL_LABEL[s]])];
  return (
    <div>
      <PageHeader title="Bestellungen" subtitle="Von der Bezahlung bis zur Zustellung. Hier siehst du, was du beim Lieferanten bestellen musst und welche Pakete Ärger machen." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Beim Lieferanten zu bestellen", c.toOrder], ["Unterwegs", c.shipped], ["Überfällig", c.overdue], ["Probleme", c.problems]].map(([l, v]) => (
          <Card key={String(l)}><p className="text-xs font-medium uppercase tracking-wide text-muted">{l}</p><p className={`mt-1 text-2xl font-semibold ${(l === "Überfällig" || l === "Probleme") && Number(v) > 0 ? "text-danger" : ""}`}>{v}</p></Card>
        ))}
      </div>
      {batches.map((b) => (
        <Card key={b.ids.join()} title={`Jetzt bestellen${b.supplier ? ` bei ${b.supplier}` : ""}: ${b.count} ${b.count === 1 ? "Bestellung" : "Bestellungen"}`} className="mb-4">
          <p className="mb-2 text-sm text-muted">{b.supplier ? "" : "Diesen Produkten ist noch kein Lieferant zugeordnet. "}Schicke diesen Text an den Lieferanten. Die Lieferadressen speichert Soluta nicht. Gib sie aus deinem Shop-System weiter.</p>
          <CopyText key={b.text} text={b.text} label="Sammelbestellung" rows={9} />
          {write && <ActionForm action={markOrderedAction} className="mt-3"><input type="hidden" name="ids" value={b.ids.join(",")} /><SubmitButton>{`Erledigt: ${b.count === 1 ? "als bestellt markieren" : `alle ${b.count} als bestellt markieren`}`}</SubmitButton></ActionForm>}
        </Card>
      ))}
      {write && c.toOrder + c.ordered + c.shipped > 0 && (
        <details className="mb-5 rounded-2xl border border-line bg-surface p-5"><summary className="cursor-pointer font-medium text-brand">Mehrere Sendungsnummern auf einmal eintragen</summary>
          <ActionForm action={importTrackingAction} className="mt-3 space-y-2" resetOnSuccess>
            <p className="text-sm text-muted">Eine Zeile pro Bestellung: Bestellnummer, Leerzeichen, Sendungsnummer. Soluta setzt den Status auf Unterwegs.</p>
            <textarea name="lines" rows={4} required aria-label="Sendungsnummern" className={`${inputCls} font-mono`} placeholder={"#1001 LP123456789DE\n#1002 LP987654321DE"} />
            <SubmitButton variant="secondary">Übernehmen</SubmitButton>
          </ActionForm>
        </details>
      )}
      <div className="mb-4 flex flex-wrap gap-2" aria-label="Status filtern">
        {tabs.map(([k, l]) => <Link key={k} href={k ? `/shop/bestellungen?status=${k}` : "/shop/bestellungen"} className={`rounded-full border px-3 py-1 text-sm ${(status ?? "") === k ? "border-brand bg-brand text-white" : "border-line bg-surface hover:bg-stone-50"}`}>{l}</Link>)}
      </div>
      {rows.length === 0 ? <EmptyState title="Keine Bestellungen" text="Bestellungen trägst du im Produkt ein oder importierst sie als Tabelle. Sie erscheinen hier automatisch." /> : (
        <div className="space-y-3">
          {rows.map((o) => (
            <Card key={o.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{o.externalId}</span>
                <span className="text-sm text-muted">{o.productName} · {fmtDate(o.orderedAt)} · {eur(o.grossCents)}{o.refundCents > 0 ? ` (erstattet ${eur(o.refundCents)})` : ""}</span>
                <span className="flex-1" />
                {o.overdue && <Badge tone="danger">Überfällig (mehr als {o.limitDays} Tage)</Badge>}
                <Badge tone={TONE[o.fulfillment as keyof typeof TONE]}>{FULFILL_LABEL[o.fulfillment]}</Badge>
              </div>
              {o.supplierName && <p className="mt-1 text-xs text-muted">Lieferant: {o.supplierName}</p>}
              {write ? (
                <details className="mt-2"><summary className="cursor-pointer text-sm text-brand">Status ändern{o.trackingNo ? ` (Sendung ${o.trackingNo})` : ""}</summary>
                <ActionForm action={updateFulfillmentAction} className="mt-2 grid gap-2 sm:grid-cols-[12rem_1fr_9rem_auto] sm:items-end">
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="text-xs text-muted">Status<select name="status" defaultValue={o.fulfillment} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink">{FULFILL_ORDER.map((s) => <option key={s} value={s}>{FULFILL_LABEL[s]}</option>)}</select></label>
                  <label className="text-xs text-muted">Sendungsnummer<input name="trackingNo" defaultValue={o.trackingNo ?? ""} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" /></label>
                  <label className="text-xs text-muted">Kosten Lieferant (€)<input name="supplierCost" defaultValue={o.supplierCostCents === null ? "" : (o.supplierCostCents / 100).toFixed(2).replace(".", ",")} inputMode="decimal" className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" placeholder="leer = Plan" /></label>
                  <button className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white">Speichern</button>
                </ActionForm>
                </details>
              ) : o.trackingNo && <p className="mt-2 text-sm">Sendung: {o.trackingNo}</p>}
            </Card>
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">Eine Sendung gilt als überfällig, wenn sie länger unterwegs ist als die Lieferzeit deines Lieferanten (ohne Angabe: 14 Tage). Tatsächliche Kosten beim Lieferanten ersetzen die Plankosten des Produkts in der Gewinnrechnung.</p>
    </div>
  );
}
