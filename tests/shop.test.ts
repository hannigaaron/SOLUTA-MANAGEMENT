import { describe, it, expect, afterEach } from "vitest";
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

import { weeklyTasks, berlinDay, totalMinutes, type PlanProduct } from "@/lib/shop-plan";
import { productCheck, CHECK_QUESTIONS, START_STEPS } from "@/lib/shop-content";
import { saveCheck, generateCopy, shopOverview, enableShopAutomations, shopAutomationsOn, setStepDone, doneSteps, weekReport, setSimpleMode, isSimpleMode } from "@/server/shop";
import { setLlmClientForTests, type LlmClient } from "@/server/ai/client";

afterEach(() => setLlmClientForTests(null));

const prod = (o: Partial<PlanProduct> = {}): PlanProduct => ({ id: "p1", name: "Gerät", status: "idea", verdict: "not_started", check: "offen", lastSpendDay: null, lastOrderDay: null, spendCents: 0, testBudgetCents: 15000, ...o });

describe("Wochenaufgaben", () => {
  it("ohne Produkt: erstes Produkt anlegen, danach Anleitung", () => {
    const t = weeklyTasks([], 6, "2026-12-10");
    expect(t[0].key).toBe("first");
    expect(t.map((x) => x.key)).toContain("steps");
  });
  it("Idee durchläuft Check, Start, dann fehlende Ausgaben und Stopp", () => {
    expect(weeklyTasks([prod()], 0, "2026-12-10").map((x) => x.key)).toEqual(["check:p1"]);
    expect(weeklyTasks([prod({ check: "testen" })], 0, "2026-12-10")[0].key).toBe("start:p1");
    const keys = weeklyTasks([prod({ status: "testing", check: "testen", verdict: "stop", lastSpendDay: "2026-12-05", lastOrderDay: "2026-12-05" })], 0, "2026-12-10").map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["spend:p1", "orders:p1", "stop:p1"]));
    expect(keys[0] === "spend:p1" || keys[0] === "stop:p1").toBe(true); // Priorität 1 zuerst
  });
  it("aktuelle Daten erzeugen keine Erinnerung, Skalieren wird vorgeschlagen", () => {
    const t = weeklyTasks([prod({ status: "testing", verdict: "scale", lastSpendDay: "2026-12-09", lastOrderDay: "2026-12-09" })], 0, "2026-12-10");
    expect(t.map((x) => x.key)).toEqual(["scale:p1"]);
    expect(totalMinutes(t)).toBe(15);
  });
  it("Berlin-Tag", () => { expect(berlinDay(-1, new Date("2026-12-10T12:00:00Z"))).toBe("2026-12-09"); });
});

describe("Produkt-Check", () => {
  const good = Object.fromEntries(CHECK_QUESTIONS.map((q) => [q.key, "ja" as const]));
  const nums = { sellNetCents: 2513, cogsCents: 800, unitContributionCents: 1500 };
  it("besteht bei allen Ja und guten Zahlen", () => { expect(productCheck(good, nums).verdict).toBe("testen"); });
  it("rechtliches Nein ist ein Ausschluss", () => { expect(productCheck({ ...good, legal: "nein" }, nums).verdict).toBe("nicht_testen"); });
  it("zu wenig Marge drückt das Ergebnis und nennt den Grund", () => {
    const r = productCheck({ ...good, video: "nein", light: "nein" }, { sellNetCents: 1500, cogsCents: 800, unitContributionCents: 400 });
    expect(r.verdict).toBe("ueberdenken");
    expect(r.reasons.join(" ")).toContain("3-Fache");
    expect(productCheck(good, { ...nums, unitContributionCents: 0 }).verdict).toBe("nicht_testen");
  });
  it("offen, solange Fragen fehlen", () => { expect(productCheck({}, nums).verdict).toBe("offen"); });
});

describe("Shop-System", () => {
  it("Check speichern, Überblick, Schritte, einfacher Modus", async () => {
    const t = await makeTenant();
    const id = await saveProduct(t.ctx, input());
    const good = Object.fromEntries(CHECK_QUESTIONS.map((q) => [q.key, "ja"]));
    await saveCheck(t.ctx, id, { ...good, kaputt: "vielleicht" });
    const ov = await shopOverview(t.ctx, "2026-12-10");
    expect(ov.plan[0].check).toBe("testen");
    expect(ov.tasks.map((x) => x.key)).toContain(`start:${id}`);
    await setProductStatus(t.ctx, id, "testing");
    await addSpend(t.ctx, id, "2026-12-09", "12,00");
    await addOrder(t.ctx, id, { externalId: "Z1", day: "2026-12-08", quantity: "1", gross: "29,90" });
    const ov2 = await shopOverview(t.ctx, "2026-12-10");
    expect(ov2.plan[0].lastSpendDay).toBe("2026-12-09");
    expect(ov2.plan[0].lastOrderDay).toBe("2026-12-08");
    expect(ov2.tasks.map((x) => x.key)).not.toContain(`spend:${id}`);
    await setStepDone(t.ctx, "legal", true);
    await setStepDone(t.ctx, "shop", true);
    await setStepDone(t.ctx, "legal", false);
    expect(await doneSteps(t.ctx)).toEqual(["shop"]);
    await expect(setStepDone(t.ctx, "unbekannt", true)).rejects.toThrow();
    expect(await isSimpleMode(t.ctx)).toBe(false);
    await setSimpleMode(t.ctx, true);
    expect(await isSimpleMode(t.ctx)).toBe(true);
    expect(START_STEPS.length).toBe(6);
  });

  it("Automatik einschalten ist wiederholbar und legt je Vorlage genau eine an", async () => {
    const t = await makeTenant();
    expect(await shopAutomationsOn(t.ctx)).toBe(false);
    await enableShopAutomations(t.ctx);
    await enableShopAutomations(t.ctx);
    expect(await shopAutomationsOn(t.ctx)).toBe(true);
    const rows = await db.select().from(schema.automations).where(eq(schema.automations.workspaceId, t.ctx.workspaceId));
    expect(rows.length).toBe(2);
  });

  it("Wochenbericht zählt nur die letzten 7 Tage", async () => {
    const t = await makeTenant();
    const id = await saveProduct(t.ctx, input());
    await setProductStatus(t.ctx, id, "testing");
    await addSpend(t.ctx, id, "2026-12-09", "10,00");
    await addSpend(t.ctx, id, "2026-11-01", "99,00");
    await addOrder(t.ctx, id, { externalId: "A", day: "2026-12-09", quantity: "1", gross: "29,90" });
    await addOrder(t.ctx, id, { externalId: "B", day: "2026-11-01", quantity: "1", gross: "29,90" });
    const r = await weekReport(t.ctx, "2026-12-10");
    expect(r[0].totals.spendCents).toBe(1000);
    expect(r[0].totals.orders).toBe(1);
  });

  it("KI-Texte: speichert validierte Entwürfe und gibt die Regeln an das Modell weiter", async () => {
    const t = await makeTenant();
    const id = await saveProduct(t.ctx, input({ notes: "Wärmefunktion, USB" }));
    let seen = "";
    const llm: LlmClient = { async create(req) { seen = String(req.messages[0].content); return { content: [{ type: "tool_use", id: "x", name: "save_copy", input: { description: "Beschreibung", hooks: ["a", "b", "c"], adTexts: ["t1", "t2"], faq: [{ q: "1", a: "1" }, { q: "2", a: "2" }, { q: "3", a: "3" }] } }], stopReason: "tool_use", usage: { input: 500, output: 300 } }; } };
    setLlmClientForTests(llm);
    await generateCopy(t.ctx, id);
    expect(seen).toContain("Erfinde keine Zahlen");
    expect(seen).toContain("Wärmefunktion");
    const d = await getProductDetail(t.ctx, id);
    expect(d!.report.product.copy!.hooks.length).toBe(3);
    const other = await makeTenant();
    await expect(generateCopy(other.ctx, id)).rejects.toThrow();
  });
});
