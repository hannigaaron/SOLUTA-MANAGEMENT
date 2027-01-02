import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { getCredentials, saveCredentials, disconnect, markStatus } from "@/server/integrations/store";

/**
 * Shopify-Anbindung über die offizielle Admin GraphQL API. Soluta liest nur, es schreibt nichts in den Shop.
 * Anmeldung: eigene App im Shopify Dev Dashboard, Client-ID und Client-Secret (Client Credentials Grant).
 * Damit holt Soluta bei jedem Abgleich ein neues Zugriffstoken (24 Stunden gültig).
 * Seit 1. Januar 2026 lassen sich im Shopify-Admin keine Apps mit festem Token mehr anlegen. Vorhandene Token (shpat_) gehen weiter.
 * Quelle: shopify.dev, Client credentials grant und API versioning, gelesen am 02.01.2027.
 * Nicht gegen einen echten Shop getestet, nur gegen nachgebaute Antworten.
 */
export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-10";
const DOMAIN = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export function normalizeShopDomain(raw: string): string {
  const d = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!DOMAIN.test(d)) throw new UserError("Die Shop-Adresse muss so aussehen: dein-shop.myshopify.com.", "Du findest sie in Shopify unter Einstellungen, Domains. Eigene Domains funktionieren hier nicht.");
  return d;
}

type Cred = { shop: string; clientId?: string; clientSecret?: string; token?: string };

/** Verbindet den Shop. Entweder Client-ID und Client-Secret (neu) oder ein vorhandenes festes Token (alt). */
export async function connectShopify(ctx: Ctx, i: { shop: string; clientId?: string; clientSecret?: string; token?: string }, fetcher: FetchLike = fetch as unknown as FetchLike) {
  assertCan(ctx.role, "integrations:manage");
  const shop = normalizeShopDomain(i.shop);
  const clean = (v: string | undefined, label: string) => {
    const t = (v ?? "").trim();
    if (t && (t.length < 10 || t.length > 300 || /\s/.test(t))) throw new UserError(`${label} sieht nicht richtig aus.`, "Kopiere den Wert noch einmal ohne Leerzeichen.");
    return t || undefined;
  };
  const cred: Cred = { shop, clientId: clean(i.clientId, "Die Client-ID"), clientSecret: clean(i.clientSecret, "Das Client-Secret"), token: clean(i.token, "Das Zugriffstoken") };
  if (!cred.token && !(cred.clientId && cred.clientSecret)) throw new UserError("Bitte trage Client-ID und Client-Secret ein.");
  // Verbindung prüfen, bevor etwas gespeichert wird
  const token = await accessToken(cred, fetcher);
  const d = await gql<{ shop: { name: string; currencyCode: string } }>(shop, token, `{ shop { name currencyCode } }`, fetcher);
  if (d.shop.currencyCode !== "EUR") throw new UserError(`Dein Shop rechnet in ${d.shop.currencyCode}.`, "Soluta rechnet nur in Euro. Stelle die Shop-Währung auf EUR, sonst wären alle Gewinne falsch.");
  await saveCredentials(ctx, "shopify", cred, { shop });
}

export async function disconnectShopify(ctx: Ctx) { await disconnect(ctx, "shopify"); }

/** Festes Token oder ein frisches 24-Stunden-Token über Client-ID und Client-Secret. */
async function accessToken(c: Cred, fetcher: FetchLike): Promise<string> {
  if (c.token) return c.token;
  let res;
  try {
    res = await fetcher(`https://${c.shop}/admin/oauth/access_token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId!, client_secret: c.clientSecret! }).toString() });
  } catch { throw new UserError("Shopify ist nicht erreichbar.", "Prüfe die Shop-Adresse und versuche es später noch einmal."); }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (res.ok && body.access_token) return body.access_token;
  if (body.error === "app_not_installed") throw new UserError("Die App ist noch nicht in deinem Shop installiert.", "Öffne die App im Dev Dashboard und installiere sie in deinem Shop.");
  if (body.error === "shop_not_permitted") throw new UserError("App und Shop gehören nicht zum selben Shopify-Konto.", "Lege die App in dem Konto an, dem auch der Shop gehört.");
  if (res.status === 404) throw new UserError("Unter dieser Adresse gibt es keinen Shop.");
  throw new UserError("Shopify hat Client-ID oder Client-Secret abgelehnt.", "Kopiere beide Werte noch einmal aus den App-Einstellungen im Dev Dashboard.");
}

async function gql<T>(shop: string, token: string, query: string, fetcher: FetchLike, variables: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetcher(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, { method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token }, body: JSON.stringify({ query, variables }) });
    } catch { throw new UserError("Shopify ist nicht erreichbar.", "Prüfe die Shop-Adresse und versuche es später noch einmal."); }
    if (res.status === 401 || res.status === 403) throw new UserError("Shopify hat den Zugriff abgelehnt.", "Prüfe, ob die App installiert ist und das Recht read_orders hat.");
    if (res.status === 404) throw new UserError("Unter dieser Adresse gibt es keinen Shop.");
    const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: unknown };
    const throttled = res.status === 429 || JSON.stringify(body.errors ?? "").includes("THROTTLED");
    if (throttled && attempt < 4) { await new Promise((r) => setTimeout(r, 2000)); continue; }
    if (throttled) throw new UserError("Shopify ist gerade ausgelastet.", "Versuche es in einigen Minuten noch einmal.");
    if (!res.ok) throw new UserError(`Shopify antwortet mit Fehler ${res.status}.`);
    if (body.errors || !body.data) throw new UserError("Shopify hat die Abfrage abgelehnt.", "Meist fehlt der App das Recht read_orders oder der Zugriff auf geschützte Kundendaten (Protected customer data).");
    return body.data;
  }
}

type Money = { shopMoney: { amount: string } };
type Node = {
  name: string; createdAt: string; cancelledAt: string | null; displayFinancialStatus: string | null; displayFulfillmentStatus: string;
  totalPriceSet: Money; totalRefundedSet: Money;
  fulfillments: { createdAt: string; deliveredAt: string | null; trackingInfo: { number: string | null }[] }[];
  lineItems: { nodes: { sku: string | null; title: string; quantity: number; originalTotalSet: Money }[] };
};
// Kleine Seiten, damit die Abfrage unter Shopifys Kostengrenze pro Anfrage bleibt.
const ORDERS = `query($q: String!, $after: String) { orders(first: 10, after: $after, query: $q, sortKey: CREATED_AT) { pageInfo { hasNextPage endCursor } nodes { name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus totalPriceSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } } fulfillments(first: 5) { createdAt deliveredAt trackingInfo { number } } lineItems(first: 20) { nodes { sku title quantity originalTotalSet { shopMoney { amount } } } } } } }`;
const PAID = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"];
const MAX_PAGES = 200;
const toCents = (s: string) => Math.round(parseFloat(s) * 100) || 0;
const day = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

export type SyncResult = { imported: number; updated: number; shipped: number; unmatched: number; unmatchedTitles: string[]; skippedCancelled: number; skippedUnpaid: number };

/**
 * Holt Bestellungen der letzten `days` Tage (höchstens 60), ordnet sie Produkten zu und übernimmt Erstattung,
 * Storno, Versand, Sendungsnummer und Zustellung. Der Versandstatus geht nur vorwärts, von Hand gesetzte Stände bleiben.
 */
export async function syncShopifyOrders(ctx: Ctx, opts: { days?: number; fetcher?: FetchLike } = {}): Promise<SyncResult> {
  assertCan(ctx.role, "shop:write");
  const cred = await getCredentials<Cred>(ctx.workspaceId, "shopify");
  if (!cred) throw new UserError("Shopify ist noch nicht verbunden.", "Verbinde deinen Shop unter Verbinden.");
  const fetcher = opts.fetcher ?? (fetch as unknown as FetchLike);
  const days = Math.min(Math.max(Math.round(opts.days ?? 30), 1), 60);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const products = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.workspaceId, ctx.workspaceId));
  const refOf = (sku: string | null, title: string) => {
    const keys = [sku?.trim().toLowerCase(), title.trim().toLowerCase()].filter(Boolean) as string[];
    return products.find((p) => keys.some((k) => k === (p.shopifyRef ?? "").trim().toLowerCase() || k === p.name.trim().toLowerCase()));
  };
  const res: SyncResult = { imported: 0, updated: 0, shipped: 0, unmatched: 0, unmatchedTitles: [], skippedCancelled: 0, skippedUnpaid: 0 };
  try {
    const token = await accessToken(cred, fetcher);
    let after: string | null = null;
    for (let page = 0; ; page++) {
      if (page >= MAX_PAGES) throw new UserError("Zu viele Bestellungen für einen Abgleich.", "Wähle einen kürzeren Zeitraum.");
      const data: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } } = await gql(cred.shop, token, ORDERS, fetcher, { q: `created_at:>='${since}'`, after });
      for (const o of data.orders.nodes) await applyOrder(ctx, o, refOf, res);
      if (!data.orders.pageInfo.hasNextPage) break;
      after = data.orders.pageInfo.endCursor;
    }
  } catch (e) {
    await markStatus(ctx.workspaceId, "shopify", "error", e instanceof UserError ? `${e.message}${e.hint ? ` ${e.hint}` : ""}` : "Unerwarteter Fehler beim Abgleich.");
    throw e;
  }
  await markStatus(ctx.workspaceId, "shopify", "connected");
  return res;
}

async function applyOrder(ctx: Ctx, o: Node, refOf: (sku: string | null, title: string) => typeof schema.shopProducts.$inferSelect | undefined, res: SyncResult) {
  const items = o.lineItems.nodes;
  const extOf = (productId: string) => (items.length > 1 ? `${o.name}/${productId.slice(0, 4)}` : o.name);
  if (!o.cancelledAt && !PAID.includes(o.displayFinancialStatus ?? "")) { res.skippedUnpaid++; return; }
  const total = toCents(o.totalPriceSet.shopMoney.amount);
  const sumLines = items.reduce((s, l) => s + toCents(l.originalTotalSet.shopMoney.amount), 0) || 1;
  const groups = new Map<string, { qty: number; gross: number }>();
  for (const l of items) {
    const p = refOf(l.sku, l.title);
    if (!p) { if (!o.cancelledAt) { res.unmatched++; if (res.unmatchedTitles.length < 10 && !res.unmatchedTitles.includes(l.title)) res.unmatchedTitles.push(l.title); } continue; }
    // Gesamtbetrag (mit Versand) anteilig auf die Positionen verteilen
    const g = groups.get(p.id) ?? { qty: 0, gross: 0 };
    g.qty += l.quantity; g.gross += Math.round((total * toCents(l.originalTotalSet.shopMoney.amount)) / sumLines);
    groups.set(p.id, g);
  }
  if (o.cancelledAt) res.skippedCancelled++;
  const refundTotal = toCents(o.totalRefundedSet.shopMoney.amount);
  for (const [productId, g] of groups) {
    const ext = extOf(productId);
    const [old] = await db.select().from(schema.shopOrders).where(and(eq(schema.shopOrders.workspaceId, ctx.workspaceId), eq(schema.shopOrders.externalId, ext))).limit(1);
    if (old && old.source !== "shopify") continue; // von Hand oder per Tabelle erfasst: nicht überschreiben
    if (!old && o.cancelledAt) continue; // nie erfasst und storniert: nichts zu tun
    const ship = shippingOf(o);
    const refund = o.cancelledAt ? g.gross : Math.min(g.gross, Math.round((refundTotal * g.gross) / (total || 1)));
    if (!old) {
      const ins = await db.insert(schema.shopOrders).values({ workspaceId: ctx.workspaceId, productId, externalId: ext, orderedAt: day(o.createdAt), quantity: g.qty, grossCents: g.gross, refundCents: refund, source: "shopify", fulfillment: "new", ...ship }).onConflictDoNothing().returning({ id: schema.shopOrders.id });
      if (ins[0]) { res.imported++; if (ship) res.shipped++; }
      continue;
    }
    const set: Partial<typeof schema.shopOrders.$inferInsert> = {};
    if (old.refundCents !== refund) set.refundCents = refund;
    if (old.grossCents !== g.gross) set.grossCents = g.gross;
    const forward = ship && ((["new", "ordered"].includes(old.fulfillment)) || (old.fulfillment === "shipped" && ship.fulfillment === "delivered"));
    if (forward) { Object.assign(set, ship, { trackingNo: old.trackingNo ?? ship.trackingNo, shippedOn: old.shippedOn ?? ship.shippedOn, supplierOrderedOn: old.supplierOrderedOn ?? ship.supplierOrderedOn }); res.shipped++; }
    else if (ship?.trackingNo && !old.trackingNo) set.trackingNo = ship.trackingNo;
    if (Object.keys(set).length) { await db.update(schema.shopOrders).set(set).where(eq(schema.shopOrders.id, old.id)); res.updated++; }
  }
}

/** Versandstand aus Shopify. Nur vollständig versendete Bestellungen zählen als unterwegs. */
function shippingOf(o: Node) {
  if (o.displayFulfillmentStatus !== "FULFILLED" || o.fulfillments.length === 0) return null;
  const shippedOn = day(o.fulfillments[0].createdAt);
  const tracking = o.fulfillments.flatMap((f) => f.trackingInfo.map((t) => t.number)).filter(Boolean).join(", ").slice(0, 100) || null;
  const done = o.fulfillments.every((f) => f.deliveredAt);
  const last = o.fulfillments.map((f) => f.deliveredAt ?? "").sort().at(-1)!;
  return { fulfillment: done ? "delivered" : "shipped", trackingNo: tracking, supplierOrderedOn: shippedOn, shippedOn, deliveredOn: done ? day(last) : null };
}

