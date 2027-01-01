/**
 * Rechenkern für Produkt-Tests im Dropshipping. Alle Beträge in Cent. Reine Funktionen, keine Datenbank.
 *
 * Annahmen, die im Programm sichtbar und änderbar sind:
 * - Verkaufspreis ist Brutto (inklusive Umsatzsteuer), wie im B2C üblich.
 * - Gebühren: Prozent vom Brutto plus Fixbetrag pro Bestellung. Sie werden bei Erstattungen nicht zurückgezahlt.
 * - Retouren: Die Ware gilt als verloren. Einkauf und Versand bleiben Kosten, der Umsatz geht zurück.
 */

export type ProductEconomics = {
  sellPriceCents: number;
  vatPct: number;
  cogsCents: number;
  shippingCostCents: number;
  feePct: number;
  feeFixedCents: number;
  returnRatePct: number;
};

export const netOf = (grossCents: number, vatPct: number) => grossCents / (1 + vatPct / 100);

export function feesFor(grossCents: number, p: Pick<ProductEconomics, "feePct" | "feeFixedCents">) {
  return (grossCents * p.feePct) / 100 + p.feeFixedCents;
}

/** Erwarteter Gewinn pro Bestellung vor Werbung, inklusive der angenommenen Retourenquote. */
export function unitContributionCents(p: ProductEconomics): number {
  const net = netOf(p.sellPriceCents, p.vatPct);
  const fees = feesFor(p.sellPriceCents, p);
  return Math.round((1 - p.returnRatePct / 100) * net - p.cogsCents - p.shippingCostCents - fees);
}

/** Höchster Preis pro Bestellung, den du für Werbung zahlen darfst, ohne Verlust zu machen. */
export const breakEvenCpaCents = (p: ProductEconomics) => Math.max(0, unitContributionCents(p));

/** ROAS auf Brutto-Umsatz (so weist ihn Meta aus), ab dem du bei null Gewinn bist. */
export function breakEvenRoas(p: ProductEconomics): number | null {
  const c = unitContributionCents(p);
  return c > 0 ? p.sellPriceCents / c : null;
}

export type PreCheck = { estimatedCpaCents: number | null; verdict: "passt" | "knapp" | "passt_nicht" | "unklar"; text: string };

/** Vorab-Rechnung aus Annahmen zu Klickpreis und Conversion. Das ist eine Schätzung, kein Versprechen. */
export function preCheck(p: ProductEconomics, cpcCents: number | null, cvrPct: number | null): PreCheck {
  const be = breakEvenCpaCents(p);
  if (unitContributionCents(p) <= 0) return { estimatedCpaCents: null, verdict: "passt_nicht", text: "Pro Bestellung bleibt schon vor Werbung nichts übrig. Erhöhe den Preis oder senke die Kosten." };
  if (!cpcCents || !cvrPct || cvrPct <= 0) return { estimatedCpaCents: null, verdict: "unklar", text: "Trage einen erwarteten Klickpreis und eine erwartete Conversion ein, dann rechne ich die Werbekosten pro Bestellung." };
  const cpa = Math.round(cpcCents / (cvrPct / 100));
  if (cpa <= be * 0.7) return { estimatedCpaCents: cpa, verdict: "passt", text: "Mit diesen Annahmen bleibt Luft. Der Test lohnt sich." };
  if (cpa <= be) return { estimatedCpaCents: cpa, verdict: "knapp", text: "Mit diesen Annahmen bleibt kaum Gewinn. Ein schlechterer Klickpreis oder eine niedrigere Conversion dreht es ins Minus." };
  return { estimatedCpaCents: cpa, verdict: "passt_nicht", text: "Mit diesen Annahmen zahlst du drauf. Teste nur, wenn du die Annahmen begründet verbessern kannst." };
}

export type OrderLike = { quantity: number; grossCents: number; refundCents: number; supplierCostCents?: number | null };

export type Totals = {
  orders: number;
  units: number;
  grossCents: number;
  refundCents: number;
  spendCents: number;
  netRevenueCents: number;
  costGoodsCents: number;
  feesCents: number;
  profitBeforeAdsCents: number;
  profitCents: number;
  roas: number | null;
  cpaCents: number | null;
};

export function totalsFor(p: ProductEconomics, orders: OrderLike[], spendCents: number): Totals {
  let gross = 0, refund = 0, net = 0, goods = 0, fees = 0, units = 0;
  for (const o of orders) {
    gross += o.grossCents;
    refund += o.refundCents;
    units += o.quantity;
    net += netOf(o.grossCents - o.refundCents, p.vatPct);
    goods += o.supplierCostCents ?? o.quantity * (p.cogsCents + p.shippingCostCents);
    fees += feesFor(o.grossCents, p);
  }
  const before = Math.round(net - goods - fees);
  return {
    orders: orders.length, units, grossCents: gross, refundCents: refund, spendCents,
    netRevenueCents: Math.round(net), costGoodsCents: goods, feesCents: Math.round(fees),
    profitBeforeAdsCents: before, profitCents: before - spendCents,
    roas: spendCents > 0 ? gross / spendCents : null,
    cpaCents: orders.length > 0 ? Math.round(spendCents / orders.length) : null,
  };
}

export type VerdictKey = "not_started" | "testing" | "stop" | "scale" | "borderline" | "no_margin";
export type Verdict = { key: VerdictKey; label: string; reason: string };

export const MIN_ORDERS_TO_SCALE = 5;

/**
 * Faustregel für Testphasen, keine Statistik. Bei wenigen Bestellungen ist jede Aussage unsicher.
 * Regeln: Stopp nach Budget mit Verlust, Stopp nach doppeltem Break-even-CPA ohne Bestellung, Skalieren erst ab
 * 30 Prozent über Break-even-ROAS und mindestens 5 Bestellungen.
 */
export function verdictFor(p: ProductEconomics, t: Totals, testBudgetCents: number): Verdict {
  const be = breakEvenCpaCents(p);
  const beRoas = breakEvenRoas(p);
  if (unitContributionCents(p) <= 0 || beRoas === null) return { key: "no_margin", label: "Stoppen", reason: "Pro Bestellung bleibt vor Werbung nichts übrig. Preis oder Kosten anpassen, sonst nicht testen." };
  if (t.spendCents === 0 && t.orders === 0) return { key: "not_started", label: "Noch nicht gestartet", reason: "Noch keine Werbeausgaben und keine Bestellungen erfasst." };
  if (t.orders === 0 && t.spendCents >= be * 2 && t.spendCents > 0) return { key: "stop", label: "Stoppen", reason: `Du hast ${(t.spendCents / 100).toFixed(2)} € ausgegeben, mehr als das Doppelte deines Break-even-CPA, und keine Bestellung erhalten.` };
  if (t.spendCents < testBudgetCents) return { key: "testing", label: "Weiter testen", reason: `Testbudget zu ${Math.round((t.spendCents / Math.max(1, testBudgetCents)) * 100)} Prozent verbraucht. Vorher keine Entscheidung.` };
  const roas = t.roas ?? 0;
  if (roas >= beRoas * 1.3 && t.orders >= MIN_ORDERS_TO_SCALE) return { key: "scale", label: "Vorsichtig skalieren", reason: `ROAS ${roas.toFixed(2)} liegt mindestens 30 Prozent über dem Break-even von ${beRoas.toFixed(2)}, bei ${t.orders} Bestellungen. Erhöhe das Budget in kleinen Schritten.` };
  if (roas >= beRoas) return { key: "borderline", label: "Knapp, weiter beobachten", reason: `ROAS ${roas.toFixed(2)} liegt über dem Break-even von ${beRoas.toFixed(2)}, aber ohne sichere Reserve oder mit zu wenig Bestellungen (${t.orders}).` };
  return { key: "stop", label: "Stoppen", reason: `Testbudget verbraucht und ROAS ${roas.toFixed(2)} liegt unter dem Break-even von ${beRoas.toFixed(2)}.` };
}

/** Tageslimit als Schutz: so viel darf ein Test höchstens pro Tag kosten, damit das Testbudget über die Testtage reicht. */
export const dailyCapCents = (testBudgetCents: number, testDays: number) => Math.floor(testBudgetCents / Math.max(1, testDays));
