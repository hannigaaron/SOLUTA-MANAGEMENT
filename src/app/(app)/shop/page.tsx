import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { listProductReports, STATUS_LABEL } from "@/server/shop";
import { can } from "@/lib/rbac";
import { Badge, Card, EmptyState, Notice, PageHeader } from "@/components/ui";
import { eur } from "@/lib/format";
import { ProductForm } from "@/components/product-form";

export const metadata = { title: "Produkt-Tests" };
export const dynamic = "force-dynamic";

const TONE = { not_started: "neutral", testing: "neutral", stop: "danger", no_margin: "danger", scale: "ok", borderline: "warn" } as const;

export default async function ShopPage() {
  const { ctx } = await requireCtx();
  const reports = await listProductReports(ctx);
  const write = can(ctx.role, "shop:write");
  const sum = reports.reduce((a, r) => ({ spend: a.spend + r.totals.spendCents, gross: a.gross + r.totals.grossCents, profit: a.profit + r.totals.profitCents, orders: a.orders + r.totals.orders }), { spend: 0, gross: 0, profit: 0, orders: 0 });
  return (
    <div>
      <PageHeader title="Produkt-Tests" subtitle="Teste Produkte mit festem Budget. Soluta rechnet Gewinn, Break-even und sagt dir, wann du stoppen oder skalieren solltest." />
      {reports.length > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[["Werbeausgaben", eur(sum.spend)], ["Umsatz brutto", eur(sum.gross)], ["Bestellungen", String(sum.orders)], ["Gewinn nach Werbung", eur(sum.profit)]].map(([l, v]) => (
            <Card key={l}><p className="text-xs font-medium uppercase tracking-wide text-muted">{l}</p><p className={`mt-1 text-2xl font-semibold ${l.startsWith("Gewinn") && sum.profit < 0 ? "text-danger" : ""}`}>{v}</p></Card>
          ))}
        </div>
      )}
      {reports.length === 0 ? (
        <EmptyState title="Noch kein Produkt" text="Lege unten dein erstes Testprodukt an. Mit Preis und Einkaufspreis siehst du sofort, wie viel du pro Bestellung für Werbung ausgeben darfst." />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[52rem] text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase text-muted">{["Produkt", "Status", "Gewinn pro Bestellung vor Werbung", "Break-even ROAS", "Ausgaben", "Bestellungen", "ROAS", "Gewinn", "Empfehlung"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{reports.map((r) => (
              <tr key={r.product.id} className="border-b border-line last:border-0 hover:bg-stone-50">
                <td className="px-3 py-2.5"><Link href={`/shop/${r.product.id}`} className="font-medium text-brand hover:underline">{r.product.name}</Link></td>
                <td className="px-3"><Badge>{STATUS_LABEL[r.product.status]}</Badge></td>
                <td className="px-3">{eur(r.unitContributionCents)}</td>
                <td className="px-3">{r.breakEvenRoas ? r.breakEvenRoas.toFixed(2) : "–"}</td>
                <td className="px-3">{eur(r.totals.spendCents)}</td>
                <td className="px-3">{r.totals.orders}</td>
                <td className="px-3">{r.totals.roas ? r.totals.roas.toFixed(2) : "–"}</td>
                <td className={`px-3 ${r.totals.profitCents < 0 ? "text-danger" : ""}`}>{eur(r.totals.profitCents)}</td>
                <td className="px-3"><Badge tone={TONE[r.verdict.key]}>{r.verdict.label}</Badge></td>
              </tr>))}</tbody>
          </table>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted">Alle Zahlen kommen aus deinen Eingaben und Importen. Werbeausgaben und Bestellungen werden noch nicht automatisch aus Meta oder Shopify geholt, du importierst sie als Tabelle. Die Empfehlungen sind Faustregeln für Tests, keine Garantie.</p>
      {write ? (
        <Card title="Neues Testprodukt" className="mt-8"><ProductForm /></Card>
      ) : <div className="mt-6"><Notice tone="neutral">Du hast nur Leserechte.</Notice></div>}
    </div>
  );
}
