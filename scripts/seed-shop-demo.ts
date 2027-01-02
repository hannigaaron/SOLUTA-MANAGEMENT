/** Legt im Demo-Unternehmen zwei erfundene Testprodukte mit Beispielzahlen an (nur Demo). */
import { config } from "dotenv";
config({ path: ".env.local" });
config();
const { db, schema, pool } = await import("../src/db");
const { eq, and } = await import("drizzle-orm");
const { buildCtx } = await import("../src/server/accounts");
const shop = await import("../src/server/shop");
const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "demo@soluta.example"));
const wss = await db.select().from(schema.workspaces);
const ws = wss.find((w) => w.name === "DEMO Fitness-Coaching")!;
const ctx = (await buildCtx(u.id, ws.id))!;
const base = { vatPct: "19", feePct: "2,9", feeFixed: "0,30", returnRatePct: "10", testDays: "7" };
const a = await shop.saveProduct(ctx, { ...base, name: "DEMO Nackenmassagegerät", sellPrice: "29,90", cogs: "8", shippingCost: "3,50", testBudget: "150", assumedCpc: "0,25", assumedCvrPct: "3" });
await shop.setProductStatus(ctx, a, "testing");
await shop.saveCheck(ctx, a, Object.fromEntries(["problem","oneSentence","unique","video","light","delivery","sample","legal"].map((k) => [k, "ja"])));
const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const spend = [22, 25, 20, 24, 21, 23, 25];
for (let i = 0; i < 7; i++) await shop.addSpend(ctx, a, day(7 - i), String(spend[i]).replace(".", ","), String(30 + i * 3));
const orders = [[6, 1], [6, 1], [5, 1], [4, 2], [3, 1], [3, 1], [2, 1], [1, 1], [1, 1]];
let n = 1000;
for (const [d, q] of orders) await shop.addOrder(ctx, a, { externalId: `#${n++}`, day: day(d), quantity: String(q), gross: q === 2 ? "59,80" : "29,90" });
await shop.setRefund(ctx, (await db.select().from(schema.shopOrders).where(eq(schema.shopOrders.productId, a)))[0].id, "29,90");
const b = await shop.saveProduct(ctx, { ...base, name: "DEMO Mini-Projektor", sellPrice: "59,90", cogs: "19", shippingCost: "4", testBudget: "200" });
await shop.saveCheck(ctx, b, { problem: "ja", oneSentence: "ja", unique: "nein", video: "ja" });
await shop.enableShopAutomations(ctx);
// Betriebsdaten für die Demo: Lieferant, Abwicklung, Anfrage, Kosten, Creative
const ops = await import("../src/server/shop-ops");
if ((await ops.listSuppliers(ctx)).length === 0) {
  const sup = await ops.saveSupplier(ctx, { name: "DEMO Lieferant Muster GmbH", contact: "demo@example.com", leadTimeDays: "10", notes: "Demo-Eintrag" });
  await ops.setProductSupplier(ctx, a, sup);
  const list = await ops.listFulfillment(ctx);
  for (const [i, o] of list.slice(0, 6).entries()) await ops.updateFulfillment(ctx, o.id, { status: i < 2 ? "delivered" : i < 4 ? "shipped" : "ordered", trackingNo: i < 4 ? `DEMO${1000 + i}` : undefined, supplierCost: "11,80" });
  await ops.addTicket(ctx, { subject: "DEMO: Wo ist mein Paket?", orderNo: list[3]?.externalId, note: "Demo-Anfrage" });
  await ops.addCost(ctx, { name: "DEMO Shop-System", amount: "49", kind: "monthly", startMonth: new Date().toISOString().slice(0, 7) });
  await ops.savePartners(ctx, { founderA: "Aaron", founderB: "Partner", splitA: "50" });
  await ops.saveCreative(ctx, { productId: a, name: "DEMO Video 1", kind: "video", hook: "Nacken verspannt nach dem Büro?", status: "live" });
}
await pool.end();
console.log("ok");

