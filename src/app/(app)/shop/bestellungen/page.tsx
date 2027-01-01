import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listFulfillment, fulfillmentCounts } from "@/server/shop-ops";
import { can } from "@/lib/rbac";
import { eur } from "@/lib/format";
import { FULFILL_LABEL, FULFILL_ORDER } from "@/lib/shop-labels";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { updateFulfillmentAction } from "@/app/actions";

export const metadata = { title: "Bestellungen" };
export const dynamic = "force-dynamic";
const TONE = { new: "warn", ordered: "neutral", shipped: "neutral", delivered: "ok", problem: "danger" } as const;

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const { ctx } = await requireCtx();
  const [rows, c] = await Promise.all([listFulfillment(ctx, status), fulfillmentCounts(ctx)]);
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
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Status filtern">
        {tabs.map(([k, l]) => <Link key={k} href={k ? `/shop/bestellungen?status=${k}` : "/shop/bestellungen"} className={`rounded-full border px-3 py-1 text-sm ${(status ?? "") === k ? "border-brand bg-brand text-white" : "border-line bg-surface hover:bg-stone-50"}`}>{l}</Link>)}
      </div>
      {rows.length === 0 ? <EmptyState title="Keine Bestellungen" text="Bestellungen trägst du im Produkt ein oder importierst sie als Tabelle. Sie erscheinen hier automatisch." /> : (
        <div className="space-y-3">
          {rows.map((o) => (
            <Card key={o.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{o.externalId}</span>
                <span className="text-sm text-muted">{o.productName} · {o.orderedAt} · {eur(o.grossCents)}{o.refundCents > 0 ? ` (erstattet ${eur(o.refundCents)})` : ""}</span>
                <span className="flex-1" />
                {o.overdue && <Badge tone="danger">Überfällig (mehr als {o.limitDays} Tage)</Badge>}
                <Badge tone={TONE[o.fulfillment as keyof typeof TONE]}>{FULFILL_LABEL[o.fulfillment]}</Badge>
              </div>
              {o.supplierName && <p className="mt-1 text-xs text-muted">Lieferant: {o.supplierName}</p>}
              {write ? (
                <ActionForm action={updateFulfillmentAction} className="mt-3 grid gap-2 sm:grid-cols-[12rem_1fr_9rem_auto] sm:items-end">
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="text-xs text-muted">Status<select name="status" defaultValue={o.fulfillment} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink">{FULFILL_ORDER.map((s) => <option key={s} value={s}>{FULFILL_LABEL[s]}</option>)}</select></label>
                  <label className="text-xs text-muted">Sendungsnummer<input name="trackingNo" defaultValue={o.trackingNo ?? ""} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" /></label>
                  <label className="text-xs text-muted">Kosten Lieferant (€)<input name="supplierCost" defaultValue={o.supplierCostCents === null ? "" : (o.supplierCostCents / 100).toFixed(2).replace(".", ",")} inputMode="decimal" className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm text-ink" placeholder="leer = Plan" /></label>
                  <button className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white">Speichern</button>
                </ActionForm>
              ) : o.trackingNo && <p className="mt-2 text-sm">Sendung: {o.trackingNo}</p>}
            </Card>
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">Eine Sendung gilt als überfällig, wenn sie länger unterwegs ist als die Lieferzeit deines Lieferanten (ohne Angabe: 14 Tage). Tatsächliche Kosten beim Lieferanten ersetzen die Plankosten des Produkts in der Gewinnrechnung.</p>
    </div>
  );
}
