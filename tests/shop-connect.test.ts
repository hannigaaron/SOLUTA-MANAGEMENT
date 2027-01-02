import { describe, it, expect } from "vitest";
import { makeTenant } from "./helpers";
import { saveProduct, setProductStatus, addSpend, shopOverview, pauseSyncAutomation, type ProductInput } from "@/server/shop";
import { connectShopify, syncShopifyOrders, normalizeShopDomain, type FetchLike } from "@/server/shopify";
import { connectMeta, syncMetaSpend, type MetaFetch } from "@/server/meta-ads";
import { supplierBatches } from "@/server/shop-ops";
import { createApiToken, authenticateToken, revokeApiToken, listApiTokens } from "@/server/api-tokens";
import { POST } from "@/app/api/mcp/route";
import { enableShopAutomations } from "@/server/shop";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";

const input = (o: Partial<ProductInput> = {}): ProductInput => ({ name: "Nackenmassagegerät", sellPrice: "29,90", vatPct: "19", cogs: "8", shippingCost: "3,50", feePct: "2,9", feeFixed: "0,30", returnRatePct: "10", testBudget: "150", testDays: "7", ...o });
const m = (a: string) => ({ shopMoney: { amount: a } });
const node = (name: string, total: string, refunded: string, lines: [string | null, string, number, string][], o: Record<string, unknown> = {}) => ({ name, createdAt: new Date().toISOString(), cancelledAt: null, displayFinancialStatus: "PAID", displayFulfillmentStatus: "UNFULFILLED", fulfillments: [], totalPriceSet: m(total), totalRefundedSet: m(refunded), lineItems: { nodes: lines.map(([sku, title, quantity, amt]) => ({ sku, title, quantity, originalTotalSet: m(amt) })) }, ...o });
type Call = { url: string; headers: Record<string, string>; body: string };
const fake = (nodes: unknown[], o: { status?: number; tokenError?: string; currency?: string; throttle?: number } = {}) => {
  const calls: Call[] = [];
  let throttle = o.throttle ?? 0;
  const f: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers, body: init.body });
    const re = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body });
    if (url.endsWith("/admin/oauth/access_token")) return o.tokenError ? re(400, { error: o.tokenError }) : re(200, { access_token: "frisches-token", scope: "read_orders", expires_in: 86399 });
    if (o.status) return re(o.status, {});
    if (throttle-- > 0) return re(200, { errors: [{ extensions: { code: "THROTTLED" } }] });
    return init.body.includes("shop {") ? re(200, { data: { shop: { name: "x", currencyCode: o.currency ?? "EUR" } } }) : re(200, { data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } });
  };
  return { calls, f };
};
const APP = { shop: "test-shop.myshopify.com", clientId: "client-id-1234", clientSecret: "client-secret-1234" };
const orders = async (ws: string) => db.select().from(schema.shopOrders).where(eq(schema.shopOrders.workspaceId, ws));

describe("Shopify", () => {
  it("prüft die Shop-Adresse streng", () => {
    expect(normalizeShopDomain("https://Mein-Shop.myshopify.com/admin")).toBe("mein-shop.myshopify.com");
    for (const bad of ["evil.com", "a.myshopify.com.evil.com", "localhost:3000", "169.254.169.254", ""]) expect(() => normalizeShopDomain(bad)).toThrow();
  });
  it("holt ein frisches Token über Client-ID und Secret und speichert alles verschlüsselt", async () => {
    const t = await makeTenant();
    const x = fake([]);
    await connectShopify(t.ctx, APP, x.f);
    expect(x.calls[0].url).toBe("https://test-shop.myshopify.com/admin/oauth/access_token");
    expect(new URLSearchParams(x.calls[0].body).get("grant_type")).toBe("client_credentials");
    expect(x.calls[1].headers["X-Shopify-Access-Token"]).toBe("frisches-token");
    const [row] = await db.select().from(schema.integrations).where(eq(schema.integrations.workspaceId, t.ctx.workspaceId));
    expect(JSON.stringify(row)).not.toContain(APP.clientSecret);
  });
  it("gleicht ab, ordnet zu, überspringt Unbezahltes und legt nichts doppelt an", async () => {
    const t = await makeTenant();
    const a = await saveProduct(t.ctx, input({ shopifyRef: "NACKEN-1" }));
    await connectShopify(t.ctx, APP, fake([]).f);
    const nodes = [
      node("#1001", "33.40", "0", [["NACKEN-1", "Irgendein Titel", 1, "29.90"]]),
      node("#1002", "62.30", "0", [["NACKEN-1", "x", 1, "29.90"], [null, "Mini-Projektor", 1, "29.90"]]),
      node("#1003", "10.00", "0", [["UNBEKANNT", "Fremdprodukt", 1, "10.00"]]),
      node("#1004", "33.40", "0", [["NACKEN-1", "x", 1, "29.90"]], { cancelledAt: new Date().toISOString() }),
      node("#1005", "33.40", "0", [["NACKEN-1", "x", 1, "29.90"]], { displayFinancialStatus: "PENDING" }),
    ];
    const s1 = await syncShopifyOrders(t.ctx, { fetcher: fake(nodes).f });
    expect(s1).toMatchObject({ imported: 2, unmatched: 2, skippedCancelled: 1, skippedUnpaid: 1 });
    // Zweites Produkt kommt erst später dazu: keine doppelte Zählung der schon erfassten Position
    await saveProduct(t.ctx, input({ name: "Mini-Projektor" }));
    expect((await syncShopifyOrders(t.ctx, { fetcher: fake(nodes).f })).imported).toBe(1);
    expect(await syncShopifyOrders(t.ctx, { fetcher: fake(nodes).f })).toMatchObject({ imported: 0, updated: 0 });
    const rows = await orders(t.ctx.workspaceId);
    expect(rows.reduce((s, o) => s + o.grossCents, 0)).toBe(3340 + 6230);
    expect(rows.find((o) => o.externalId === "#1001")).toMatchObject({ productId: a, grossCents: 3340 });
  });
  it("übernimmt Erstattung, Storno, Versand und Zustellung, aber nie rückwärts", async () => {
    const t = await makeTenant();
    await saveProduct(t.ctx, input());
    await connectShopify(t.ctx, APP, fake([]).f);
    const line: [string | null, string, number, string][] = [[null, "Nackenmassagegerät", 1, "29.90"]];
    const sync = (...n: unknown[]) => syncShopifyOrders(t.ctx, { fetcher: fake(n).f });
    await sync(node("#1", "29.90", "0", line), node("#2", "29.90", "0", line), node("#3", "29.90", "0", line));
    const ship = { displayFulfillmentStatus: "FULFILLED", fulfillments: [{ createdAt: "2026-12-10T10:00:00Z", deliveredAt: null, trackingInfo: [{ number: "LP1" }] }] };
    await sync(node("#1", "29.90", "0", line, ship), node("#2", "29.90", "0", line, { cancelledAt: new Date().toISOString() }), node("#3", "29.90", "10.00", line));
    let by = new Map((await orders(t.ctx.workspaceId)).map((o) => [o.externalId, o]));
    expect(by.get("#1")).toMatchObject({ fulfillment: "shipped", trackingNo: "LP1", shippedOn: "2026-12-10" });
    expect(by.get("#2")!.refundCents).toBe(2990);
    expect(by.get("#3")!.refundCents).toBe(1000);
    // Storniertes steht nicht auf der Sammelbestellung
    const [batch] = await supplierBatches(t.ctx);
    expect(batch.count).toBe(1);
    expect(batch.text).toContain("#3");
    expect(batch.text).not.toContain("#2");
    await sync(node("#1", "29.90", "0", line, { ...ship, fulfillments: [{ ...ship.fulfillments[0], deliveredAt: "2026-12-18T10:00:00Z" }] }));
    await sync(node("#1", "29.90", "0", line, ship));
    by = new Map((await orders(t.ctx.workspaceId)).map((o) => [o.externalId, o]));
    expect(by.get("#1")).toMatchObject({ fulfillment: "delivered", deliveredOn: "2026-12-18" });
  });
  it("meldet Fehler verständlich, speichert nichts und macht Ausfälle im Wochenplan sichtbar", async () => {
    const t = await makeTenant();
    await expect(connectShopify(t.ctx, APP, fake([], { tokenError: "invalid_client" }).f)).rejects.toThrow(/abgelehnt/);
    await expect(connectShopify(t.ctx, APP, fake([], { tokenError: "app_not_installed" }).f)).rejects.toThrow(/nicht in deinem Shop installiert/);
    await expect(connectShopify(t.ctx, APP, fake([], { currency: "USD" }).f)).rejects.toThrow(/USD/);
    await expect(connectShopify(t.ctx, { shop: APP.shop }, fake([]).f)).rejects.toThrow(/Client-ID/);
    await expect(syncShopifyOrders(t.ctx, { fetcher: fake([]).f })).rejects.toThrow(/nicht verbunden/);
    await expect(connectShopify({ ...t.ctx, role: "member" }, APP, fake([]).f)).rejects.toThrow();
    await connectShopify(t.ctx, APP, fake([]).f);
    await expect(syncShopifyOrders(t.ctx, { fetcher: fake([], { status: 401 }).f })).rejects.toThrow(/abgelehnt/);
    expect((await shopOverview(t.ctx)).tasks.map((x) => x.key)).toContain("ops:broken:Shopify");
    await syncShopifyOrders(t.ctx, { fetcher: fake([]).f });
    expect((await shopOverview(t.ctx)).tasks.map((x) => x.key)).not.toContain("ops:broken:Shopify");
  });
  it("wartet bei Drosselung und versucht es erneut", async () => {
    const t = await makeTenant();
    await connectShopify(t.ctx, APP, fake([]).f);
    await expect(syncShopifyOrders(t.ctx, { fetcher: fake([], { throttle: 1 }).f })).resolves.toMatchObject({ imported: 0 });
  });
});

describe("Meta-Werbeausgaben", () => {
  const TOKEN = "x".repeat(40);
  const meta = (pages: Record<string, string>[][], o: { currency?: string; code?: number } = {}): { f: MetaFetch; urls: string[] } => {
    const urls: string[] = [];
    return { urls, f: async (url) => {
      urls.push(url);
      if (o.code) return { ok: false, status: 400, json: async () => ({ error: { code: o.code } }) };
      if (!url.includes("/insights")) return { ok: true, status: 200, json: async () => ({ name: "Konto", currency: o.currency ?? "EUR" }) };
      const i = Number(new URL(url).searchParams.get("after") ?? 0);
      return { ok: true, status: 200, json: async () => ({ data: pages[i] ?? [], paging: { cursors: { after: String(i + 1) }, ...(i + 1 < pages.length ? { next: "x" } : {}) } }) };
    } };
  };
  it("summiert Kampagnen je Tag, blättert, wählt den genauesten Namen und lässt Handeinträge stehen", async () => {
    const t = await makeTenant();
    const lampe = await saveProduct(t.ctx, input({ name: "Lampe" }));
    const mini = await saveProduct(t.ctx, input({ name: "Lampe Mini" }));
    await addSpend(t.ctx, lampe, "2026-12-02", "99,00");
    const x = meta([
      [{ campaign_name: "Test LAMPE Video 1", date_start: "2026-12-01", spend: "10.50", clicks: "20" }, { campaign_name: "Lampe Video 2", date_start: "2026-12-01", spend: "4.50", clicks: "5" }],
      [{ campaign_name: "Lampe Mini A", date_start: "2026-12-01", spend: "7", clicks: "1" }, { campaign_name: "Lampe", date_start: "2026-12-02", spend: "1" }, { campaign_name: "Sonstiges", date_start: "2026-12-01", spend: "3" }],
    ]);
    await connectMeta(t.ctx, "act_1234567890", TOKEN, x.f);
    const r = await syncMetaSpend(t.ctx, { fetcher: x.f });
    expect(r).toEqual({ days: 2, unmatched: ["Sonstiges"], keptManual: 1 });
    expect(x.urls.every((u) => !u.includes(TOKEN))).toBe(true);
    const rows = await db.select().from(schema.shopAdSpend).where(eq(schema.shopAdSpend.workspaceId, t.ctx.workspaceId));
    const get = (p: string, d: string) => rows.find((s) => s.productId === p && s.day === d);
    expect(get(lampe, "2026-12-01")).toMatchObject({ spendCents: 1500, clicks: 25, source: "meta" });
    expect(get(lampe, "2026-12-02")).toMatchObject({ spendCents: 9900, source: "manual" });
    expect(get(mini, "2026-12-01")!.spendCents).toBe(700);
  });
  it("meldet abgelaufenes Token, falsche Währung und falsche Kontonummer", async () => {
    const t = await makeTenant();
    await expect(connectMeta(t.ctx, "1234567890", TOKEN, meta([], { code: 190 }).f)).rejects.toThrow(/abgelaufen/);
    await expect(connectMeta(t.ctx, "1234567890", TOKEN, meta([], { currency: "USD" }).f)).rejects.toThrow(/USD/);
    await expect(connectMeta(t.ctx, "../me", TOKEN, meta([]).f)).rejects.toThrow(/Ziffern/);
  });
  it("mit Verbindung verschwinden die Aufgaben zum Abtippen", async () => {
    const t = await makeTenant();
    const p = await saveProduct(t.ctx, input());
    await setProductStatus(t.ctx, p, "testing");
    const keys = async () => (await shopOverview(t.ctx)).tasks.map((x) => x.key);
    expect(await keys()).toEqual(expect.arrayContaining([`spend:${p}`, `orders:${p}`]));
    await connectMeta(t.ctx, "1234567890", TOKEN, meta([]).f);
    await connectShopify(t.ctx, APP, fake([]).f);
    const after = await keys();
    expect(after).not.toContain(`spend:${p}`);
    expect(after).not.toContain(`orders:${p}`);
  });
});

describe("Claude-Zugang (MCP)", () => {
  const call = (token: string | null, body: unknown) => POST(new Request("http://x/api/mcp", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }));
  it("Schlüssel werden nur als Hash gespeichert, gelten pro Unternehmen und lassen sich widerrufen", async () => {
    const t = await makeTenant();
    const token = await createApiToken(t.ctx, "Claude");
    expect(token.startsWith("slt_")).toBe(true);
    const ctx = await authenticateToken(token);
    expect(ctx?.workspaceId).toBe(t.ctx.workspaceId);
    expect(await authenticateToken("slt_falsch")).toBeNull();
    const [row] = await listApiTokens(t.ctx);
    expect(JSON.stringify(row)).not.toContain(token);
    await revokeApiToken(t.ctx, row.id);
    expect(await authenticateToken(token)).toBeNull();
    await expect(createApiToken({ ...t.ctx, role: "member" }, "x")).rejects.toThrow();
  });
  it("MCP: ohne Schlüssel 401, initialize, tools/list, tools/call mit echten Daten", async () => {
    const t = await makeTenant();
    await saveProduct(t.ctx, input());
    expect((await call(null, { jsonrpc: "2.0", id: 1, method: "initialize" })).status).toBe(401);
    const token = await createApiToken(t.ctx, "Claude");
    const init = await (await call(token, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
    expect(init.result.serverInfo.name).toBe("soluta-shop");
    expect((await call(token, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const list = await (await call(token, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    const names = list.result.tools.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(["shop_overview", "shop_add_order", "shop_sync_shopify"]));
    expect(names).not.toContain("list_leads");
    expect(list.result.tools[0].inputSchema.type).toBe("object");
    const ov = await (await call(token, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "shop_overview", arguments: {} } })).json();
    expect(ov.result.isError).toBe(false);
    expect(JSON.parse(ov.result.content[0].text).produkte[0].name).toBe("Nackenmassagegerät");
    const add = await (await call(token, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "shop_add_order", arguments: { productName: "nacken", orderNumber: "#7", day: "2026-12-01", grossEuro: 29.9 } } })).json();
    expect(add.result.isError).toBe(false);
    const dup = await (await call(token, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "shop_add_order", arguments: { productName: "Nackenmassagegerät", orderNumber: "#7", day: "2026-12-01", grossEuro: 29.9 } } })).json();
    expect(dup.result.isError).toBe(true);
    // Werkzeuge außerhalb der Shop-Liste sind über MCP nicht erreichbar
    const other = await (await call(token, { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "delete_lead", arguments: { leadId: "x" } } })).json();
    expect(other.result.isError).toBe(true);
    const unknown = await (await call(token, { jsonrpc: "2.0", id: 7, method: "foo" })).json();
    expect(unknown.error.code).toBe(-32601);
  });
});

describe("Automatik für Shopify", () => {
  it("der tägliche Abgleich wird nur mit Verbindung eingeschaltet", async () => {
    const keys = async (ws: string) => (await db.select().from(schema.automations).where(eq(schema.automations.workspaceId, ws))).map((a) => a.templateKey);
    const a = await makeTenant();
    await enableShopAutomations(a.ctx);
    expect(await keys(a.workspaceId)).not.toContain("shopify_sync");
    await connectShopify(a.ctx, APP, fake([]).f);
    await enableShopAutomations(a.ctx);
    expect(await keys(a.workspaceId)).toContain("shopify_sync");
    await enableShopAutomations(a.ctx);
    expect((await keys(a.workspaceId)).filter((k) => k === "shopify_sync")).toHaveLength(1);
    await pauseSyncAutomation(a.ctx, "shopify_sync");
    const [row] = (await db.select().from(schema.automations).where(eq(schema.automations.workspaceId, a.workspaceId))).filter((x) => x.templateKey === "shopify_sync");
    expect(row.status).toBe("paused");
  });
});
