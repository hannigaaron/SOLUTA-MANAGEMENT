import { createHmac, timingSafeEqual } from "node:crypto";
import { eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { PLANS, type PlanKey } from "@/lib/plans";
import { audit } from "@/lib/audit";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import type { Ctx } from "@/lib/ctx";

/** Prüft die Stripe-Signatur (Schema v1) mit Zeittoleranz. Gibt das geparste Event zurück oder wirft. */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, toleranceSec = 300, now = Date.now()) {
  if (!header) throw new Error("Signatur fehlt.");
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > toleranceSec) throw new Error("Zeitstempel außerhalb der Toleranz.");
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const candidates = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  const ok = candidates.some((c) => c.length === expected.length && timingSafeEqual(Buffer.from(c), Buffer.from(expected)));
  if (!ok) throw new Error("Signatur ungültig.");
  return JSON.parse(rawBody) as StripeEvent;
}

export type StripeEvent = { id: string; type: string; data: { object: Record<string, unknown> } };

function planFromObject(obj: Record<string, unknown>): PlanKey | null {
  const meta = (obj.metadata ?? {}) as Record<string, string>;
  if (meta.plan && meta.plan in PLANS) return meta.plan as PlanKey;
  const items = ((obj.items as { data?: { price?: { id?: string } }[] } | undefined)?.data ?? []);
  for (const it of items) {
    for (const key of Object.keys(PLANS) as PlanKey[]) {
      const priceId = process.env[`STRIPE_PRICE_${key.toUpperCase()}`];
      if (priceId && it.price?.id === priceId) return key;
    }
  }
  return null;
}

/** Verarbeitet ein Stripe-Event genau einmal (Idempotenz über webhook_events). */
export async function handleStripeEvent(ev: StripeEvent): Promise<{ status: "processed" | "duplicate" | "ignored" }> {
  const inserted = await db.insert(schema.webhookEvents).values({ provider: "stripe", externalId: ev.id, payload: ev as never }).onConflictDoNothing().returning({ id: schema.webhookEvents.id });
  if (!inserted[0]) return { status: "duplicate" };

  const obj = ev.data.object;
  const meta = (obj.metadata ?? {}) as Record<string, string>;
  const customer = typeof obj.customer === "string" ? obj.customer : null;
  const conds = [meta.organization_id ? eq(schema.organizations.id, meta.organization_id) : undefined, customer ? eq(schema.organizations.stripeCustomerId, customer) : undefined].filter(Boolean);
  if (conds.length === 0) return { status: "ignored" };
  const [org] = await db.select().from(schema.organizations).where(or(...(conds as never[]))).limit(1);
  if (!org) return { status: "ignored" };

  const set: Partial<typeof schema.organizations.$inferInsert> = {};
  if (customer) set.stripeCustomerId = customer;
  switch (ev.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const plan = planFromObject(obj);
      if (plan) set.plan = plan;
      set.planStatus = String(obj.status ?? "active");
      if (typeof obj.id === "string") set.stripeSubscriptionId = obj.id;
      break;
    }
    case "customer.subscription.deleted":
      set.planStatus = "canceled";
      set.plan = "starter";
      break;
    case "invoice.payment_failed":
      set.planStatus = "past_due";
      break;
    case "invoice.paid":
      set.planStatus = "active";
      break;
    default:
      await db.update(schema.webhookEvents).set({ processedAt: new Date() }).where(eq(schema.webhookEvents.id, inserted[0].id));
      return { status: "ignored" };
  }
  await db.update(schema.organizations).set(set).where(eq(schema.organizations.id, org.id));
  await db.update(schema.webhookEvents).set({ processedAt: new Date() }).where(eq(schema.webhookEvents.id, inserted[0].id));
  await audit(null, { type: "system" }, `billing.${ev.type}`, "organization", org.id, { plan: set.plan, status: set.planStatus });
  return { status: "processed" };
}

// ───────── Stripe Checkout und Kundenportal (REST, ohne SDK) ─────────

export function billingConfigured(plan?: PlanKey) {
  if (!process.env.STRIPE_SECRET_KEY) return false;
  return plan ? Boolean(process.env[`STRIPE_PRICE_${plan.toUpperCase()}`]) : true;
}

async function stripePost(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new UserError("Stripe hat die Anfrage abgelehnt.", String((json.error as { message?: string } | undefined)?.message ?? res.status));
  return json;
}

export async function createCheckoutUrl(ctx: Ctx, plan: PlanKey, baseUrl: string): Promise<string> {
  assertCan(ctx.role, "billing:manage");
  if (!billingConfigured(plan)) throw new UserError("Zahlung ist noch nicht eingerichtet.", "Der Betreiber muss STRIPE_SECRET_KEY und STRIPE_PRICE_" + plan.toUpperCase() + " setzen.");
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  let customer = org.stripeCustomerId;
  if (!customer) {
    const c = await stripePost("customers", { name: org.name, "metadata[organization_id]": org.id });
    customer = String(c.id);
    await db.update(schema.organizations).set({ stripeCustomerId: customer }).where(eq(schema.organizations.id, org.id));
  }
  const s = await stripePost("checkout/sessions", {
    mode: "subscription",
    customer,
    "line_items[0][price]": process.env[`STRIPE_PRICE_${plan.toUpperCase()}`]!,
    "line_items[0][quantity]": "1",
    "subscription_data[metadata][organization_id]": org.id,
    "subscription_data[metadata][plan]": plan,
    "metadata[organization_id]": org.id,
    success_url: `${baseUrl}/settings?zahlung=ok`,
    cancel_url: `${baseUrl}/settings?zahlung=abgebrochen`,
  });
  await audit(ctx.workspaceId, ctx.actor, "billing.checkout_started", "organization", org.id, { plan });
  return String(s.url);
}

export async function createPortalUrl(ctx: Ctx, baseUrl: string): Promise<string> {
  assertCan(ctx.role, "billing:manage");
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  if (!billingConfigured() || !org.stripeCustomerId) throw new UserError("Es gibt noch kein Abo, das du verwalten könntest.");
  const s = await stripePost("billing_portal/sessions", { customer: org.stripeCustomerId, return_url: `${baseUrl}/settings` });
  return String(s.url);
}
