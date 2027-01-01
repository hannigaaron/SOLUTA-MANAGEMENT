import { totalsFor, netOf, type OrderLike, type ProductEconomics } from "./shop-math";

/** Monatsabschluss über alle Produkte. Alle Beträge in Cent. Reine Funktionen. */

export type FinanceProduct = { id: string; name: string; eco: ProductEconomics };
export type FinanceOrder = OrderLike & { productId: string };
export type FixedCost = { name: string; amountCents: number; kind: "monthly" | "once"; startMonth: string; endMonth: string | null };

/** "2026-12" oder "2026-12-15" wird zu "2026-12-01". Gibt null zurück, wenn kein Monat erkennbar ist. */
export function monthStart(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})-(\d{2})/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

export function nextMonth(m: string): string {
  const [y, mo] = [Number(m.slice(0, 4)), Number(m.slice(5, 7))];
  return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
}

export function prevMonth(m: string): string {
  const [y, mo] = [Number(m.slice(0, 4)), Number(m.slice(5, 7))];
  return mo === 1 ? `${y - 1}-12-01` : `${y}-${String(mo - 1).padStart(2, "0")}-01`;
}

export function costActiveIn(c: FixedCost, month: string): boolean {
  if (c.kind === "once") return c.startMonth === month;
  return c.startMonth <= month && (c.endMonth === null || c.endMonth >= month);
}

export type Pnl = {
  month: string;
  rows: { id: string; name: string; orders: number; grossCents: number; refundCents: number; spendCents: number; profitBeforeFixedCents: number }[];
  grossCents: number;
  refundCents: number;
  vatCents: number;
  netRevenueCents: number;
  goodsCents: number;
  feesCents: number;
  spendCents: number;
  profitBeforeFixedCents: number;
  fixedCents: number;
  fixed: { name: string; amountCents: number }[];
  profitCents: number;
  orders: number;
  /** Erwarteter Anteil von Gründer A und B am Gewinn oder Verlust. */
  partnerACents: number;
  partnerBCents: number;
};

export function monthlyPnl(month: string, products: FinanceProduct[], orders: FinanceOrder[], spendByProduct: Map<string, number>, costs: FixedCost[], splitAPct: number): Pnl {
  const rows: Pnl["rows"] = [];
  const sum = { gross: 0, refund: 0, vat: 0, net: 0, goods: 0, fees: 0, spend: 0, before: 0, orders: 0 };
  for (const p of products) {
    const po = orders.filter((o) => o.productId === p.id);
    const spend = spendByProduct.get(p.id) ?? 0;
    if (po.length === 0 && spend === 0) continue;
    const t = totalsFor(p.eco, po, spend);
    rows.push({ id: p.id, name: p.name, orders: t.orders, grossCents: t.grossCents, refundCents: t.refundCents, spendCents: t.spendCents, profitBeforeFixedCents: t.profitCents });
    sum.gross += t.grossCents; sum.refund += t.refundCents; sum.net += t.netRevenueCents; sum.goods += t.costGoodsCents; sum.fees += t.feesCents; sum.spend += t.spendCents; sum.before += t.profitCents; sum.orders += t.orders;
    sum.vat += Math.round(t.grossCents - t.refundCents - netOf(t.grossCents - t.refundCents, p.eco.vatPct));
  }
  const fixed = costs.filter((c) => costActiveIn(c, month)).map((c) => ({ name: c.name, amountCents: c.amountCents }));
  const fixedCents = fixed.reduce((s, c) => s + c.amountCents, 0);
  const profit = sum.before - fixedCents;
  const pct = Math.min(100, Math.max(0, splitAPct));
  const a = Math.round((profit * pct) / 100);
  return {
    month, rows, grossCents: sum.gross, refundCents: sum.refund, vatCents: sum.vat, netRevenueCents: sum.net, goodsCents: sum.goods, feesCents: sum.fees,
    spendCents: sum.spend, profitBeforeFixedCents: sum.before, fixedCents, fixed, profitCents: profit, orders: sum.orders, partnerACents: a, partnerBCents: profit - a,
  };
}
