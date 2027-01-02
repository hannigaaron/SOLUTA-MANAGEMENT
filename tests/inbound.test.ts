import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { makeTenant, db, schema, resetRateLimits } from "./helpers";
import { rateLimit } from "@/lib/rate-limit";
import { createInboundToken, receiveInboundLead, InboundAuthError } from "@/server/inbound";
import { listLeads } from "@/server/crm";
import { getCredentials } from "@/server/integrations/store";
import { assertCan } from "@/lib/rbac";

beforeEach(async () => {
  await resetRateLimits();
});

describe("Rate-Limit mit gemeinsamem Speicher", () => {
  it("zählt in der Datenbank und sperrt nach dem Limit", async () => {
    for (let i = 0; i < 3; i++) expect((await rateLimit("t:a", 3, 60_000)).ok).toBe(true);
    const r = await rateLimit("t:a", 3, 60_000);
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBeGreaterThan(0);
    const [row] = await db.select().from(schema.rateLimits).where(eq(schema.rateLimits.key, "t:a"));
    expect(row.count).toBe(4);
  });
  it("trennt Schlüssel und öffnet nach Ablauf des Fensters wieder", async () => {
    await rateLimit("t:b", 1, 60_000);
    expect((await rateLimit("t:b", 1, 60_000)).ok).toBe(false);
    expect((await rateLimit("t:c", 1, 60_000)).ok).toBe(true);
    await db.update(schema.rateLimits).set({ resetAt: new Date(Date.now() - 1000) }).where(eq(schema.rateLimits.key, "t:b"));
    expect((await rateLimit("t:b", 1, 60_000)).ok).toBe(true);
  });
  it("zählt parallele Anfragen exakt", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => rateLimit("t:p", 4, 60_000)));
    expect(results.filter((r) => r.ok)).toHaveLength(4);
  });
});

describe("Eingehender Webhook", () => {
  it("legt mit gültigem Token einen Lead an und speichert nur den Hash", async () => {
    const t = await makeTenant();
    const token = await createInboundToken(t.ctx);
    const creds = await getCredentials<{ tokenHash: string }>(t.ctx.workspaceId, "inbound_webhook");
    expect(JSON.stringify(creds)).not.toContain(token);
    const r = await receiveInboundLead(t.ctx.workspaceId, token, { name: "Max Mustermann", email: "max@beispiel.de", source: "Zapier", consent: true }, "1.2.3.4");
    expect(r.created).toBe(true);
    const leads = await listLeads(t.ctx);
    expect(leads).toHaveLength(1);
    expect(leads[0].source).toBe("Webhook: Zapier");
    expect(leads[0].marketingConsent).toBe(true);
    const log = await db.select().from(schema.consentLog).where(eq(schema.consentLog.workspaceId, t.ctx.workspaceId));
    expect(log[0].source).toBe("webhook");
  });
  it("legt ohne consent keine Marketing-Einwilligung an und führt doppelte E-Mails zusammen", async () => {
    const t = await makeTenant();
    const token = await createInboundToken(t.ctx);
    const a = await receiveInboundLead(t.ctx.workspaceId, token, { email: "doppelt@beispiel.de" }, "1.2.3.4");
    const b = await receiveInboundLead(t.ctx.workspaceId, token, { email: "doppelt@beispiel.de" }, "1.2.3.4");
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.leadId).toBe(a.leadId);
    const leads = await listLeads(t.ctx);
    expect(leads).toHaveLength(1);
    expect(leads[0].marketingConsent).toBe(false);
  });
  it("lehnt fehlenden, falschen und fremden Token ab", async () => {
    const t = await makeTenant("A");
    const other = await makeTenant("B");
    const token = await createInboundToken(t.ctx);
    await expect(receiveInboundLead(t.ctx.workspaceId, null, { name: "X" }, "1.1.1.1")).rejects.toBeInstanceOf(InboundAuthError);
    await expect(receiveInboundLead(t.ctx.workspaceId, "sol_falsch", { name: "X" }, "1.1.1.1")).rejects.toBeInstanceOf(InboundAuthError);
    // Token von Workspace A funktioniert nicht für Workspace B (Mandantentrennung)
    await createInboundToken(other.ctx);
    await expect(receiveInboundLead(other.ctx.workspaceId, token, { name: "X" }, "1.1.1.1")).rejects.toBeInstanceOf(InboundAuthError);
    expect(await listLeads(other.ctx)).toHaveLength(0);
  });
  it("macht den alten Token nach der Rotation ungültig und prüft Eingaben", async () => {
    const t = await makeTenant();
    const old = await createInboundToken(t.ctx);
    const fresh = await createInboundToken(t.ctx);
    await expect(receiveInboundLead(t.ctx.workspaceId, old, { name: "X" }, "1.1.1.1")).rejects.toBeInstanceOf(InboundAuthError);
    await expect(receiveInboundLead(t.ctx.workspaceId, fresh, {}, "1.1.1.1")).rejects.toThrow(/name oder email/);
    await expect(receiveInboundLead(t.ctx.workspaceId, fresh, { email: "kein-mail" }, "1.1.1.1")).rejects.toThrow();
  });
  it("begrenzt die Anfragen pro Workspace", async () => {
    const t = await makeTenant();
    const token = await createInboundToken(t.ctx);
    await db.insert(schema.rateLimits).values({ key: `inbound:${t.ctx.workspaceId}`, count: 120, resetAt: new Date(Date.now() + 60_000) });
    await expect(receiveInboundLead(t.ctx.workspaceId, token, { name: "X" }, "9.9.9.9")).rejects.toThrow(/Zu viele/);
  });
  it("erlaubt nur Admins, Tokens zu erzeugen", async () => {
    const t = await makeTenant();
    expect(() => assertCan("viewer", "integrations:manage")).toThrow();
    await expect(createInboundToken({ ...t.ctx, role: "member" })).rejects.toThrow();
  });
});
