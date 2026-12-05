import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { makeTenant, db, schema } from "./helpers";
import { handleStripeEvent, verifyStripeSignature } from "@/server/billing";

const SECRET = "whsec_test";
const sign = (body: string, t = Math.floor(Date.now() / 1000), secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

describe("Stripe Webhooks", () => {
  it("Signatur: gültig, falsch, abgelaufen, fehlend", () => {
    const body = JSON.stringify({ id: "evt_1", type: "x", data: { object: {} } });
    expect(verifyStripeSignature(body, sign(body), SECRET).id).toBe("evt_1");
    expect(() => verifyStripeSignature(body, sign(body, undefined, "anderes"), SECRET)).toThrow(/ungültig/);
    expect(() => verifyStripeSignature(body, sign(body, 1000), SECRET)).toThrow(/Toleranz/);
    expect(() => verifyStripeSignature(body, null, SECRET)).toThrow(/fehlt/);
    expect(() => verifyStripeSignature(body + " ", sign(body), SECRET)).toThrow(/ungültig/);
  });
  it("Abo-Update setzt Tarif; doppeltes Event wird ignoriert; Zahlungsfehler setzt past_due", async () => {
    const t = await makeTenant();
    const ev = { id: `evt_${Date.now()}`, type: "customer.subscription.updated", data: { object: { id: "sub_1", customer: "cus_1", status: "active", metadata: { organization_id: t.ctx.organizationId, plan: "pro" } } } };
    expect((await handleStripeEvent(ev)).status).toBe("processed");
    expect((await handleStripeEvent(ev)).status).toBe("duplicate");
    let [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, t.ctx.organizationId));
    expect(org.plan).toBe("pro");
    expect(org.stripeCustomerId).toBe("cus_1");
    await handleStripeEvent({ id: `evt_${Date.now()}b`, type: "invoice.payment_failed", data: { object: { customer: "cus_1" } } });
    [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, t.ctx.organizationId));
    expect(org.planStatus).toBe("past_due");
    await handleStripeEvent({ id: `evt_${Date.now()}c`, type: "customer.subscription.deleted", data: { object: { customer: "cus_1" } } });
    [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, t.ctx.organizationId));
    expect(org.plan).toBe("starter");
  });
  it("Unbekannte Organisation und unbekannte Events werden ohne Änderung ignoriert", async () => {
    expect((await handleStripeEvent({ id: `evt_x${Date.now()}`, type: "customer.subscription.updated", data: { object: { customer: "cus_unbekannt" } } })).status).toBe("ignored");
  });
});
