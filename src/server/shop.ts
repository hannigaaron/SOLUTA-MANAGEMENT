import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { findCol, parseCsv, parseDay, parseMoneyToCents } from "@/lib/csv";
import { z } from "zod";
import { generateStructured } from "@/server/ai/command";
import { productCheck, START_STEPS, type CheckAnswers } from "@/lib/shop-content";
import { berlinDay, weeklyTasks, type PlanProduct } from "@/lib/shop-plan";
import { saveProfile, getWorkspace } from "@/server/workspace";
import { netOf, breakEvenCpaCents, breakEvenRoas, dailyCapCents, preCheck, totalsFor, unitContributionCents, verdictFor, type ProductEconomics } from "@/lib/shop-math";

type Row = typeof schema.shopProducts.$inferSelect;

export const toEconomics = (p: Row): ProductEconomics => ({
  sellPriceCents: p.sellPriceCents, vatPct: Number(p.vatPct), cogsCents: p.cogsCents, shippingCostCents: p.shippingCostCents,
  feePct: Number(p.feePct), feeFixedCents: p.feeFixedCents, returnRatePct: Number(p.returnRatePct),
});

export const STATUS_LABEL: Record<string, string> = { idea: "Idee", testing: "Im Test", scaling: "Wird skaliert", stopped: "Gestoppt" };

function num(raw: string, label: string, opts: { min?: number; max?: number; optional?: boolean } = {}): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") { if (opts.optional) return null; throw new UserError(`Bitte fülle "${label}" aus.`); }
  const n = Number(t);
  if (!Number.isFinite(n)) throw new UserError(`"${label}" muss eine Zahl sein.`);
  if (opts.min !== undefined && n < opts.min) throw new UserError(`"${label}" darf nicht kleiner als ${opts.min} sein.`);
  if (opts.max !== undefined && n > opts.max) throw new UserError(`"${label}" darf nicht größer als ${opts.max} sein.`);
  return n;
}
const euroToCents = (raw: string, label: string, optional = false) => {
  const c = raw.trim() === "" && optional ? null : parseMoneyToCents(raw);
  if (c === null && !optional) throw new UserError(`"${label}" muss ein Betrag in Euro sein, zum Beispiel 12,90.`);
  if (c !== null && c < 0) throw new UserError(`"${label}" darf nicht negativ sein.`);
  return c;
};

export type ProductInput = {
  id?: string; name: string; supplierUrl?: string; notes?: string; shopifyRef?: string; metaRef?: string;
  sellPrice: string; vatPct: string; cogs: string; shippingCost: string; feePct: string; feeFixed: string; returnRatePct: string;
  assumedCpc?: string; assumedCvrPct?: string; testBudget: string; testDays: string;
};

export async function saveProduct(ctx: Ctx, i: ProductInput) {
  assertCan(ctx.role, "shop:write");
  const name = i.name.trim();
  if (!name) throw new UserError("Bitte gib dem Produkt einen Namen.");
  const values = {
    name: name.slice(0, 200),
    supplierUrl: i.supplierUrl?.trim().slice(0, 500) || null,
    notes: i.notes?.trim().slice(0, 4000) || null,
    shopifyRef: i.shopifyRef?.trim().slice(0, 200) || null,
    metaRef: i.metaRef?.trim().slice(0, 200) || null,
    sellPriceCents: euroToCents(i.sellPrice, "Verkaufspreis (brutto)")!,
    vatPct: String(num(i.vatPct, "Umsatzsteuer in Prozent", { min: 0, max: 30 })),
    cogsCents: euroToCents(i.cogs, "Einkaufspreis")!,
    shippingCostCents: euroToCents(i.shippingCost || "0", "Versandkosten")!,
    feePct: String(num(i.feePct, "Zahlungsgebühr in Prozent", { min: 0, max: 15 })),
    feeFixedCents: euroToCents(i.feeFixed || "0", "Zahlungsgebühr fix")!,
    returnRatePct: String(num(i.returnRatePct, "Retourenquote in Prozent", { min: 0, max: 90 })),
    assumedCpcCents: euroToCents(i.assumedCpc ?? "", "Erwarteter Klickpreis", true),
    assumedCvrPct: num(i.assumedCvrPct ?? "", "Erwartete Conversion", { min: 0, max: 100, optional: true })?.toString() ?? null,
    testBudgetCents: euroToCents(i.testBudget, "Testbudget")!,
    testDays: Math.round(num(i.testDays, "Testdauer in Tagen", { min: 1, max: 60 })!),
  };
  if (values.sellPriceCents <= 0) throw new UserError("Der Verkaufspreis muss größer als 0 sein.");
  if (i.id) {
    const res = await db.update(schema.shopProducts).set(values).where(and(eq(schema.shopProducts.id, i.id), eq(schema.shopProducts.workspaceId, ctx.workspaceId))).returning({ id: schema.shopProducts.id });
    if (!res[0]) throw new UserError("Produkt nicht gefunden.");
    return i.id;
  }
  const [row] = await db.insert(schema.shopProducts).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: schema.shopProducts.id });
  await audit(ctx.workspaceId, ctx.actor, "shop.product_created", "shop_product", row.id);
  return row.id;
}

export async function setProductStatus(ctx: Ctx, id: string, status: string) {
  assertCan(ctx.role, "shop:write");
  if (!STATUS_LABEL[status]) throw new UserError("Ungültiger Status.");
  const set: Partial<typeof schema.shopProducts.$inferInsert> = { status };
  if (status === "testing") set.startedAt = new Date();
  await db.update(schema.shopProducts).set(set).where(and(eq(schema.shopProducts.id, id), eq(schema.shopProducts.workspaceId, ctx.workspaceId)));
}

export async function deleteProduct(ctx: Ctx, id: string) {
  assertCan(ctx.role, "shop:write");
  await db.delete(schema.shopProducts).where(and(eq(schema.shopProducts.id, id), eq(schema.shopProducts.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "shop.product_deleted", "shop_product", id);
}

async function getRow(ctx: Ctx, id: string) {
  const [p] = await db.select().from(schema.shopProducts).where(and(eq(schema.shopProducts.id, id), eq(schema.shopProducts.workspaceId, ctx.workspaceId))).limit(1);
  return p ?? null;
}

export async function productReport(ctx: Ctx, p: Row) {
  const eco = toEconomics(p);
  const orders = await db.select().from(schema.shopOrders).where(and(eq(schema.shopOrders.productId, p.id), eq(schema.shopOrders.workspaceId, ctx.workspaceId)));
  const [sp] = await db.select({ s: sql<number>`coalesce(sum(${schema.shopAdSpend.spendCents}),0)::int` }).from(schema.shopAdSpend).where(and(eq(schema.shopAdSpend.productId, p.id), eq(schema.shopAdSpend.workspaceId, ctx.workspaceId)));
  const totals = totalsFor(eco, orders, sp.s);
  return {
    product: p,
    unitContributionCents: unitContributionCents(eco),
    breakEvenCpaCents: breakEvenCpaCents(eco),
    breakEvenRoas: breakEvenRoas(eco),
    dailyCapCents: dailyCapCents(p.testBudgetCents, p.testDays),
    check: productCheck(p.checks as CheckAnswers, { sellNetCents: netOf(p.sellPriceCents, Number(p.vatPct)), cogsCents: p.cogsCents, unitContributionCents: unitContributionCents(eco) }),
    pre: preCheck(eco, p.assumedCpcCents, p.assumedCvrPct === null ? null : Number(p.assumedCvrPct)),
    totals,
    verdict: verdictFor(eco, totals, p.testBudgetCents),
  };
}

export async function listProductReports(ctx: Ctx) {
  const rows = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.workspaceId, ctx.workspaceId)).orderBy(desc(schema.shopProducts.createdAt));
  return Promise.all(rows.map((p) => productReport(ctx, p)));
}

export async function getProductDetail(ctx: Ctx, id: string) {
  const p = await getRow(ctx, id);
  if (!p) return null;
  const [report, spend, orders] = await Promise.all([
    productReport(ctx, p),
    db.select().from(schema.shopAdSpend).where(and(eq(schema.shopAdSpend.productId, id), eq(schema.shopAdSpend.workspaceId, ctx.workspaceId))).orderBy(desc(schema.shopAdSpend.day)).limit(60),
    db.select().from(schema.shopOrders).where(and(eq(schema.shopOrders.productId, id), eq(schema.shopOrders.workspaceId, ctx.workspaceId))).orderBy(desc(schema.shopOrders.orderedAt), asc(schema.shopOrders.externalId)).limit(100),
  ]);
  return { report, spend, orders };
}

export async function addSpend(ctx: Ctx, productId: string, dayRaw: string, amountRaw: string, clicksRaw = "") {
  assertCan(ctx.role, "shop:write");
  if (!(await getRow(ctx, productId))) throw new UserError("Produkt nicht gefunden.");
  const day = parseDay(dayRaw);
  const cents = euroToCents(amountRaw, "Betrag");
  if (!day) throw new UserError("Bitte gib ein gültiges Datum an.");
  const clicks = clicksRaw.trim() ? Math.round(num(clicksRaw, "Klicks", { min: 0 })!) : null;
  await db.insert(schema.shopAdSpend).values({ workspaceId: ctx.workspaceId, productId, day, spendCents: cents!, clicks }).onConflictDoUpdate({ target: [schema.shopAdSpend.productId, schema.shopAdSpend.day], set: { spendCents: cents!, clicks, source: "manual" } });
}

export async function addOrder(ctx: Ctx, productId: string, input: { externalId: string; day: string; quantity: string; gross: string; refund?: string }) {
  assertCan(ctx.role, "shop:write");
  if (!(await getRow(ctx, productId))) throw new UserError("Produkt nicht gefunden.");
  const day = parseDay(input.day);
  if (!day) throw new UserError("Bitte gib ein gültiges Datum an.");
  const gross = euroToCents(input.gross, "Bestellwert (brutto)")!;
  const refund = euroToCents(input.refund ?? "", "Erstattung", true) ?? 0;
  if (refund > gross) throw new UserError("Die Erstattung darf nicht höher als der Bestellwert sein.");
  const qty = Math.round(num(input.quantity || "1", "Menge", { min: 1, max: 1000 })!);
  const ext = input.externalId.trim() || `manuell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const ins = await db.insert(schema.shopOrders).values({ workspaceId: ctx.workspaceId, productId, externalId: ext, orderedAt: day, quantity: qty, grossCents: gross, refundCents: refund }).onConflictDoNothing().returning({ id: schema.shopOrders.id });
  if (!ins[0]) throw new UserError("Diese Bestellnummer ist schon erfasst.");
}

export async function setRefund(ctx: Ctx, orderId: string, refundRaw: string) {
  assertCan(ctx.role, "shop:write");
  const [o] = await db.select().from(schema.shopOrders).where(and(eq(schema.shopOrders.id, orderId), eq(schema.shopOrders.workspaceId, ctx.workspaceId))).limit(1);
  if (!o) throw new UserError("Bestellung nicht gefunden.");
  const refund = euroToCents(refundRaw, "Erstattung")!;
  if (refund > o.grossCents) throw new UserError("Die Erstattung darf nicht höher als der Bestellwert sein.");
  await db.update(schema.shopOrders).set({ refundCents: refund }).where(eq(schema.shopOrders.id, orderId));
}

export type ImportResult = { imported: number; skipped: number; problems: string[] };

export async function importSpendCsv(ctx: Ctx, productId: string, text: string): Promise<ImportResult> {
  assertCan(ctx.role, "shop:write");
  if (!(await getRow(ctx, productId))) throw new UserError("Produkt nicht gefunden.");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new UserError("Die Tabelle braucht eine Kopfzeile und mindestens eine Datenzeile.");
  const h = rows[0];
  const cDay = findCol(h, ["day", "tag", "datum", "date", "reporting starts", "beginn der berichterstattung"]);
  const cSpend = findCol(h, ["amount spent", "ausgegebener betrag", "spend", "ausgaben", "betrag", "cost", "kosten"]);
  const cClicks = findCol(h, ["link clicks", "link-klicks", "clicks", "klicks"]);
  if (cDay < 0 || cSpend < 0) throw new UserError("Ich finde die Spalten für Datum und Betrag nicht.", "Erwartet werden Kopfzeilen wie Tag und Ausgegebener Betrag (Meta) oder Day und Amount spent.");
  const res: ImportResult = { imported: 0, skipped: 0, problems: [] };
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const day = parseDay(row[cDay] ?? "");
    const cents = parseMoneyToCents(row[cSpend] ?? "");
    if (!day || cents === null || cents < 0) { res.skipped++; if (res.problems.length < 5) res.problems.push(`Zeile ${r + 1}: Datum oder Betrag nicht lesbar.`); continue; }
    const clicks = cClicks >= 0 && row[cClicks] ? Math.round(Number(row[cClicks].replace(/[^\d]/g, "")) || 0) : null;
    await db.insert(schema.shopAdSpend).values({ workspaceId: ctx.workspaceId, productId, day, spendCents: cents, clicks, source: "csv" }).onConflictDoUpdate({ target: [schema.shopAdSpend.productId, schema.shopAdSpend.day], set: { spendCents: cents, clicks, source: "csv" } });
    res.imported++;
  }
  return res;
}

/** Bestellungen einlesen, zum Beispiel aus dem Shopify-Export (englische Kopfzeilen) oder einer eigenen Tabelle. */
export async function importOrdersCsv(ctx: Ctx, productId: string, text: string): Promise<ImportResult> {
  assertCan(ctx.role, "shop:write");
  if (!(await getRow(ctx, productId))) throw new UserError("Produkt nicht gefunden.");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new UserError("Die Tabelle braucht eine Kopfzeile und mindestens eine Datenzeile.");
  const h = rows[0];
  const cId = findCol(h, ["name", "bestellnummer", "bestellung", "order", "id"]);
  const cDay = findCol(h, ["created at", "bestelldatum", "datum", "date"]);
  const cGross = findCol(h, ["total", "brutto", "gesamt", "summe"]);
  const cQty = findCol(h, ["lineitem quantity", "menge", "quantity", "anzahl"]);
  const cRefund = findCol(h, ["refunded amount", "erstattung", "erstattet", "refund"]);
  if (cId < 0 || cDay < 0 || cGross < 0) throw new UserError("Ich finde die Spalten für Bestellnummer, Datum und Gesamtbetrag nicht.", "Erwartet werden zum Beispiel Name, Created at und Total (Shopify-Export) oder Bestellnummer, Datum und Brutto.");
  const res: ImportResult = { imported: 0, skipped: 0, problems: [] };
  const seen = new Set<string>();
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const ext = (row[cId] ?? "").trim();
    const gross = parseMoneyToCents(row[cGross] ?? "");
    const day = parseDay(row[cDay] ?? "");
    // Shopify schreibt weitere Positionen einer Bestellung in Folgezeilen ohne Betrag.
    if (!ext || (gross === null && seen.has(ext))) { res.skipped++; continue; }
    if (gross === null || !day) { res.skipped++; if (res.problems.length < 5) res.problems.push(`Zeile ${r + 1}: Datum oder Betrag nicht lesbar.`); continue; }
    seen.add(ext);
    const refund = cRefund >= 0 ? Math.min(gross, parseMoneyToCents(row[cRefund] ?? "") ?? 0) : 0;
    const qty = cQty >= 0 ? Math.max(1, Math.round(Number((row[cQty] ?? "1").replace(/[^\d]/g, "")) || 1)) : 1;
    const ins = await db.insert(schema.shopOrders).values({ workspaceId: ctx.workspaceId, productId, externalId: ext, orderedAt: day, quantity: qty, grossCents: gross, refundCents: refund, source: "csv", fulfillment: day >= berlinDay(-14) ? "new" : "delivered" }).onConflictDoNothing().returning({ id: schema.shopOrders.id });
    if (ins[0]) res.imported++; else res.skipped++;
  }
  return res;
}

/** Für die tägliche Automation: Bewertung aller Produkte im Test. */
export async function testingVerdicts(ctx: Ctx) {
  const rows = await db.select().from(schema.shopProducts).where(and(eq(schema.shopProducts.workspaceId, ctx.workspaceId), eq(schema.shopProducts.status, "testing")));
  const out = [];
  for (const p of rows) {
    const r = await productReport(ctx, p);
    out.push({ id: p.id, name: p.name, verdict: r.verdict, totals: r.totals, breakEvenRoas: r.breakEvenRoas });
  }
  return out;
}

export async function saveCheck(ctx: Ctx, id: string, answers: Record<string, string>) {
  assertCan(ctx.role, "shop:write");
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers)) if (v === "ja" || v === "nein") clean[k] = v;
  const res = await db.update(schema.shopProducts).set({ checks: clean }).where(and(eq(schema.shopProducts.id, id), eq(schema.shopProducts.workspaceId, ctx.workspaceId))).returning({ id: schema.shopProducts.id });
  if (!res[0]) throw new UserError("Produkt nicht gefunden.");
}

const copySchema = z.object({
  description: z.string().describe("Produktbeschreibung für die Produktseite, 80 bis 150 Wörter, ohne Übertreibung"),
  hooks: z.array(z.string()).min(3).max(6).describe("Kurze Einstiegssätze für die ersten 3 Sekunden eines Videos"),
  adTexts: z.array(z.string()).min(2).max(4).describe("Anzeigentexte mit 2 bis 4 Sätzen"),
  faq: z.array(z.object({ q: z.string(), a: z.string() })).min(3).max(6),
});

/** Entwürfe für Produktseite und Anzeigen. Die Regeln stehen im Auftrag an die KI und müssen trotzdem von Menschen geprüft werden. */
export async function generateCopy(ctx: Ctx, id: string) {
  assertCan(ctx.role, "shop:write");
  const p = await getRow(ctx, id);
  if (!p) throw new UserError("Produkt nicht gefunden.");
  const eur = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const out = await generateStructured(ctx, {
    instruction: `Schreibe Textentwürfe für einen deutschen Onlineshop (Dropshipping).
Produkt: ${p.name}
Verkaufspreis: ${eur(p.sellPriceCents)} Euro
Notizen des Shop-Betreibers: ${p.notes ?? "keine"}
Regeln: Schreibe nur Eigenschaften, die aus Name und Notizen hervorgehen. Erfinde keine Zahlen, Tests, Siegel, Bewertungen, Kundenzitate oder Herkunftsangaben. Mache keine Heilversprechen und keine Gesundheitsaussagen. Erfinde keine Verknappung wie "nur noch 3 Stück" und keine falschen Rabatte. Schreibe einfach und konkret, ohne Gedankenstriche. In die FAQ kommen nur Antworten, die du sicher geben kannst. Unsichere Punkte beantwortest du mit "[Bitte beim Lieferanten prüfen]".`,
    schema: copySchema, toolName: "save_copy", toolDescription: "Speichert die Textentwürfe", maxTokens: 3000,
  });
  await db.update(schema.shopProducts).set({ copy: out }).where(and(eq(schema.shopProducts.id, id), eq(schema.shopProducts.workspaceId, ctx.workspaceId)));
  return out;
}

const STEP_KEYS = START_STEPS.map((s) => s.key);

export async function doneSteps(ctx: Ctx): Promise<string[]> {
  const ws = await getWorkspace(ctx);
  const raw = String((ws.profile as Record<string, unknown>).shopSteps ?? "");
  return raw.split(",").filter((k) => STEP_KEYS.includes(k));
}

export async function setStepDone(ctx: Ctx, key: string, done: boolean) {
  if (!STEP_KEYS.includes(key)) throw new UserError("Unbekannter Schritt.");
  const cur = new Set(await doneSteps(ctx));
  if (done) cur.add(key); else cur.delete(key);
  await saveProfile(ctx, { profile: { shopSteps: [...cur].join(",") } });
}

export async function isSimpleMode(ctx: Ctx) {
  const ws = await getWorkspace(ctx);
  return String((ws.profile as Record<string, unknown>).shopMode ?? "") === "1";
}

export async function setSimpleMode(ctx: Ctx, on: boolean) {
  await saveProfile(ctx, { profile: { shopMode: on ? "1" : "0" } });
}

/** Alles, was das Cockpit braucht: Produkte mit Kennzahlen und die Aufgaben dieser Woche. */
export async function shopOverview(ctx: Ctx, today = berlinDay()) {
  const reports = await listProductReports(ctx);
  const days = await db.select({
    id: schema.shopProducts.id,
    lastSpend: sql<string | null>`(select max(day)::text from shop_ad_spend s where s.product_id = shop_products.id)`,
    lastOrder: sql<string | null>`(select max(ordered_at)::text from shop_orders o where o.product_id = shop_products.id)`,
  }).from(schema.shopProducts).where(eq(schema.shopProducts.workspaceId, ctx.workspaceId));
  const byId = new Map(days.map((d) => [d.id, d]));
  const plan: PlanProduct[] = reports.map((r) => ({
    id: r.product.id, name: r.product.name, status: r.product.status as PlanProduct["status"], verdict: r.verdict.key, check: r.check.verdict,
    lastSpendDay: byId.get(r.product.id)?.lastSpend ?? null, lastOrderDay: byId.get(r.product.id)?.lastOrder ?? null,
    spendCents: r.totals.spendCents, testBudgetCents: r.product.testBudgetCents,
  }));
  const done = await doneSteps(ctx);
  const { opsState } = await import("@/server/shop-ops");
  const ops = await opsState(ctx, today);
  return { reports, plan, stepsDone: done, ops, tasks: weeklyTasks(plan, STEP_KEYS.length - done.length, today, ops) };
}

/** Zahlen der letzten 7 Tage je Produkt im Test oder in der Skalierung. */
export async function weekReport(ctx: Ctx, today = berlinDay()) {
  const from = berlinDay(-7, new Date(`${today}T12:00:00Z`));
  const rows = await db.select().from(schema.shopProducts).where(and(eq(schema.shopProducts.workspaceId, ctx.workspaceId), sql`${schema.shopProducts.status} in ('testing','scaling')`));
  const out = [];
  for (const p of rows) {
    const orders = await db.select().from(schema.shopOrders).where(and(eq(schema.shopOrders.productId, p.id), eq(schema.shopOrders.workspaceId, ctx.workspaceId), sql`${schema.shopOrders.orderedAt} >= ${from}`));
    const [sp] = await db.select({ s: sql<number>`coalesce(sum(${schema.shopAdSpend.spendCents}),0)::int` }).from(schema.shopAdSpend).where(and(eq(schema.shopAdSpend.productId, p.id), eq(schema.shopAdSpend.workspaceId, ctx.workspaceId), sql`${schema.shopAdSpend.day} >= ${from}`));
    out.push({ id: p.id, name: p.name, totals: totalsFor(toEconomics(p), orders, sp.s) });
  }
  return out;
}

const SHOP_AUTOMATIONS = ["product_test_daily", "shop_week_report"];
/** Automation und die Verbindung, die sie braucht. */
const SYNC_AUTOMATIONS: Record<string, string> = { shopify_sync: "shopify", meta_sync: "meta_ads" };

/** Nach dem Trennen pausieren, sonst läuft der tägliche Abgleich ins Leere. */
export async function pauseSyncAutomation(ctx: Ctx, key: "shopify_sync" | "meta_sync") {
  const { setAutomationStatus } = await import("@/server/automations/engine");
  const rows = await db.select().from(schema.automations).where(and(eq(schema.automations.workspaceId, ctx.workspaceId), eq(schema.automations.templateKey, key), eq(schema.automations.status, "active")));
  for (const a of rows) await setAutomationStatus(ctx, a.id, "paused");
}

export async function shopAutomationsOn(ctx: Ctx): Promise<boolean> {
  const rows = await db.select({ k: schema.automations.templateKey, s: schema.automations.status }).from(schema.automations).where(eq(schema.automations.workspaceId, ctx.workspaceId));
  return SHOP_AUTOMATIONS.every((k) => rows.some((r) => r.k === k && r.s === "active"));
}

/** Legt die beiden Shop-Automationen an und aktiviert sie. Vorhandene werden nicht doppelt angelegt. */
export async function enableShopAutomations(ctx: Ctx) {
  assertCan(ctx.role, "automations:write");
  const { TEMPLATES } = await import("@/server/automations/templates");
  const { saveAutomation, setAutomationStatus } = await import("@/server/automations/engine");
  const rows = await db.select().from(schema.automations).where(eq(schema.automations.workspaceId, ctx.workspaceId));
  const conns = (await db.select({ p: schema.integrations.provider }).from(schema.integrations).where(eq(schema.integrations.workspaceId, ctx.workspaceId))).map((r) => r.p);
  for (const key of [...SHOP_AUTOMATIONS, ...Object.keys(SYNC_AUTOMATIONS).filter((k) => conns.includes(SYNC_AUTOMATIONS[k]))]) {
    const t = TEMPLATES.find((x) => x.key === key)!;
    let a = rows.find((r) => r.templateKey === key);
    if (!a) a = await saveAutomation(ctx, { name: t.name, description: t.description, triggerType: t.trigger, triggerConfig: t.triggerConfig, steps: t.steps, templateKey: key });
    if (a.status !== "active") await setAutomationStatus(ctx, a.id, "active");
  }
}
