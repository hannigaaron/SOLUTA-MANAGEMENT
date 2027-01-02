import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/session";
import { getProductDetail, STATUS_LABEL } from "@/server/shop";
import { can } from "@/lib/rbac";
import { eur } from "@/lib/format";
import { Badge, Card, Field, inputCls, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { ProductForm } from "@/components/product-form";
import { listSuppliers } from "@/server/shop-ops";
import { setProductSupplierAction } from "@/app/actions";
import { CHECK_QUESTIONS } from "@/lib/shop-content";
import { aiConfigured } from "@/server/ai/client";
import { shopCheckAction, shopCopyAction, addOrderAction, addSpendAction, deleteShopProductAction, importOrdersAction, importSpendAction, shopProductStatusAction, setRefundAction } from "@/app/actions";

export const metadata = { title: "Produkt-Test" };
export const dynamic = "force-dynamic";

const VERDICT_TONE = { not_started: "neutral", testing: "neutral", stop: "danger", no_margin: "danger", scale: "ok", borderline: "warn" } as const;
const PRE_TONE = { passt: "ok", knapp: "warn", passt_nicht: "danger", unklar: "neutral" } as const;
const today = () => new Date().toISOString().slice(0, 10);

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx } = await requireCtx();
  const d = await getProductDetail(ctx, id);
  if (!d) notFound();
  const { report: r, spend, orders } = d;
  const suppliers = await listSuppliers(ctx);
  const p = r.product;
  const write = can(ctx.role, "shop:write");
  const t = r.totals;
  const budgetPct = Math.min(100, Math.round((t.spendCents / Math.max(1, p.testBudgetCents)) * 100));
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/shop" className="text-muted hover:underline">← Alle Produkte</Link></p>
      <PageHeader title={p.name} subtitle={<span className="inline-flex items-center gap-2"><Badge>{STATUS_LABEL[p.status]}</Badge>{p.supplierUrl && <a href={p.supplierUrl} target="_blank" rel="noreferrer" className="underline">Lieferant</a>}</span>} />

      <Card className={`border-2 ${r.verdict.key === "scale" ? "border-ok/40" : r.verdict.key === "stop" || r.verdict.key === "no_margin" ? "border-danger/40" : "border-line"}`}>
        <div className="flex flex-wrap items-center gap-3"><Badge tone={VERDICT_TONE[r.verdict.key]}>{r.verdict.label}</Badge><p className="text-sm">{r.verdict.reason}</p></div>
        <div className="mt-4"><div className="flex justify-between text-xs text-muted"><span>Testbudget {eur(p.testBudgetCents)} über {p.testDays} Tage, Tageslimit {eur(r.dailyCapCents)}</span><span>{budgetPct} Prozent verbraucht</span></div><div className="mt-1 h-2 rounded bg-stone-100" role="progressbar" aria-valuenow={budgetPct} aria-valuemin={0} aria-valuemax={100}><div className={`h-2 rounded ${budgetPct >= 100 ? "bg-danger" : "bg-brand"}`} style={{ width: `${budgetPct}%` }} /></div></div>
        <p className="mt-3 text-xs text-muted">Faustregel für Tests, keine Statistik. Bei wenigen Bestellungen ist jede Aussage unsicher.</p>
      </Card>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[["Gewinn pro Bestellung vor Werbung", eur(r.unitContributionCents), "nach Steuer, Einkauf, Versand, Gebühren und erwarteten Retouren"], ["Max. Werbekosten pro Bestellung", eur(r.breakEvenCpaCents), "Break-even CPA. Darüber machst du Verlust."], ["Break-even ROAS", r.breakEvenRoas ? r.breakEvenRoas.toFixed(2) : "–", "Umsatz brutto geteilt durch Werbeausgaben. Darunter Verlust."], ["Tatsächlicher ROAS", t.roas ? t.roas.toFixed(2) : "–", `${t.orders} Bestellungen, ${eur(t.spendCents)} Ausgaben`]].map(([l, v, h]) => (
          <Card key={l}><p className="text-xs font-medium uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-2xl font-semibold">{v}</p><p className="mt-1 text-xs text-muted">{h}</p></Card>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[["Umsatz brutto", eur(t.grossCents)], ["Erstattungen", eur(t.refundCents)], ["Gewinn vor Werbung", eur(t.profitBeforeAdsCents)], ["Gewinn nach Werbung", eur(t.profitCents)]].map(([l, v]) => (
          <Card key={l}><p className="text-xs font-medium uppercase tracking-wide text-muted">{l}</p><p className={`mt-1 text-xl font-semibold ${l === "Gewinn nach Werbung" && t.profitCents < 0 ? "text-danger" : ""}`}>{v}</p></Card>
        ))}
      </div>

      <Card title="Produkt-Check vor dem Test" className="mt-6">
        <div className="mb-3 flex flex-wrap items-center gap-3"><Badge tone={r.check.verdict === "testen" ? "ok" : r.check.verdict === "offen" ? "neutral" : r.check.verdict === "ueberdenken" ? "warn" : "danger"}>{r.check.verdict === "testen" ? "Testen" : r.check.verdict === "offen" ? "Offen" : r.check.verdict === "ueberdenken" ? "Überdenken" : "Nicht testen"}</Badge><p className="text-sm">{r.check.text}</p></div>
        {r.check.reasons.length > 0 && <p className="mb-1 text-sm font-medium">Das spricht dagegen:</p>}
        {r.check.reasons.length > 0 && <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-muted">{r.check.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
        {write ? (
          <ActionForm action={shopCheckAction} className="space-y-3">
            <input type="hidden" name="id" value={p.id} />
            {CHECK_QUESTIONS.map((q) => (
              <fieldset key={q.key} className="rounded-lg border border-line p-3">
                <legend className="px-1 text-sm font-medium">{q.text}</legend>
                <p className="mb-2 text-xs text-muted">{q.hint}</p>
                <div className="flex gap-4 text-sm">{["ja", "nein"].map((v) => <label key={v} className="flex items-center gap-1.5"><input type="radio" name={`q_${q.key}`} value={v} defaultChecked={(p.checks as Record<string, string>)[q.key] === v} />{v === "ja" ? "Ja" : "Nein"}</label>)}</div>
              </fieldset>
            ))}
            <SubmitButton variant="secondary">Check speichern</SubmitButton>
          </ActionForm>
        ) : null}
      </Card>

      <Card title="Vorab-Rechnung aus deinen Annahmen" className="mt-6">
        <div className="flex flex-wrap items-center gap-3"><Badge tone={PRE_TONE[r.pre.verdict]}>{r.pre.verdict === "passt" ? "Passt" : r.pre.verdict === "knapp" ? "Knapp" : r.pre.verdict === "passt_nicht" ? "Passt nicht" : "Offen"}</Badge><p className="text-sm">{r.pre.text}</p></div>
        {r.pre.estimatedCpaCents !== null && <p className="mt-2 text-sm text-muted">Geschätzte Werbekosten pro Bestellung: {eur(r.pre.estimatedCpaCents)}. Das ist nur so gut wie deine Annahmen für Klickpreis und Conversion.</p>}
      </Card>

      <Card title="Textentwürfe mit KI" className="mt-6">
        <p className="mb-3 text-sm text-muted">Die KI schreibt Produktbeschreibung, Video-Einstiege, Anzeigentexte und Kunden-Fragen. Sie erfindet keine Bewertungen oder Versprechen, aber du musst alles selbst prüfen. Je mehr du oben unter Notizen zum Produkt schreibst, desto besser wird das Ergebnis.</p>
        {write && (aiConfigured() ? (
          <ActionForm action={shopCopyAction}><input type="hidden" name="id" value={p.id} /><SubmitButton variant="secondary">{p.copy ? "Neu erstellen" : "Texte erstellen"}</SubmitButton></ActionForm>
        ) : <Notice tone="warn">Die KI ist noch nicht eingerichtet. Ohne API-Schlüssel kann Soluta keine Texte schreiben.</Notice>)}
        {p.copy && (
          <div className="mt-4 space-y-4 text-sm">
            <div><h3 className="font-medium">Produktbeschreibung</h3><p className="mt-1 whitespace-pre-wrap">{p.copy.description}</p></div>
            <div><h3 className="font-medium">Video-Einstiege (erste 3 Sekunden)</h3><ul className="mt-1 list-disc space-y-1 pl-5">{p.copy.hooks.map((h) => <li key={h}>{h}</li>)}</ul></div>
            <div><h3 className="font-medium">Anzeigentexte</h3><ul className="mt-1 space-y-2">{p.copy.adTexts.map((h) => <li key={h} className="rounded-lg bg-stone-50 p-2">{h}</li>)}</ul></div>
            <div><h3 className="font-medium">Häufige Fragen</h3><dl className="mt-1 space-y-2">{p.copy.faq.map((f) => <div key={f.q}><dt className="font-medium">{f.q}</dt><dd className="text-muted">{f.a}</dd></div>)}</dl></div>
          </div>
        )}
      </Card>

      {write && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card title="Status">
            <ActionForm action={shopProductStatusAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={p.id} />
              <Field label="Produktstatus"><select name="status" defaultValue={p.status} className={inputCls}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <SubmitButton variant="secondary">Ändern</SubmitButton>
            </ActionForm>
            <p className="mt-2 text-xs text-muted">Nur Produkte mit Status "Im Test" werden täglich von der Automation geprüft.</p>
          </Card>
          <Card title="Lieferant">
            <ActionForm action={setProductSupplierAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={p.id} />
              <Field label="Wer liefert dieses Produkt?"><select name="supplierId" defaultValue={p.supplierId ?? ""} className={inputCls}><option value="">Noch keiner</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              <SubmitButton variant="secondary">Zuordnen</SubmitButton>
            </ActionForm>
            <p className="mt-2 text-xs text-muted">Neue Lieferanten legst du unter Lieferanten an.</p>
          </Card>
          <Card title="Werbeausgabe eintragen">
            <ActionForm action={addSpendAction} className="grid gap-3 sm:grid-cols-[10rem_1fr_1fr_auto] sm:items-end" resetOnSuccess>
              <input type="hidden" name="id" value={p.id} />
              <Field label="Tag"><input name="day" type="date" defaultValue={today()} required className={inputCls} /></Field>
              <Field label="Betrag in Euro"><input name="amount" required inputMode="decimal" className={inputCls} placeholder="25,00" /></Field>
              <Field label="Klicks"><input name="clicks" inputMode="numeric" className={inputCls} /></Field>
              <SubmitButton>Speichern</SubmitButton>
            </ActionForm>
            <p className="mt-2 text-xs text-muted">Ein Eintrag pro Tag. Ein zweiter Eintrag für denselben Tag ersetzt den ersten.</p>
          </Card>
        </div>
      )}

      {write && (
        <Card title="Bestellung eintragen" className="mt-6">
          <ActionForm action={addOrderAction} className="grid gap-3 sm:grid-cols-6 sm:items-end" resetOnSuccess>
            <input type="hidden" name="id" value={p.id} />
            <Field label="Bestellnummer"><input name="externalId" className={inputCls} placeholder="#1001" /></Field>
            <Field label="Tag"><input name="day" type="date" defaultValue={today()} required className={inputCls} /></Field>
            <Field label="Menge"><input name="quantity" defaultValue="1" inputMode="numeric" className={inputCls} /></Field>
            <Field label="Bestellwert brutto"><input name="gross" required inputMode="decimal" className={inputCls} placeholder="29,90" /></Field>
            <Field label="Erstattung"><input name="refund" inputMode="decimal" className={inputCls} placeholder="0,00" /></Field>
            <SubmitButton>Speichern</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {write && (
        <details className="mt-6"><summary className="cursor-pointer text-sm font-medium text-brand">Viele Zahlen auf einmal importieren (Tabelle aus Shop oder Meta)</summary>
        <div className="mt-3 grid gap-6 lg:grid-cols-2">
          <Card title="Bestellungen importieren (Shopify-Export)">
            <p className="mb-2 text-sm text-muted">Exportiere in Shopify unter Bestellungen die CSV-Datei, öffne sie in einem Texteditor und füge den Inhalt hier ein. Bereits importierte Bestellungen werden nicht doppelt gezählt. Achtung: Die Tabelle enthält alle Bestellungen, auch von anderen Produkten. Filtere sie vorher.</p>
            <ActionForm action={importOrdersAction} className="space-y-2" resetOnSuccess>
              <input type="hidden" name="id" value={p.id} />
              <textarea name="csv" rows={4} required className={`${inputCls} font-mono text-xs`} aria-label="CSV der Bestellungen" placeholder="Name,Created at,Lineitem quantity,Total,Refunded Amount" />
              <SubmitButton variant="secondary">Importieren</SubmitButton>
            </ActionForm>
          </Card>
          <Card title="Werbeausgaben importieren (Meta-Export)">
            <p className="mb-2 text-sm text-muted">Exportiere im Meta Werbeanzeigenmanager den Bericht nach Tagen mit den Spalten Tag und Ausgegebener Betrag. Füge den CSV-Inhalt hier ein. Gleiche Tage werden überschrieben.</p>
            <ActionForm action={importSpendAction} className="space-y-2" resetOnSuccess>
              <input type="hidden" name="id" value={p.id} />
              <textarea name="csv" rows={4} required className={`${inputCls} font-mono text-xs`} aria-label="CSV der Werbeausgaben" placeholder="Tag;Ausgegebener Betrag (EUR);Link-Klicks" />
              <SubmitButton variant="secondary">Importieren</SubmitButton>
            </ActionForm>
          </Card>
        </div></details>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Letzte Werbeausgaben" className="p-0">
          {spend.length === 0 ? <p className="p-4 text-sm text-muted">Noch nichts erfasst.</p> : (
            <table className="w-full text-sm"><thead><tr className="border-b border-line text-left text-xs uppercase text-muted"><th className="px-4 py-2 font-medium">Tag</th><th className="font-medium">Betrag</th><th className="font-medium">Klicks</th></tr></thead>
              <tbody>{spend.slice(0, 15).map((s) => <tr key={s.id} className="border-b border-line last:border-0"><td className="px-4 py-2">{fmtDate(s.day)}</td><td>{eur(s.spendCents)}</td><td>{s.clicks ?? "–"}</td></tr>)}</tbody></table>
          )}
        </Card>
        <Card title="Letzte Bestellungen" className="p-0">
          {orders.length === 0 ? <p className="p-4 text-sm text-muted">Noch keine Bestellung erfasst.</p> : (
            <table className="w-full text-sm"><thead><tr className="border-b border-line text-left text-xs uppercase text-muted"><th className="px-4 py-2 font-medium">Nr.</th><th className="font-medium">Tag</th><th className="font-medium">Brutto</th><th className="font-medium">Erstattet</th></tr></thead>
              <tbody>{orders.slice(0, 15).map((o) => (
                <tr key={o.id} className="border-b border-line last:border-0"><td className="px-4 py-2">{o.externalId}</td><td>{fmtDate(o.orderedAt)}</td><td>{eur(o.grossCents)}</td>
                  <td>{write ? <ActionForm action={setRefundAction} className="flex items-center gap-1"><input type="hidden" name="orderId" value={o.id} /><input name="refund" defaultValue={(o.refundCents / 100).toFixed(2).replace(".", ",")} aria-label={`Erstattung für ${o.externalId}`} className="w-20 rounded border border-line px-2 py-1 text-xs" /><button className="text-xs underline">OK</button></ActionForm> : eur(o.refundCents)}</td></tr>))}</tbody></table>
          )}
        </Card>
      </div>

      <Card title="Produktdaten und Annahmen" className="mt-8"><ProductForm p={p} disabled={!write} /></Card>

      {write && (
        <div className="mt-8">
          <Notice tone="neutral">Löschen entfernt das Produkt mit allen Ausgaben und Bestellungen endgültig.</Notice>
          <ActionForm action={deleteShopProductAction} className="mt-3"><input type="hidden" name="id" value={p.id} /><ConfirmButton message="Produkt mit allen Daten endgültig löschen?">Produkt löschen</ConfirmButton></ActionForm>
        </div>
      )}
    </div>
  );
}
