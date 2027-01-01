import { describe, it, expect } from "vitest";
import { makeTenant } from "./helpers";
import { monthlyPnl, monthStart, nextMonth, prevMonth, costActiveIn, type FixedCost } from "@/lib/shop-finance";
import { weeklyTasks } from "@/lib/shop-plan";
import { totalsFor, type ProductEconomics } from "@/lib/shop-math";
import { saveProduct, addOrder, addSpend, shopOverview, type ProductInput } from "@/server/shop";
import * as ops from "@/server/shop-ops";

const eco: ProductEconomics = { sellPriceCents: 2990, vatPct: 19, cogsCents: 800, shippingCostCents: 350, feePct: 2.9, feeFixedCents: 30, returnRatePct: 10 };
const input = (o: Partial<ProductInput> = {}): ProductInput => ({ name: "Gerät", sellPrice: "29,90", vatPct: "19", cogs: "8", shippingCost: "3,50", feePct: "2,9", feeFixed: "0,30", returnRatePct: "10", testBudget: "150", testDays: "7", ...o });

describe("Monatsrechnung", () => {
  it("Monate", () => {
    expect(monthStart("2026-12-15")).toBe("2026-12-01");
    expect(monthStart("2026-13")).toBeNull();
    expect(nextMonth("2026-12-01")).toBe("2027-01-01");
    expect(prevMonth("2027-01-01")).toBe("2026-12-01");
  });
  it("laufende Kosten gelten nur in ihrem Zeitraum, einmalige nur im Zahlungsmonat", () => {
    const monthly: FixedCost = { name: "Shop", amountCents: 4900, kind: "monthly", startMonth: "2026-10-01", endMonth: "2026-12-01" };
    expect(costActiveIn(monthly, "2026-09-01")).toBe(false);
    expect(costActiveIn(monthly, "2026-11-01")).toBe(true);
    expect(costActiveIn(monthly, "2027-01-01")).toBe(false);
    const once: FixedCost = { name: "Muster", amountCents: 1500, kind: "once", startMonth: "2026-11-01", endMonth: null };
    expect(costActiveIn(once, "2026-11-01")).toBe(true);
    expect(costActiveIn(once, "2026-12-01")).toBe(false);
  });
  it("tatsächliche Lieferantenkosten ersetzen die Plankosten", () => {
    const o = [{ quantity: 1, grossCents: 2990, refundCents: 0, supplierCostCents: 1500 }];
    expect(totalsFor(eco, o, 0).costGoodsCents).toBe(1500);
    expect(totalsFor(eco, [{ quantity: 1, grossCents: 2990, refundCents: 0 }], 0).costGoodsCents).toBe(1150);
  });
  it("Gewinn nach Fixkosten wird zwischen den Gründern aufgeteilt, Verlust auch", () => {
    const products = [{ id: "a", name: "A", eco }];
    const orders = [{ productId: "a", quantity: 1, grossCents: 2990, refundCents: 0 }, { productId: "a", quantity: 1, grossCents: 2990, refundCents: 2990 }];
    const costs: FixedCost[] = [{ name: "Shop", amountCents: 4900, kind: "monthly", startMonth: "2026-12-01", endMonth: null }];
    const r = monthlyPnl("2026-12-01", products, orders, new Map([["a", 3000]]), costs, 60);
    expect(r.orders).toBe(2);
    expect(r.fixedCents).toBe(4900);
    expect(r.profitCents).toBe(r.profitBeforeFixedCents - 4900);
    expect(r.partnerACents + r.partnerBCents).toBe(r.profitCents);
    expect(r.partnerACents).toBe(Math.round(r.profitCents * 0.6));
    expect(r.vatCents).toBeGreaterThan(0);
    expect(r.rows.length).toBe(1);
    const empty = monthlyPnl("2026-11-01", products, [], new Map(), costs, 50);
    expect(empty.rows.length).toBe(0);
    expect(empty.fixedCents).toBe(0);
  });
});

describe("Aufgaben aus dem Betrieb", () => {
  const base = { toOrder: 0, overdueShipments: 0, problems: 0, openTickets: 0, overdueTickets: 0, monthlyReviewDue: false };
  it("nennt Bestellen, Überfälliges, Probleme und Anfragen mit Priorität", () => {
    const t = weeklyTasks([], 0, "2026-12-10", { ...base, toOrder: 4, overdueShipments: 1, problems: 1, openTickets: 2, overdueTickets: 1, monthlyReviewDue: true });
    const keys = t.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["ops:order", "ops:overdue", "ops:problems", "ops:tickets", "ops:month"]));
    expect(t.find((x) => x.key === "ops:order")!.minutes).toBe(17);
    expect(keys[keys.length - 1]).toBe("ops:month");
  });
  it("ohne Betrieb bleibt es still", () => { expect(weeklyTasks([], 0, "2026-12-10", base).map((x) => x.key)).toEqual(["first"]); });
});

describe("Betrieb mit Datenbank", () => {
  it("Abwicklung: Status setzt Daten, überfällige Sendung, Zahlen fließen in die Monatsrechnung", async () => {
    const t = await makeTenant();
    const sup = await ops.saveSupplier(t.ctx, { name: "Lieferant A", leadTimeDays: "10" });
    const pid = await saveProduct(t.ctx, input());
    await ops.setProductSupplier(t.ctx, pid, sup);
    await addOrder(t.ctx, pid, { externalId: "#1", day: "2026-12-01", quantity: "1", gross: "29,90" });
    await addOrder(t.ctx, pid, { externalId: "#2", day: "2026-12-02", quantity: "1", gross: "29,90" });
    let c = await ops.fulfillmentCounts(t.ctx, "2026-12-20");
    expect(c.toOrder).toBe(2);
    const list = await ops.listFulfillment(t.ctx, undefined, "2026-12-20");
    const o1 = list.find((o) => o.externalId === "#1")!;
    await ops.updateFulfillment(t.ctx, o1.id, { status: "shipped", trackingNo: "TRK1", supplierCost: "14,20" }, "2026-12-03");
    c = await ops.fulfillmentCounts(t.ctx, "2026-12-20");
    expect(c.toOrder).toBe(1);
    expect(c.shipped).toBe(1);
    expect(c.overdue).toBe(1); // 17 Tage unterwegs bei 10 Tagen Lieferzeit
    await ops.updateFulfillment(t.ctx, o1.id, { status: "delivered" }, "2026-12-21");
    const [d] = (await ops.listFulfillment(t.ctx, "delivered", "2026-12-21"));
    expect(d.deliveredOn).toBe("2026-12-21");
    expect(d.shippedOn).toBe("2026-12-03");
    expect(d.supplierCostCents).toBe(1420);
    await expect(ops.updateFulfillment(t.ctx, o1.id, { status: "kaputt" })).rejects.toThrow();

    await addSpend(t.ctx, pid, "2026-12-05", "10,00");
    await ops.addCost(t.ctx, { name: "Shop-System", amount: "49", kind: "monthly", startMonth: "2026-12" });
    await ops.savePartners(t.ctx, { founderA: "Aaron", founderB: "Partner", splitA: "50" });
    const r = await ops.monthReport(t.ctx, "2026-12");
    expect(r.pnl.orders).toBe(2);
    expect(r.pnl.fixedCents).toBe(4900);
    expect(r.pnl.partnerACents + r.pnl.partnerBCents).toBe(r.pnl.profitCents);
    expect(r.partners.founderA).toBe("Aaron");
    expect((await ops.monthReport(t.ctx, "2026-11")).pnl.orders).toBe(0);
    await expect(ops.savePartners(t.ctx, { founderA: "A", founderB: "B", splitA: "150" })).rejects.toThrow();
  });

  it("Service, Creatives, Überblick und Mandantentrennung", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    const pid = await saveProduct(a.ctx, input());
    await addOrder(a.ctx, pid, { externalId: "#9", day: "2026-12-01", quantity: "1", gross: "29,90" });
    await ops.addTicket(a.ctx, { subject: "Wo ist mein Paket?", orderNo: "#9" }, "2026-12-10");
    await expect(ops.addTicket(a.ctx, { subject: "x", orderNo: "#404" })).rejects.toThrow();
    const [tk] = await ops.listTickets(a.ctx, "2026-12-20");
    expect(tk.orderNo).toBe("#9");
    expect(tk.overdue).toBe(true); // fällig 2026-12-12
    await ops.saveCreative(a.ctx, { productId: pid, name: "Video 1", kind: "video", hook: "Nacken verspannt?", status: "idea" });
    expect((await ops.listCreatives(a.ctx)).length).toBe(1);
    const ov = await shopOverview(a.ctx, "2026-12-20");
    const keys = ov.tasks.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["ops:order", "ops:tickets"]));
    await ops.setTicketStatus(a.ctx, tk.id, "done");
    expect((await shopOverview(a.ctx, "2026-12-20")).tasks.map((x) => x.key)).not.toContain("ops:tickets");
    // fremder Mandant sieht und ändert nichts
    expect((await ops.listTickets(b.ctx)).length).toBe(0);
    expect((await ops.listCreatives(b.ctx)).length).toBe(0);
    await expect(ops.saveCreative(b.ctx, { productId: pid, name: "x", kind: "video", status: "idea" })).rejects.toThrow();
    await expect(ops.setProductSupplier(b.ctx, pid, null)).rejects.toThrow();
    await expect(ops.saveSupplier({ ...a.ctx, role: "viewer" }, { name: "x" })).rejects.toThrow();
    const sup = await ops.saveSupplier(a.ctx, { name: "L" });
    await expect(ops.setProductSupplier(b.ctx, pid, sup)).rejects.toThrow();
    const [o] = await ops.listFulfillment(a.ctx);
    await expect(ops.updateFulfillment(b.ctx, o.id, { status: "shipped" })).rejects.toThrow();
  });
});
