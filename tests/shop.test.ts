import { describe, it, expect } from "vitest";
import { makeTenant } from "./helpers";
import { unitContributionCents, breakEvenCpaCents, breakEvenRoas, preCheck, totalsFor, verdictFor, dailyCapCents, type ProductEconomics } from "@/lib/shop-math";
import { parseCsv, parseMoneyToCents, parseDay } from "@/lib/csv";
import { saveProduct, addSpend, addOrder, importOrdersCsv, importSpendCsv, productReport, getProductDetail, listProductReports, testingVerdicts, setProductStatus, type ProductInput } from "@/server/shop";

const eco: ProductEconomics = { sellPriceCents: 2990, vatPct: 19, cogsCents: 800, shippingCostCents: 350, feePct: 2.9, feeFixedCents: 30, returnRatePct: 10 };
const input = (o: Partial<ProductInput> = {}): ProductInput => ({ name: "Nackenmassagegerät", sellPrice: "29,90", vatPct: "19", cogs: "8", shippingCost: "3,50", feePct: "2,9", feeFixed: "0,30", returnRatePct: "10", testBudget: "150", testDays: "7", ...o });

describe("Rechenkern", () => {
  it("rechnet den Gewinn pro Bestellung nachvollziehbar", () => {
    // Netto 25,13; nach 10 % Retouren 22,61; minus 8,00 Einkauf, 3,50 Versand, 1,17 Gebühr = 9,95
    expect(unitContributionCents(eco)).toBe(995);
    expect(breakEvenCpaCents(eco)).toBe(995);
    expect(breakEvenRoas(eco)!).toBeCloseTo(2990 / 995, 5);
  });

  it("ohne Marge gibt es keinen Break-even und die Empfehlung lautet Stoppen", () => {
    const bad = { ...eco, cogsCents: 2500 };
    expect(unitContributionCents(bad)).toBeLessThan(0);
    expect(breakEvenRoas(bad)).toBeNull();
    const t = totalsFor(bad, [], 0);
    expect(verdictFor(bad, t, 15000).key).toBe("no_margin");
    expect(preCheck(bad, 100, 2).verdict).toBe("passt_nicht");
  });

  it("Vorab-Rechnung aus Klickpreis und Conversion", () => {
    expect(preCheck(eco, null, null).verdict).toBe("unklar");
    // 0,30 € Klick bei 3 % Conversion = 10,00 € pro Bestellung, mehr als Break-even 9,95 €
    expect(preCheck(eco, 30, 3).verdict).toBe("passt_nicht");
    expect(preCheck(eco, 10, 3).verdict).toBe("passt"); // 3,33 €
    expect(preCheck(eco, 25, 3).verdict).toBe("knapp"); // 8,33 €
  });

  it("Entscheidungsregeln", () => {
    const o = (n: number, gross = 2990) => Array.from({ length: n }, () => ({ quantity: 1, grossCents: gross, refundCents: 0 }));
    expect(verdictFor(eco, totalsFor(eco, [], 0), 15000).key).toBe("not_started");
    expect(verdictFor(eco, totalsFor(eco, [], 1000), 15000).key).toBe("testing");
    // mehr als doppelter Break-even-CPA ohne Bestellung
    expect(verdictFor(eco, totalsFor(eco, [], 2100), 15000).key).toBe("stop");
    // Budget verbraucht, ROAS 4,5 (Break-even 3,0, mit Reserve 3,9), 6 Bestellungen
    expect(verdictFor(eco, totalsFor(eco, o(6), 4000), 4000).key).toBe("scale");
    // ROAS 3,6: über Break-even, aber ohne 30 Prozent Reserve
    expect(verdictFor(eco, totalsFor(eco, o(6), 5000), 5000).key).toBe("borderline");
    // gleiche Lage, aber nur 3 Bestellungen: nicht skalieren
    expect(verdictFor(eco, totalsFor(eco, o(3), 2000), 2000).key).toBe("borderline");
    // Budget verbraucht, ROAS unter Break-even
    expect(verdictFor(eco, totalsFor(eco, o(2), 15000), 15000).key).toBe("stop");
  });

  it("Summen berücksichtigen Erstattungen und Gebühren", () => {
    const t = totalsFor(eco, [{ quantity: 1, grossCents: 2990, refundCents: 2990 }, { quantity: 1, grossCents: 2990, refundCents: 0 }], 1000);
    expect(t.netRevenueCents).toBe(Math.round(2990 / 1.19));
    expect(t.costGoodsCents).toBe(2 * 1150);
    expect(t.profitCents).toBe(t.profitBeforeAdsCents - 1000);
    expect(dailyCapCents(15000, 7)).toBe(2142);
  });
});

describe("CSV-Lesen", () => {
  it("erkennt Trennzeichen, Anführungszeichen und Zahlenformate", () => {
    expect(parseCsv('a;b\n"x;y";2').at(1)).toEqual(["x;y", "2"]);
    expect(parseMoneyToCents("1.234,56 €")).toBe(123456);
    expect(parseMoneyToCents("12.50")).toBe(1250);
    expect(parseMoneyToCents("EUR 9,9")).toBe(990);
    expect(parseMoneyToCents("abc")).toBeNull();
    expect(parseDay("2026-12-30 14:22:10 +0100")).toBe("2026-12-30");
    expect(parseDay("30.12.2026")).toBe("2026-12-30");
    expect(parseDay("31.02.2026")).toBeNull();
  });
});

describe("Produkte, Import, Mandanten", () => {
  it("legt Produkt an, erfasst Ausgaben und Bestellungen und bewertet", async () => {
    const t = await makeTenant();
    const id = await saveProduct(t.ctx, input());
    await setProductStatus(t.ctx, id, "testing");
    await addSpend(t.ctx, id, "2026-12-01", "20,00", "40");
    await addSpend(t.ctx, id, "2026-12-01", "25,00"); // gleicher Tag überschreibt
    await addOrder(t.ctx, id, { externalId: "#1001", day: "2026-12-01", quantity: "1", gross: "29,90" });
    await expect(addOrder(t.ctx, id, { externalId: "#1001", day: "2026-12-01", quantity: "1", gross: "29,90" })).rejects.toThrow();
    const r = await productReport(t.ctx, (await getProductDetail(t.ctx, id))!.report.product);
    expect(r.totals.spendCents).toBe(2500);
    expect(r.totals.orders).toBe(1);
    expect(r.verdict.key).toBe("testing");
    expect((await testingVerdicts(t.ctx)).length).toBe(1);
  });

  it("importiert einen Shopify-Export (mehrere Positionen pro Bestellung) und Meta-Ausgaben", async () => {
    const t = await makeTenant();
    const id = await saveProduct(t.ctx, input());
    const orders = 'Name,Created at,Lineitem quantity,Lineitem name,Total,Refunded Amount\n#1001,2026-12-02 10:00:00 +0100,1,Gerät,"29,90","0,00"\n#1001,,1,Zubehör,,\n#1002,2026-12-03 11:00:00 +0100,2,Gerät,"59,80","29,90"\n';
    const r1 = await importOrdersCsv(t.ctx, id, orders);
    expect(r1.imported).toBe(2);
    const again = await importOrdersCsv(t.ctx, id, orders);
    expect(again.imported).toBe(0); // idempotent
    const spend = "Tag;Ausgegebener Betrag (EUR);Link-Klicks\n2026-12-02;18,40;31\n2026-12-03;22,10;35\nkaputt;x;y\n";
    const r2 = await importSpendCsv(t.ctx, id, spend);
    expect(r2.imported).toBe(2);
    expect(r2.skipped).toBe(1);
    const rep = await productReport(t.ctx, (await getProductDetail(t.ctx, id))!.report.product);
    expect(rep.totals.spendCents).toBe(4050);
    expect(rep.totals.refundCents).toBe(2990);
    await expect(importSpendCsv(t.ctx, id, "foo;bar\n1;2")).rejects.toThrow();
  });

  it("trennt Mandanten und Rechte", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    const id = await saveProduct(a.ctx, input());
    await expect(addSpend(b.ctx, id, "2026-12-01", "5")).rejects.toThrow(); // fremdes Produkt
    expect(await getProductDetail(b.ctx, id)).toBeNull();
    expect((await listProductReports(b.ctx)).length).toBe(0);
    await expect(saveProduct({ ...a.ctx, role: "viewer" }, input())).rejects.toThrow();
    await expect(saveProduct(a.ctx, input({ sellPrice: "0" }))).rejects.toThrow();
    await expect(saveProduct(a.ctx, input({ feePct: "abc" }))).rejects.toThrow();
  });
});

import { eq } from "drizzle-orm";
import { db, schema } from "./helpers";
import { saveAutomation, testAutomation, runDetail } from "@/server/automations/engine";
import { processJobs } from "@/server/jobs";
import { TEMPLATES } from "@/server/automations/templates";

describe("Automation Produkt-Check", () => {
  it("meldet Empfehlung und fehlende Ausgaben, ohne Produkte im Test bleibt sie still", async () => {
    const t = await makeTenant();
    const tpl = TEMPLATES.find((x) => x.key === "product_test_daily")!;
    const a = await saveAutomation(t.ctx, { name: tpl.name, triggerType: tpl.trigger, triggerConfig: tpl.triggerConfig, steps: tpl.steps, templateKey: tpl.key });
    const id = await saveProduct(t.ctx, input());
    await setProductStatus(t.ctx, id, "testing");
    await addSpend(t.ctx, id, "2020-01-01", "21,00");
    const runId = await testAutomation(t.ctx, a.id);
    await processJobs(20);
    const d = await runDetail(t.ctx, runId);
    expect(JSON.stringify(d)).toContain("Produkt-Tests: Tagesüberblick");
    expect(JSON.stringify(d)).toContain("Stoppen");
    expect(JSON.stringify(d)).toContain("fehlen Werbeausgaben");
    // Testlauf schreibt keine Benachrichtigung
    const n = await db.select().from(schema.notifications).where(eq(schema.notifications.workspaceId, t.ctx.workspaceId));
    expect(n.length).toBe(0);
  });
});
