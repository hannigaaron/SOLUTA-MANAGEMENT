import { describe, it, expect } from "vitest";
import { makeTenant } from "./helpers";
import { monthlyPnl, monthStart, nextMonth, prevMonth, costActiveIn, type FixedCost } from "@/lib/shop-finance";
import { weeklyTasks } from "@/lib/shop-plan";
import { totalsFor, type ProductEconomics } from "@/lib/shop-math";
import { saveProduct, addOrder, addSpend, shopOverview, type ProductInput } from "@/server/shop";
import { suggestReply, type ReplyOrder } from "@/lib/shop-reply";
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
    expect(t.find((x) => x.key === "ops:order")!.minutes).toBe(9);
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

describe("Weniger Handarbeit", () => {
  it("Sammelbestellung, als bestellt markieren und Sendungsnummern im Block", async () => {
    const t = await makeTenant();
    const other = await makeTenant();
    const sup = await ops.saveSupplier(t.ctx, { name: "Lieferant A" });
    const pid = await saveProduct(t.ctx, input());
    await ops.setProductSupplier(t.ctx, pid, sup);
    for (const [n, q] of [["#1", "1"], ["#2", "2"], ["#3/ab12", "1"]]) await addOrder(t.ctx, pid, { externalId: n, day: "2026-12-01", quantity: q, gross: "59,80" });
    await addOrder(t.ctx, pid, { externalId: "#4", day: "2026-12-01", quantity: "1", gross: "29,90", refund: "29,90" });
    const [b] = await ops.supplierBatches(t.ctx);
    expect(b).toMatchObject({ supplier: "Lieferant A", count: 3 });
    expect(b.text).toContain("4 x Gerät");
    expect(await ops.markOrdered(other.ctx, b.ids)).toBe(0);
    expect(await ops.markOrdered(t.ctx, b.ids)).toBe(3);
    expect(await ops.supplierBatches(t.ctx)).toEqual([]);
    const r = await ops.importTracking(t.ctx, "#1 LP111\n2;LP 222\n#3\tLP333\n#99 LP9\nkaputt", "2026-12-05");
    expect(r.updated).toBe(3);
    expect(r.problems).toHaveLength(2);
    const by = new Map((await ops.listFulfillment(t.ctx)).map((o) => [o.externalId, o]));
    expect(by.get("#2")).toMatchObject({ fulfillment: "shipped", trackingNo: "LP222", shippedOn: "2026-12-05" });
    expect(by.get("#3/ab12")!.trackingNo).toBe("LP333");
    await ops.addTicket(t.ctx, { subject: "Wo ist mein Paket?", orderNo: "3" }, "2026-12-06");
    const [tk] = await ops.listTickets(t.ctx, "2026-12-06");
    expect(tk.reply.text).toContain("LP333");
    expect(tk.reply.text).toContain("05.12.2026");
  });
  it("Antworten behaupten nur, was die Bestelldaten hergeben", () => {
    const o = (x: Partial<ReplyOrder> = {}): ReplyOrder => ({ externalId: "#7", fulfillment: "new", trackingNo: null, shippedOn: null, refundCents: 0, grossCents: 2990, leadTimeDays: 10, ...x });
    const say = (q: string, x: ReplyOrder | null) => suggestReply(q, x, "Shop", "2026-12-20").text;
    expect(say("Wo bleibt mein Paket?", o())).toMatch(/vorbereitet/);
    expect(say("Wo bleibt mein Paket?", o({ fulfillment: "shipped", shippedOn: "2026-12-15" }))).toMatch(/bis zu 10 Tage/);
    expect(say("Wo bleibt mein Paket?", o({ fulfillment: "shipped", shippedOn: "2026-12-01" }))).toMatch(/später dran/);
    expect(say("Wo bleibt mein Paket?", null)).toMatch(/Bestellnummer/);
    expect(say("Wann kommt meine Erstattung?", o())).not.toMatch(/haben dir/);
    expect(say("Wann kommt meine Erstattung?", o({ refundCents: 2990 }))).toMatch(/29,90 €/);
    expect(say("Das Gerät ist defekt angekommen", o())).toMatch(/Fotos/);
    expect(say("Ich möchte es zurückschicken", o())).toMatch(/14 Tagen/);
  });
});

describe("Shop-Edition", () => {
  it("erlaubt Partner im Team und schließt die offene Registrierung nach dem ersten Konto", async () => {
    await makeTenant();
    const { getPlan } = await import("@/lib/plans");
    const { registrationOpen } = await import("@/server/accounts");
    expect(getPlan("starter").maxSeats).toBe(1);
    expect(await registrationOpen()).toBe(true);
    process.env.SOLUTA_EDITION = "shop";
    try {
      expect(getPlan("starter").maxSeats).toBe(5);
      expect(await registrationOpen()).toBe(false);
    } finally { delete process.env.SOLUTA_EDITION; }
  });
});

describe("Monatsabschluss", () => {
  it("erscheint nur am Monatsanfang und nur mit Zahlen im Vormonat", async () => {
    const t = await makeTenant();
    expect((await ops.opsState(t.ctx, "2027-01-02")).monthlyReviewDue).toBe(false);
    const pid = await saveProduct(t.ctx, input());
    await addOrder(t.ctx, pid, { externalId: "#1", day: "2026-12-31", quantity: "1", gross: "29,90" });
    expect((await ops.opsState(t.ctx, "2027-01-02")).monthlyReviewDue).toBe(true);
    expect((await ops.opsState(t.ctx, "2027-01-10")).monthlyReviewDue).toBe(false);
  });
});
