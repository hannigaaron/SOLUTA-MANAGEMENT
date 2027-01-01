import { describe, it, expect } from "vitest";
import { makeTenant } from "./helpers";
import { saveProduct, listProductReports, type ProductInput } from "@/server/shop";
import { connectShopify, syncShopifyOrders, normalizeShopDomain, type FetchLike } from "@/server/shopify";
import { createApiToken, authenticateToken, revokeApiToken, listApiTokens } from "@/server/api-tokens";
import { POST } from "@/app/api/mcp/route";

const input = (o: Partial<ProductInput> = {}): ProductInput => ({ name: "Nackenmassagegerät", sellPrice: "29,90", vatPct: "19", cogs: "8", shippingCost: "3,50", feePct: "2,9", feeFixed: "0,30", returnRatePct: "10", testBudget: "150", testDays: "7", ...o });
const m = (a: string) => ({ shopMoney: { amount: a } });
const node = (name: string, total: string, refunded: string, lines: [string | null, string, number, string][], cancelledAt: string | null = null) => ({ name, createdAt: new Date().toISOString(), cancelledAt, totalPriceSet: m(total), totalRefundedSet: m(refunded), lineItems: { nodes: lines.map(([sku, title, quantity, amt]) => ({ sku, title, quantity, originalTotalSet: m(amt) })) } });
const fake = (nodes: unknown[], status = 200): { f: FetchLike; calls: { url: string; headers: Record<string, string>; body: string }[] } => {
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  return { calls, f: async (url, init) => { calls.push({ url, headers: init.headers, body: init.body }); const isShop = init.body.includes("shop {"); return { ok: status === 200, status, json: async () => (isShop ? { data: { shop: { name: "x" } } } : { data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } }) }; } };
};

describe("Shopify", () => {
  it("prüft die Shop-Adresse streng", () => {
    expect(normalizeShopDomain("https://Mein-Shop.myshopify.com/admin")).toBe("mein-shop.myshopify.com");
    for (const bad of ["evil.com", "a.myshopify.com.evil.com", "localhost:3000", "169.254.169.254", ""]) expect(() => normalizeShopDomain(bad)).toThrow();
  });
  it("verbindet, gleicht ab, ordnet zu, aktualisiert Erstattungen und überspringt Stornos", async () => {
    const t = await makeTenant();
    const a = await saveProduct(t.ctx, input({ shopifyRef: "NACKEN-1" }));
    await saveProduct(t.ctx, input({ name: "Mini-Projektor" }));
    const ok = fake([]);
    await connectShopify(t.ctx, "test-shop.myshopify.com", "shpat_abcdefghijk", ok.f);
    expect(ok.calls[0].url).toContain("https://test-shop.myshopify.com/admin/api/");
    expect(ok.calls[0].headers["X-Shopify-Access-Token"]).toBe("shpat_abcdefghijk");
    const nodes = [
      node("#1001", "33,40", "0", [["NACKEN-1", "Irgendein Titel", 1, "29,90"]]),
      node("#1002", "62,30", "0", [["NACKEN-1", "x", 1, "29,90"], [null, "Mini-Projektor", 1, "29,90"]]),
      node("#1003", "10,00", "0", [["UNBEKANNT", "Fremdprodukt", 1, "10,00"]]),
      node("#1004", "33,40", "0", [["NACKEN-1", "x", 1, "29,90"]], new Date().toISOString()),
    ];
    const s1 = await syncShopifyOrders(t.ctx, { fetcher: fake(nodes).f });
    expect(s1.imported).toBe(3); // 1001 + zwei Teile von 1002
    expect(s1.unmatched).toBe(1);
    expect(s1.unmatchedTitles).toEqual(["Fremdprodukt"]);
    expect(s1.skippedCancelled).toBe(1);
    const again = await syncShopifyOrders(t.ctx, { fetcher: fake(nodes).f });
    expect(again.imported).toBe(0);
    expect(again.updated).toBe(0);
    const withRefund = [node("#1001", "33,40", "33,40", [["NACKEN-1", "x", 1, "29,90"]])];
    const s3 = await syncShopifyOrders(t.ctx, { fetcher: fake(withRefund).f });
    expect(s3.updated).toBe(1);
    const reports = await listProductReports(t.ctx);
    const r = reports.find((x) => x.product.id === a)!;
    expect(r.totals.orders).toBe(2);
    expect(r.totals.refundCents).toBeGreaterThan(0);
  });
  it("meldet abgelehnte Zugangsdaten verständlich und speichert nichts", async () => {
    const t = await makeTenant();
    await expect(connectShopify(t.ctx, "a.myshopify.com", "shpat_abcdefghijk", fake([], 401).f)).rejects.toThrow(/abgelehnt/);
    await expect(syncShopifyOrders(t.ctx, { fetcher: fake([]).f })).rejects.toThrow(/nicht verbunden/);
    await expect(connectShopify({ ...t.ctx, role: "member" }, "a.myshopify.com", "shpat_abcdefghijk", fake([]).f)).rejects.toThrow();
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
