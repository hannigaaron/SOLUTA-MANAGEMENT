import { isShopEdition } from "@/lib/edition";
import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { shopOverview, shopAutomationsOn, isSimpleMode, STATUS_LABEL } from "@/server/shop";
import { totalMinutes, WEEK_BUDGET_MINUTES } from "@/lib/shop-plan";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { shopAutomationsAction, shopModeAction } from "@/app/actions";
import { can } from "@/lib/rbac";
import { Badge, Card, EmptyState, Notice, PageHeader } from "@/components/ui";
import { eur } from "@/lib/format";
import { ProductForm } from "@/components/product-form";

export const metadata = { title: "Diese Woche" };
export const dynamic = "force-dynamic";

const TONE = { not_started: "neutral", testing: "neutral", stop: "danger", no_margin: "danger", scale: "ok", borderline: "warn" } as const;

export default async function ShopPage() {
  const { ctx } = await requireCtx();
  const { reports, tasks, stepsDone, ops } = await shopOverview(ctx);
  const autoOn = await shopAutomationsOn(ctx);
  const simple = await isSimpleMode(ctx);
  const write = can(ctx.role, "shop:write");
  const minutes = totalMinutes(tasks);
  const sum = reports.reduce((a, r) => ({ spend: a.spend + r.totals.spendCents, gross: a.gross + r.totals.grossCents, profit: a.profit + r.totals.profitCents, orders: a.orders + r.totals.orders }), { spend: 0, gross: 0, profit: 0, orders: 0 });
  return (
    <div>
      <PageHeader title="Dein Shop: Diese Woche" subtitle="Arbeite die Liste von oben nach unten ab. Mehr musst du nicht tun." />
      <Card title={tasks.length ? `Deine Aufgaben (ca. ${minutes} Minuten)` : "Alles erledigt"}>
        {tasks.length === 0 ? (
          <p className="text-sm text-muted">Für heute ist nichts offen. Schau morgen wieder rein oder leg ein neues Produkt an.</p>
        ) : (
          <ol className="space-y-3">{tasks.map((t, i) => (
            <li key={t.key} className="flex gap-3">
              <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-brand">{i + 1}</span>
              <div className="min-w-0 flex-1"><Link href={t.href} className="font-medium text-brand hover:underline">{t.title}</Link><p className="text-sm text-muted">{t.why}</p></div>
              <span className="flex-none text-xs text-muted">{t.minutes} Min</span>
            </li>))}</ol>
        )}
        <p className="mt-4 border-t border-line pt-3 text-xs text-muted">{minutes <= WEEK_BUDGET_MINUTES ? `Das passt in dein Zeitbudget von 3 bis 4 Stunden pro Woche.` : `Das ist mehr als 4 Stunden. Erledige zuerst die obersten Aufgaben.`} Start-Anleitung: {stepsDone.length} von 6 Schritten erledigt.</p>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Automatisch im Hintergrund">
          <ul className="space-y-1.5 text-sm">
            {[["Bestellungen aus Shopify", ops.autoOrders, "/shop/verbinden"], ["Werbeausgaben aus Meta", ops.autoSpend, "/shop/verbinden"], ["Tägliche Bewertung und Wochenbericht", autoOn, null]].map(([l, on, href]) => (
              <li key={String(l)} className="flex items-center justify-between gap-3"><span>{l}</span>{on ? <Badge tone="ok">Läuft</Badge> : href ? <Link href={String(href)} className="text-brand hover:underline">Verbinden</Link> : <Badge>Aus</Badge>}</li>))}
          </ul>
          <p className="mt-3 text-xs text-muted">Meldungen erscheinen oben rechts unter der Glocke.</p>
          {autoOn ? null : write ? (
            <ActionForm action={shopAutomationsAction} className="mt-3"><SubmitButton>Automatik einschalten</SubmitButton></ActionForm>
          ) : <p className="mt-3 text-sm text-muted">Nur Verwalter können das einschalten.</p>}
        </Card>
        <Card title="Hilfe für Anfänger">
          <ul className="space-y-1.5 text-sm"><li><Link href="/shop/start" className="text-brand hover:underline">Start-Anleitung in 6 Schritten</Link></li><li><Link href="/shop/vorlagen" className="text-brand hover:underline">Antwortvorlagen für Kundenanfragen</Link></li></ul>
          {!isShopEdition() && <ActionForm action={shopModeAction} className="mt-3 border-t border-line pt-3"><input type="hidden" name="on" value={simple ? "0" : "1"} /><p className="mb-2 text-xs text-muted">{simple ? "Der einfache Modus zeigt nur das Menü für den Shop." : "Mit dem einfachen Modus siehst du nur das, was du für den Shop brauchst."}</p><SubmitButton variant="secondary">{simple ? "Alle Menüpunkte zeigen" : "Einfachen Modus einschalten"}</SubmitButton></ActionForm>}
        </Card>
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold">Deine Produkte</h2>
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
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase text-muted">{["Produkt", "Status", "Bestellungen", "Gewinn", "Empfehlung"].map((h) => <th key={h} className={`px-2 py-2 font-medium sm:px-3 ${h === "Status" || h === "Bestellungen" ? "hidden sm:table-cell" : ""}`}>{h}</th>)}</tr></thead>
            <tbody>{reports.map((r) => (
              <tr key={r.product.id} className="border-b border-line last:border-0 hover:bg-stone-50">
                <td className="px-2 py-2.5 sm:px-3"><Link href={`/shop/${r.product.id}`} className="font-medium text-brand hover:underline">{r.product.name}</Link></td>
                <td className="hidden whitespace-nowrap px-3 sm:table-cell"><Badge>{STATUS_LABEL[r.product.status]}</Badge></td>
                <td className="hidden px-3 sm:table-cell">{r.totals.orders}</td>
                <td className={`whitespace-nowrap px-2 sm:px-3 ${r.totals.profitCents < 0 ? "text-danger" : ""}`}>{eur(r.totals.profitCents)}</td>
                <td className="whitespace-nowrap px-2 sm:px-3"><Badge tone={TONE[r.verdict.key]}>{r.verdict.label}</Badge></td>
              </tr>))}</tbody>
          </table>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted">Klicke auf ein Produkt für alle Zahlen. Die Empfehlungen sind Faustregeln für Tests, keine Garantie.</p>
      {write ? (
        <details id="neu" open={reports.length === 0} className="mt-8 rounded-2xl border border-line bg-surface p-5"><summary className="cursor-pointer font-medium text-brand">Neues Produkt anlegen</summary><div className="mt-4"><ProductForm /></div></details>
      ) : <div className="mt-6"><Notice tone="neutral">Du hast nur Leserechte.</Notice></div>}
    </div>
  );
}
