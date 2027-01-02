import { suggestReply } from "@/lib/shop-reply";
import { listIntegrations } from "@/server/integrations/store";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { parseDay, parseMoneyToCents } from "@/lib/csv";
import { berlinDay, daysBetween } from "@/lib/shop-plan";
import { monthStart, monthlyPnl, nextMonth, prevMonth, type FixedCost } from "@/lib/shop-finance";
import { FULFILL_LABEL, CREATIVE_STATUS, CREATIVE_KIND } from "@/lib/shop-labels";
import { toEconomics } from "@/server/shop";
import { getWorkspace, saveProfile } from "@/server/workspace";

const own = <T extends { workspaceId: unknown }>(t: T, ctx: Ctx) => eq(t.workspaceId as never, ctx.workspaceId);
const euro = (raw: string, label: string, optional = false) => {
  if (optional && raw.trim() === "") return null;
  const c = parseMoneyToCents(raw);
  if (c === null || c < 0) throw new UserError(`"${label}" muss ein Betrag in Euro sein, zum Beispiel 12,90.`);
  return c;
};

// ───── Lieferanten ─────
export async function listSuppliers(ctx: Ctx) {
  const rows = await db.select().from(schema.shopSuppliers).where(own(schema.shopSuppliers, ctx)).orderBy(asc(schema.shopSuppliers.name));
  const counts = await db.select({ id: schema.shopProducts.supplierId, n: sql<number>`count(*)::int` }).from(schema.shopProducts).where(eq(schema.shopProducts.workspaceId, ctx.workspaceId)).groupBy(schema.shopProducts.supplierId);
  const byId = new Map(counts.map((c) => [c.id, c.n]));
  return rows.map((s) => ({ ...s, products: byId.get(s.id) ?? 0 }));
}

export async function saveSupplier(ctx: Ctx, i: { id?: string; name: string; contact?: string; url?: string; leadTimeDays?: string; notes?: string }) {
  assertCan(ctx.role, "shop:write");
  const name = i.name.trim();
  if (!name) throw new UserError("Bitte gib dem Lieferanten einen Namen.");
  const lt = (i.leadTimeDays ?? "").trim();
  const days = lt === "" ? null : Math.round(Number(lt.replace(",", ".")));
  if (days !== null && (!Number.isFinite(days) || days < 0 || days > 120)) throw new UserError('"Lieferzeit in Tagen" muss eine Zahl zwischen 0 und 120 sein.');
  const v = { name: name.slice(0, 200), contact: i.contact?.trim().slice(0, 300) || null, url: i.url?.trim().slice(0, 500) || null, leadTimeDays: days, notes: i.notes?.trim().slice(0, 3000) || null };
  if (i.id) {
    const r = await db.update(schema.shopSuppliers).set(v).where(and(eq(schema.shopSuppliers.id, i.id), own(schema.shopSuppliers, ctx))).returning({ id: schema.shopSuppliers.id });
    if (!r[0]) throw new UserError("Lieferant nicht gefunden.");
    return i.id;
  }
  const [row] = await db.insert(schema.shopSuppliers).values({ workspaceId: ctx.workspaceId, ...v }).returning({ id: schema.shopSuppliers.id });
  return row.id;
}

export async function deleteSupplier(ctx: Ctx, id: string) {
  assertCan(ctx.role, "shop:write");
  await db.delete(schema.shopSuppliers).where(and(eq(schema.shopSuppliers.id, id), own(schema.shopSuppliers, ctx)));
  await audit(ctx.workspaceId, ctx.actor, "shop.supplier_deleted", "shop_supplier", id);
}

export async function setProductSupplier(ctx: Ctx, productId: string, supplierId: string | null) {
  assertCan(ctx.role, "shop:write");
  if (supplierId) {
    const [s] = await db.select({ id: schema.shopSuppliers.id }).from(schema.shopSuppliers).where(and(eq(schema.shopSuppliers.id, supplierId), own(schema.shopSuppliers, ctx))).limit(1);
    if (!s) throw new UserError("Lieferant nicht gefunden.");
  }
  const r = await db.update(schema.shopProducts).set({ supplierId }).where(and(eq(schema.shopProducts.id, productId), own(schema.shopProducts, ctx))).returning({ id: schema.shopProducts.id });
  if (!r[0]) throw new UserError("Produkt nicht gefunden.");
}

// ───── Bestellabwicklung ─────
export async function listFulfillment(ctx: Ctx, filter?: string, today = berlinDay(), limit = 200) {
  const rows = await db.select({
    o: schema.shopOrders, productName: schema.shopProducts.name, supplierName: schema.shopSuppliers.name, leadTime: schema.shopSuppliers.leadTimeDays,
  }).from(schema.shopOrders)
    .innerJoin(schema.shopProducts, eq(schema.shopProducts.id, schema.shopOrders.productId))
    .leftJoin(schema.shopSuppliers, eq(schema.shopSuppliers.id, schema.shopProducts.supplierId))
    .where(and(own(schema.shopOrders, ctx), filter && FULFILL_LABEL[filter] ? eq(schema.shopOrders.fulfillment, filter) : undefined))
    .orderBy(desc(schema.shopOrders.orderedAt), asc(schema.shopOrders.externalId)).limit(limit);
  return rows.map((r) => {
    const maxDays = r.leadTime ?? 14;
    const overdue = r.o.fulfillment === "shipped" && !!r.o.shippedOn && daysBetween(r.o.shippedOn, today) > maxDays;
    return { ...r.o, productName: r.productName, supplierName: r.supplierName, overdue, limitDays: maxDays };
  });
}

export async function fulfillmentCounts(ctx: Ctx, today = berlinDay()) {
  const all = await listFulfillment(ctx, undefined, today, 20_000);
  const c = { toOrder: 0, ordered: 0, shipped: 0, overdue: 0, problems: 0, delivered: 0 };
  for (const o of all) {
    if (o.fulfillment === "new" && o.refundCents < o.grossCents) c.toOrder++;
    else if (o.fulfillment === "ordered") c.ordered++;
    else if (o.fulfillment === "shipped") { c.shipped++; if (o.overdue) c.overdue++; }
    else if (o.fulfillment === "problem") c.problems++;
    else if (o.fulfillment === "delivered") c.delivered++;
  }
  return c;
}

export async function updateFulfillment(ctx: Ctx, orderId: string, i: { status: string; trackingNo?: string; supplierCost?: string }, today = berlinDay()) {
  assertCan(ctx.role, "shop:write");
  if (!FULFILL_LABEL[i.status]) throw new UserError("Ungültiger Status.");
  const [o] = await db.select().from(schema.shopOrders).where(and(eq(schema.shopOrders.id, orderId), own(schema.shopOrders, ctx))).limit(1);
  if (!o) throw new UserError("Bestellung nicht gefunden.");
  const set: Partial<typeof schema.shopOrders.$inferInsert> = { fulfillment: i.status };
  if (i.trackingNo !== undefined) set.trackingNo = i.trackingNo.trim().slice(0, 100) || null;
  if (i.supplierCost !== undefined) set.supplierCostCents = euro(i.supplierCost, "Kosten beim Lieferanten", true);
  if (["ordered", "shipped", "delivered"].includes(i.status) && !o.supplierOrderedOn) set.supplierOrderedOn = today;
  if (["shipped", "delivered"].includes(i.status) && !o.shippedOn) set.shippedOn = today;
  if (i.status === "delivered" && !o.deliveredOn) set.deliveredOn = today;
  await db.update(schema.shopOrders).set(set).where(eq(schema.shopOrders.id, orderId));
}

/** Alles, was beim Lieferanten zu bestellen ist, als fertiger Text je Lieferant. Voll erstattete Bestellungen fehlen hier bewusst. */
export async function supplierBatches(ctx: Ctx) {
  const open = (await listFulfillment(ctx, "new", berlinDay(), 20_000)).filter((o) => o.refundCents < o.grossCents);
  const by = new Map<string, typeof open>();
  for (const o of open) { const k = o.supplierName ?? ""; by.set(k, [...(by.get(k) ?? []), o]); }
  return [...by].map(([supplier, orders]) => {
    const qty = new Map<string, number>();
    for (const o of orders) qty.set(o.productName, (qty.get(o.productName) ?? 0) + o.quantity);
    const text = ["Hallo,", "", "bitte liefert folgende Bestellungen:", "", ...orders.map((o) => `${o.externalId}: ${o.quantity} x ${o.productName}`), "", "Gesamt:", ...[...qty].map(([n, q]) => `${q} x ${n}`), "", "Bitte schickt mir danach die Sendungsnummern je Bestellnummer.", "", "Vielen Dank"].join("\n");
    return { supplier: supplier || null, count: orders.length, ids: orders.map((o) => o.id), text };
  });
}

/** Setzt genau die übergebenen neuen Bestellungen auf "beim Lieferanten bestellt". Inzwischen geänderte bleiben unberührt. */
export async function markOrdered(ctx: Ctx, ids: string[], today = berlinDay()) {
  assertCan(ctx.role, "shop:write");
  if (ids.length === 0) throw new UserError("Es gibt nichts zu markieren.");
  const r = await db.update(schema.shopOrders).set({ fulfillment: "ordered", supplierOrderedOn: today })
    .where(and(own(schema.shopOrders, ctx), inArray(schema.shopOrders.id, ids), eq(schema.shopOrders.fulfillment, "new"))).returning({ id: schema.shopOrders.id });
  return r.length;
}

/** Ein Block mit Zeilen wie "#1001 LP123456789DE". Setzt Sendungsnummer und Status Unterwegs. */
export async function importTracking(ctx: Ctx, text: string, today = berlinDay()) {
  assertCan(ctx.role, "shop:write");
  const all = await listFulfillment(ctx, undefined, today, 20_000);
  const norm = (x: string) => x.replace(/^#/, "").split("/")[0].toLowerCase();
  const res = { updated: 0, problems: [] as string[] };
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^(\S+?)[\s,;:]+(.+)$/);
    const no = m?.[2].trim().replace(/\s+/g, "") ?? "";
    if (!m || !/\d/.test(no)) { res.problems.push(`"${line.slice(0, 60)}": Schreibe Bestellnummer, Leerzeichen, Sendungsnummer.`); continue; }
    const hits = all.filter((o) => norm(o.externalId) === norm(m[1]));
    if (hits.length === 0) { res.problems.push(`${m[1]}: Diese Bestellnummer kenne ich nicht.`); continue; }
    for (const o of hits) await updateFulfillment(ctx, o.id, { status: o.fulfillment === "delivered" ? "delivered" : "shipped", trackingNo: no }, today);
    res.updated++;
  }
  if (res.updated === 0 && res.problems.length === 0) throw new UserError("Bitte füge mindestens eine Zeile ein.");
  return res;
}

// ───── Kundenservice ─────
export async function listTickets(ctx: Ctx, today = berlinDay()) {
  const rows = await db.select({ t: schema.shopTickets, o: schema.shopOrders, leadTime: schema.shopSuppliers.leadTimeDays }).from(schema.shopTickets)
    .leftJoin(schema.shopOrders, eq(schema.shopOrders.id, schema.shopTickets.orderId))
    .leftJoin(schema.shopProducts, eq(schema.shopProducts.id, schema.shopOrders.productId))
    .leftJoin(schema.shopSuppliers, eq(schema.shopSuppliers.id, schema.shopProducts.supplierId))
    .where(own(schema.shopTickets, ctx)).orderBy(asc(schema.shopTickets.status), asc(schema.shopTickets.createdAt)).limit(500);
  const shopName = (await getWorkspace(ctx)).name;
  return rows.map((r) => ({ ...r.t, orderNo: r.o?.externalId ?? null, reply: suggestReply(`${r.t.subject} ${r.t.note ?? ""}`, r.o && { ...r.o, leadTimeDays: r.leadTime }, shopName, today), overdue: r.t.status === "open" && !!r.t.dueOn && r.t.dueOn < today }));
}

export async function addTicket(ctx: Ctx, i: { subject: string; orderNo?: string; note?: string; dueOn?: string }, today = berlinDay()) {
  assertCan(ctx.role, "shop:write");
  const subject = i.subject.trim();
  if (!subject) throw new UserError("Bitte beschreibe die Anfrage kurz.");
  let orderId: string | null = null;
  if (i.orderNo?.trim()) {
    const no = i.orderNo.trim().replace(/^#/, "");
    const [o] = await db.select({ id: schema.shopOrders.id }).from(schema.shopOrders).where(and(own(schema.shopOrders, ctx), sql`split_part(ltrim(${schema.shopOrders.externalId}, '#'), '/', 1) = ${no}`)).limit(1);
    if (!o) throw new UserError("Diese Bestellnummer kenne ich nicht.", "Lass das Feld leer oder trage die Bestellung zuerst ein.");
    orderId = o.id;
  }
  let due = i.dueOn?.trim() ? parseDay(i.dueOn) : null;
  if (i.dueOn?.trim() && !due) throw new UserError("Bitte gib ein gültiges Datum an.");
  if (!due) { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 2); due = d.toISOString().slice(0, 10); }
  await db.insert(schema.shopTickets).values({ workspaceId: ctx.workspaceId, orderId, subject: subject.slice(0, 300), note: i.note?.trim().slice(0, 3000) || null, dueOn: due });
}

export async function setTicketStatus(ctx: Ctx, id: string, status: "open" | "done") {
  assertCan(ctx.role, "shop:write");
  await db.update(schema.shopTickets).set({ status }).where(and(eq(schema.shopTickets.id, id), own(schema.shopTickets, ctx)));
}

// ───── Laufende Kosten ─────
export async function listCosts(ctx: Ctx) {
  return db.select().from(schema.shopCosts).where(own(schema.shopCosts, ctx)).orderBy(desc(schema.shopCosts.startMonth));
}

export async function addCost(ctx: Ctx, i: { name: string; amount: string; kind: string; startMonth: string; endMonth?: string }) {
  assertCan(ctx.role, "shop:write");
  const name = i.name.trim();
  if (!name) throw new UserError("Bitte gib den Kosten einen Namen.");
  if (i.kind !== "monthly" && i.kind !== "once") throw new UserError("Ungültige Art.");
  const start = monthStart(i.startMonth);
  if (!start) throw new UserError("Bitte wähle einen Monat.");
  const end = i.endMonth?.trim() ? monthStart(i.endMonth) : null;
  if (i.endMonth?.trim() && !end) throw new UserError("Das Ende muss ein Monat sein.");
  if (end && end < start) throw new UserError("Das Ende darf nicht vor dem Start liegen.");
  await db.insert(schema.shopCosts).values({ workspaceId: ctx.workspaceId, name: name.slice(0, 200), amountCents: euro(i.amount, "Betrag")!, kind: i.kind, startMonth: start, endMonth: i.kind === "once" ? null : end });
}

export async function deleteCost(ctx: Ctx, id: string) {
  assertCan(ctx.role, "shop:write");
  await db.delete(schema.shopCosts).where(and(eq(schema.shopCosts.id, id), own(schema.shopCosts, ctx)));
}

// ───── Partner ─────
export async function getPartners(ctx: Ctx) {
  const ws = await getWorkspace(ctx);
  const p = ws.profile as Record<string, unknown>;
  const a = Number(String(p.splitA ?? "50"));
  return { founderA: String(p.founderA ?? "Gründer A"), founderB: String(p.founderB ?? "Gründer B"), splitA: Number.isFinite(a) ? Math.min(100, Math.max(0, a)) : 50 };
}

export async function savePartners(ctx: Ctx, i: { founderA: string; founderB: string; splitA: string }) {
  const n = Number(i.splitA.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new UserError('"Anteil" muss eine Zahl zwischen 0 und 100 sein.');
  await saveProfile(ctx, { profile: { founderA: i.founderA.trim().slice(0, 60) || "Gründer A", founderB: i.founderB.trim().slice(0, 60) || "Gründer B", splitA: String(n) } });
}

// ───── Monatsabschluss ─────
export async function monthReport(ctx: Ctx, monthRaw: string) {
  const month = monthStart(monthRaw);
  if (!month) throw new UserError("Ungültiger Monat.");
  const end = nextMonth(month);
  const [prods, ords, spend, costs, partners] = await Promise.all([
    db.select().from(schema.shopProducts).where(own(schema.shopProducts, ctx)),
    db.select().from(schema.shopOrders).where(and(own(schema.shopOrders, ctx), gte(schema.shopOrders.orderedAt, month), lt(schema.shopOrders.orderedAt, end))),
    db.select({ id: schema.shopAdSpend.productId, s: sql<number>`sum(${schema.shopAdSpend.spendCents})::int` }).from(schema.shopAdSpend).where(and(own(schema.shopAdSpend, ctx), gte(schema.shopAdSpend.day, month), lt(schema.shopAdSpend.day, end))).groupBy(schema.shopAdSpend.productId),
    listCosts(ctx),
    getPartners(ctx),
  ]);
  const fixed: FixedCost[] = costs.map((c) => ({ name: c.name, amountCents: c.amountCents, kind: c.kind as "monthly" | "once", startMonth: c.startMonth, endMonth: c.endMonth }));
  const pnl = monthlyPnl(month, prods.map((p) => ({ id: p.id, name: p.name, eco: toEconomics(p) })), ords, new Map(spend.map((s) => [s.id, s.s])), fixed, partners.splitA);
  return { pnl, partners, prev: prevMonth(month), next: end };
}

// ───── Creatives ─────
export async function listCreatives(ctx: Ctx) {
  return db.select({ c: schema.shopCreatives, productName: schema.shopProducts.name }).from(schema.shopCreatives)
    .innerJoin(schema.shopProducts, eq(schema.shopProducts.id, schema.shopCreatives.productId))
    .where(own(schema.shopCreatives, ctx)).orderBy(desc(schema.shopCreatives.createdAt)).limit(300);
}

export async function saveCreative(ctx: Ctx, i: { id?: string; productId: string; name: string; kind: string; hook?: string; status: string; notes?: string }) {
  assertCan(ctx.role, "shop:write");
  if (!i.name.trim()) throw new UserError("Bitte gib dem Creative einen Namen.");
  if (!CREATIVE_KIND[i.kind] || !CREATIVE_STATUS[i.status]) throw new UserError("Ungültige Angabe.");
  const [p] = await db.select({ id: schema.shopProducts.id }).from(schema.shopProducts).where(and(eq(schema.shopProducts.id, i.productId), own(schema.shopProducts, ctx))).limit(1);
  if (!p) throw new UserError("Produkt nicht gefunden.");
  const v = { productId: i.productId, name: i.name.trim().slice(0, 200), kind: i.kind, hook: i.hook?.trim().slice(0, 500) || null, status: i.status, notes: i.notes?.trim().slice(0, 2000) || null };
  if (i.id) {
    const r = await db.update(schema.shopCreatives).set(v).where(and(eq(schema.shopCreatives.id, i.id), own(schema.shopCreatives, ctx))).returning({ id: schema.shopCreatives.id });
    if (!r[0]) throw new UserError("Creative nicht gefunden.");
    return;
  }
  await db.insert(schema.shopCreatives).values({ workspaceId: ctx.workspaceId, ...v });
}

export async function deleteCreative(ctx: Ctx, id: string) {
  assertCan(ctx.role, "shop:write");
  await db.delete(schema.shopCreatives).where(and(eq(schema.shopCreatives.id, id), own(schema.shopCreatives, ctx)));
}

/** Alles, was der Wochenplan an Betrieb braucht. */
export async function opsState(ctx: Ctx, today = berlinDay()) {
  const [f, tickets, conns] = await Promise.all([fulfillmentCounts(ctx, today), listTickets(ctx, today), listIntegrations(ctx)]);
  const has = (p: string) => conns.some((c) => c.provider === p);
  const NAMES: Record<string, string> = { shopify: "Shopify", meta_ads: "Meta Werbekonto" };
  const open = tickets.filter((t) => t.status === "open");
  // Monatsabschluss nur, wenn es im Vormonat überhaupt etwas abzurechnen gibt
  const cur = monthStart(today)!, prev = prevMonth(cur);
  let monthlyReviewDue = Number(today.slice(8, 10)) <= 5;
  if (monthlyReviewDue) {
    const O = schema.shopOrders, S = schema.shopAdSpend;
    const [o, s] = await Promise.all([
      db.select({ id: O.id }).from(O).where(and(own(O, ctx), gte(O.orderedAt, prev), lt(O.orderedAt, cur))).limit(1),
      db.select({ id: S.id }).from(S).where(and(own(S, ctx), gte(S.day, prev), lt(S.day, cur))).limit(1),
    ]);
    monthlyReviewDue = o.length + s.length > 0;
  }
  return { toOrder: f.toOrder, overdueShipments: f.overdue, problems: f.problems, openTickets: open.length, overdueTickets: open.filter((t) => t.overdue).length, monthlyReviewDue, autoOrders: has("shopify"), autoSpend: has("meta_ads"), brokenConnections: conns.filter((c) => NAMES[c.provider] && c.status === "error").map((c) => NAMES[c.provider]) };
}
