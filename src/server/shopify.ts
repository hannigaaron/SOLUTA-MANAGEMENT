import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { getCredentials, saveCredentials, disconnect, markStatus } from "@/server/integrations/store";

/**
 * Shopify-Anbindung über die offizielle Admin GraphQL API.
 * Du legst in Shopify eine eigene App an (Einstellungen, Apps, App-Entwicklung) mit dem Recht read_orders
 * und trägst Shop-Adresse und Admin-API-Zugriffstoken hier ein. Das Token wird verschlüsselt gespeichert.
 * Es werden nur Bestellungen gelesen. Soluta schreibt nichts in deinen Shop.
 * Nicht gegen einen echten Shop getestet (nur gegen eine nachgebaute Antwort im Test).
 */
export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2025-07";
const DOMAIN = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export function normalizeShopDomain(raw: string): string {
  const d = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!DOMAIN.test(d)) throw new UserError("Die Shop-Adresse muss so aussehen: dein-shop.myshopify.com.", "Du findest sie in Shopify unter Einstellungen, Domains. Eigene Domains funktionieren hier nicht.");
  return d;
}

export async function connectShopify(ctx: Ctx, shopRaw: string, tokenRaw: string, fetcher: FetchLike = fetch as unknown as FetchLike) {
  assertCan(ctx.role, "integrations:manage");
  const shop = normalizeShopDomain(shopRaw);
  const token = tokenRaw.trim();
  if (token.length < 10 || token.length > 300 || /\s/.test(token)) throw new UserError("Das Zugriffstoken sieht nicht richtig aus.", "Es beginnt bei Shopify meist mit shpat_.");
  // Verbindung prüfen, bevor etwas gespeichert wird
  await gql(shop, token, `{ shop { name } }`, fetcher);
  await saveCredentials(ctx, "shopify", { shop, token }, { shop });
}

export async function disconnectShopify(ctx: Ctx) { await disconnect(ctx, "shopify"); }

async function gql<T>(shop: string, token: string, query: string, fetcher: FetchLike, variables: Record<string, unknown> = {}): Promise<T> {
  let res;
  try {
    res = await fetcher(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, { method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token }, body: JSON.stringify({ query, variables }) });
  } catch { throw new UserError("Shopify ist nicht erreichbar.", "Prüfe die Shop-Adresse und versuche es später noch einmal."); }
  if (res.status === 401 || res.status === 403) throw new UserError("Shopify hat das Zugriffstoken abgelehnt.", "Prüfe, ob das Token stimmt und die App das Recht read_orders hat.");
  if (res.status === 404) throw new UserError("Unter dieser Adresse gibt es keinen Shop.");
  if (!res.ok) throw new UserError(`Shopify antwortet mit Fehler ${res.status}.`);
  const body = (await res.json()) as { data?: T; errors?: unknown };
  if (body.errors || !body.data) throw new UserError("Shopify hat die Abfrage abgelehnt.", "Meist fehlt der App das Recht read_orders. Für Bestellungen älter als 60 Tage braucht sie read_all_orders.");
  return body.data;
}

type Money = { shopMoney: { amount: string } };
type Node = {
  name: string; createdAt: string; cancelledAt: string | null; totalPriceSet: Money; totalRefundedSet: Money;
  lineItems: { nodes: { sku: string | null; title: string; quantity: number; originalTotalSet: Money }[] };
};
const ORDERS = `query($q: String!, $after: String) { orders(first: 50, after: $after, query: $q, sortKey: CREATED_AT) { pageInfo { hasNextPage endCursor } nodes { name createdAt cancelledAt totalPriceSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } } lineItems(first: 30) { nodes { sku title quantity originalTotalSet { shopMoney { amount } } } } } } }`;
const toCents = (s: string) => Math.round(parseFloat(s) * 100) || 0;
const day = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

export type SyncResult = { imported: number; updated: number; unmatched: number; unmatchedTitles: string[]; skippedCancelled: number };

/** Holt Bestellungen der letzten `days` Tage (Standard 30, höchstens 60 ohne Sonderrecht) und ordnet sie Produkten zu. */
export async function syncShopifyOrders(ctx: Ctx, opts: { days?: number; fetcher?: FetchLike } = {}): Promise<SyncResult> {
  assertCan(ctx.role, "shop:write");
  const cred = await getCredentials<{ shop: string; token: string }>(ctx.workspaceId, "shopify");
  if (!cred) throw new UserError("Shopify ist noch nicht verbunden.", "Verbinde deinen Shop unter Verbinden.");
  const fetcher = opts.fetcher ?? (fetch as unknown as FetchLike);
  const days = Math.min(Math.max(Math.round(opts.days ?? 30), 1), 60);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const products = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.workspaceId, ctx.workspaceId));
  const refOf = (sku: string | null, title: string) => {
    const keys = [sku?.trim().toLowerCase(), title.trim().toLowerCase()].filter(Boolean) as string[];
    return products.find((p) => keys.some((k) => k === (p.shopifyRef ?? "").trim().toLowerCase() || k === p.name.trim().toLowerCase()));
  };
  const res: SyncResult = { imported: 0, updated: 0, unmatched: 0, unmatchedTitles: [], skippedCancelled: 0 };
  let after: string | null = null;
  try {
    for (let page = 0; page < 20; page++) {
      const data: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } } = await gql(cred.shop, cred.token, ORDERS, fetcher, { q: `created_at:>='${since}'`, after });
      for (const o of data.orders.nodes) {
        if (o.cancelledAt) { res.skippedCancelled++; continue; }
        const groups = new Map<string, { productId: string; qty: number; gross: number }>();
        const total = toCents(o.totalPriceSet.shopMoney.amount);
        const items = o.lineItems.nodes;
        const sumLines = items.reduce((s, l) => s + toCents(l.originalTotalSet.shopMoney.amount), 0) || 1;
        for (const l of items) {
          const p = refOf(l.sku, l.title);
          if (!p) { res.unmatched++; if (res.unmatchedTitles.length < 10 && !res.unmatchedTitles.includes(l.title)) res.unmatchedTitles.push(l.title); continue; }
          // Gesamtbetrag (mit Versand) anteilig auf die Positionen verteilen
          const part = Math.round((total * toCents(l.originalTotalSet.shopMoney.amount)) / sumLines);
          const g = groups.get(p.id) ?? { productId: p.id, qty: 0, gross: 0 };
          g.qty += l.quantity; g.gross += part; groups.set(p.id, g);
        }
        const refundTotal = toCents(o.totalRefundedSet.shopMoney.amount);
        const multi = groups.size > 1;
        let idx = 0;
        for (const g of groups.values()) {
          idx++;
          const refund = Math.min(g.gross, Math.round((refundTotal * g.gross) / (total || 1)));
          const ext = multi ? `${o.name}-${idx}` : o.name;
          const r = await db.insert(schema.shopOrders).values({ workspaceId: ctx.workspaceId, productId: g.productId, externalId: ext, orderedAt: day(o.createdAt), quantity: g.qty, grossCents: g.gross, refundCents: refund, source: "shopify", fulfillment: "new" })
            .onConflictDoUpdate({ target: [schema.shopOrders.workspaceId, schema.shopOrders.externalId], set: { refundCents: refund, grossCents: g.gross }, setWhere: and(eq(schema.shopOrders.source, "shopify"), sql`(shop_orders.refund_cents is distinct from ${refund} or shop_orders.gross_cents is distinct from ${g.gross})`) })
            .returning({ xmax: sql<string>`xmax::text` });
          if (r[0]) (r[0].xmax === "0" ? res.imported++ : res.updated++);
        }
      }
      if (!data.orders.pageInfo.hasNextPage) break;
      after = data.orders.pageInfo.endCursor;
    }
  } catch (e) {
    await markStatus(ctx.workspaceId, "shopify", "error", e instanceof Error ? e.message : String(e));
    throw e;
  }
  await markStatus(ctx.workspaceId, "shopify", "connected");
  return res;
}

export async function shopifyStatus(ctx: Ctx) {
  const [row] = await db.select({ status: schema.integrations.status, meta: schema.integrations.meta, lastCheckedAt: schema.integrations.lastCheckedAt, lastError: schema.integrations.lastError }).from(schema.integrations).where(and(eq(schema.integrations.workspaceId, ctx.workspaceId), eq(schema.integrations.provider, "shopify"))).limit(1);
  return row ? { connected: true as const, shop: String((row.meta as Record<string, unknown>).shop ?? ""), status: row.status, lastCheckedAt: row.lastCheckedAt, lastError: row.lastError } : { connected: false as const };
}
