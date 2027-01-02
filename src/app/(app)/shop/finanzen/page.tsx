import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { monthReport, listCosts } from "@/server/shop-ops";
import { can } from "@/lib/rbac";
import { eur } from "@/lib/format";
import { berlinDay } from "@/lib/shop-plan";
import { monthStart } from "@/lib/shop-finance";
import { Card, Field, inputCls, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { addCostAction, deleteCostAction, savePartnersAction } from "@/app/actions";

export const metadata = { title: "Finanzen" };
export const dynamic = "force-dynamic";
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const { ctx } = await requireCtx();
  const month = monthStart(m ?? "") ?? monthStart(berlinDay())!;
  const [{ pnl, partners, prev, next }, costs] = await Promise.all([monthReport(ctx, month), listCosts(ctx)]);
  const write = can(ctx.role, "shop:write");
  const canPartners = can(ctx.role, "workspace:manage");
  const line = (l: string, v: number, bold = false, hint?: string) => (
    <tr className={`border-b border-line last:border-0 ${bold ? "font-semibold" : ""}`}><td className="py-2 pr-4">{l}{hint && <span className="block text-xs font-normal text-muted">{hint}</span>}</td><td className={`py-2 text-right ${v < 0 ? "text-danger" : ""}`}>{eur(v)}</td></tr>
  );
  return (
    <div>
      <PageHeader title="Finanzen" subtitle="Was im Monat wirklich übrig bleibt, nach Produkten, Werbung und laufenden Kosten. Und wie ihr es aufteilt." />
      <div className="mb-4 flex items-center gap-3"><Link href={`/shop/finanzen?m=${prev.slice(0, 7)}`} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-stone-50">← {label(prev)}</Link><h2 className="text-lg font-semibold">{label(month)}</h2><Link href={`/shop/finanzen?m=${next.slice(0, 7)}`} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-stone-50">{label(next)} →</Link></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Gewinn- und Verlustrechnung">
          <table className="w-full text-sm"><tbody>
            {line("Umsatz brutto", pnl.grossCents)}
            {line("Erstattungen", -pnl.refundCents)}
            {line("Enthaltene Umsatzsteuer", -pnl.vatCents, false, "Gehört dem Finanzamt, nicht euch. Lege sie zurück.")}
            {line("Umsatz netto", pnl.netRevenueCents, true)}
            {line("Waren und Versand (Lieferant)", -pnl.goodsCents)}
            {line("Zahlungsgebühren", -pnl.feesCents)}
            {line("Werbung", -pnl.spendCents)}
            {line("Gewinn vor laufenden Kosten", pnl.profitBeforeFixedCents, true)}
            {pnl.fixed.map((c) => line(c.name, -c.amountCents))}
            {line("Gewinn nach allen Kosten", pnl.profitCents, true)}
          </tbody></table>
          <p className="mt-3 text-xs text-muted">{pnl.orders} Bestellungen. Das ist eine Rechnung aus euren Eingaben, keine Buchhaltung und keine Steuerberatung. Die Umsatzsteuer kann sich durch Vorsteuer oder Einfuhrumsatzsteuer verringern, das klärt ihr mit einem Steuerberater.</p>
        </Card>
        <div className="space-y-4">
          <Card title="Aufteilung zwischen den Gründern">
            <table className="w-full text-sm"><tbody>{[[partners.founderA, pnl.partnerACents, partners.splitA], [partners.founderB, pnl.partnerBCents, 100 - partners.splitA]].map(([n, v, p]) => <tr key={String(n)} className="border-b border-line last:border-0"><td className="py-2">{n} <span className="text-muted">({p} %)</span></td><td className={`py-2 text-right font-semibold ${Number(v) < 0 ? "text-danger" : ""}`}>{eur(Number(v))}</td></tr>)}</tbody></table>
            {canPartners ? (
              <ActionForm action={savePartnersAction} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_6rem_auto] sm:items-end">
                <Field label="Gründer A"><input name="founderA" defaultValue={partners.founderA} className={inputCls} /></Field>
                <Field label="Gründer B"><input name="founderB" defaultValue={partners.founderB} className={inputCls} /></Field>
                <Field label="Anteil A %"><input name="splitA" defaultValue={partners.splitA} inputMode="decimal" className={inputCls} /></Field>
                <SubmitButton variant="secondary">Speichern</SubmitButton>
              </ActionForm>
            ) : null}
            <p className="mt-3 text-xs text-muted">Die Aufteilung gilt für Gewinn und Verlust. Haltet sie schriftlich fest.</p>
          </Card>
          <Card title="Nach Produkt">
            {pnl.rows.length === 0 ? <p className="text-sm text-muted">In diesem Monat gibt es keine Bestellungen oder Werbeausgaben.</p> : (
              <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-muted"><th className="pb-1 font-medium">Produkt</th><th className="pb-1 text-right font-medium">Bestell.</th><th className="pb-1 text-right font-medium">Werbung</th><th className="pb-1 text-right font-medium">Gewinn</th></tr></thead>
                <tbody>{pnl.rows.map((r) => <tr key={r.id} className="border-t border-line"><td className="py-1.5">{r.name}</td><td className="py-1.5 text-right">{r.orders}</td><td className="py-1.5 text-right">{eur(r.spendCents)}</td><td className={`py-1.5 text-right ${r.profitBeforeFixedCents < 0 ? "text-danger" : ""}`}>{eur(r.profitBeforeFixedCents)}</td></tr>)}</tbody></table>
            )}
          </Card>
        </div>
      </div>
      <Card title="Laufende und einmalige Kosten" className="mt-6">
        {costs.length === 0 ? <p className="mb-3 text-sm text-muted">Noch keine Kosten erfasst. Trage zum Beispiel Shop-System, Domain, Tools und Muster-Bestellungen ein.</p> : (
          <ul className="mb-4 divide-y divide-line text-sm">{costs.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-2"><span className="flex-1">{c.name}<span className="block text-xs text-muted">{c.kind === "monthly" ? `monatlich ab ${c.startMonth.slice(0, 7)}${c.endMonth ? ` bis ${c.endMonth.slice(0, 7)}` : ""}` : `einmalig im ${c.startMonth.slice(0, 7)}`}</span></span><span>{eur(c.amountCents)}</span>
              {write && <ActionForm action={deleteCostAction}><input type="hidden" name="id" value={c.id} /><ConfirmButton message="Diese Kosten löschen?">Löschen</ConfirmButton></ActionForm>}</li>))}</ul>
        )}
        {write && (
          <ActionForm action={addCostAction} className="grid gap-3 sm:grid-cols-[1fr_7rem_9rem_9rem_9rem_auto] sm:items-end" resetOnSuccess>
            <Field label="Name"><input name="name" required className={inputCls} placeholder="Shop-System" /></Field>
            <Field label="Betrag (€)"><input name="amount" required inputMode="decimal" className={inputCls} placeholder="49" /></Field>
            <Field label="Art"><select name="kind" className={inputCls}><option value="monthly">Monatlich</option><option value="once">Einmalig</option></select></Field>
            <Field label="Ab Monat"><input name="startMonth" type="month" defaultValue={month.slice(0, 7)} required className={inputCls} /></Field>
            <Field label="Bis Monat" hint="Leer = läuft weiter"><input name="endMonth" type="month" className={inputCls} /></Field>
            <SubmitButton>Hinzufügen</SubmitButton>
          </ActionForm>
        )}
      </Card>
      <div className="mt-4"><Notice tone="neutral">Tatsächliche Kosten pro Bestellung trägst du unter Bestellungen ein. Ohne Eintrag rechnet Soluta mit den Plankosten des Produkts.</Notice></div>
    </div>
  );
}
