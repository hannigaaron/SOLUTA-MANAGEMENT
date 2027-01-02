import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decryptJson, encryptJson } from "@/lib/crypto";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";

/** Speichert Zugangsdaten verschlüsselt. Rückgabe an das Frontend enthält nie Geheimnisse. */
export async function saveCredentials(ctx: Ctx, provider: string, credentials: Record<string, unknown>, meta: Record<string, unknown> = {}) {
  assertCan(ctx.role, "integrations:manage");
  const enc = encryptJson(credentials);
  await db
    .insert(schema.integrations)
    .values({ workspaceId: ctx.workspaceId, provider, credentialsEnc: enc, meta, status: "connected", lastCheckedAt: new Date() })
    .onConflictDoUpdate({
      target: [schema.integrations.workspaceId, schema.integrations.provider],
      set: { credentialsEnc: enc, meta, status: "connected", lastError: null, lastCheckedAt: new Date() },
    });
  await audit(ctx.workspaceId, ctx.actor, "integration.connected", "integration", provider);
}

export async function getCredentials<T = Record<string, unknown>>(workspaceId: string, provider: string): Promise<T | null> {
  const [row] = await db.select().from(schema.integrations).where(and(eq(schema.integrations.workspaceId, workspaceId), eq(schema.integrations.provider, provider))).limit(1);
  if (!row?.credentialsEnc || row.status === "revoked") return null;
  return decryptJson<T>(row.credentialsEnc);
}

export async function listIntegrations(ctx: Ctx) {
  const rows = await db.select().from(schema.integrations).where(eq(schema.integrations.workspaceId, ctx.workspaceId));
  // credentialsEnc bewusst entfernt
  return rows.map(({ credentialsEnc: _omit, ...rest }) => rest);
}

export async function disconnect(ctx: Ctx, provider: string) {
  assertCan(ctx.role, "integrations:manage");
  await db.delete(schema.integrations).where(and(eq(schema.integrations.workspaceId, ctx.workspaceId), eq(schema.integrations.provider, provider)));
  await audit(ctx.workspaceId, ctx.actor, "integration.disconnected", "integration", provider);
}

export async function markStatus(workspaceId: string, provider: string, status: "connected" | "error", error?: string) {
  await db.update(schema.integrations).set({ status, lastError: error ?? null, lastCheckedAt: new Date() }).where(and(eq(schema.integrations.workspaceId, workspaceId), eq(schema.integrations.provider, provider)));
}

/** Stand einer Verbindung für die Oberfläche. Enthält nie Geheimnisse. */
export async function connectionStatus(ctx: Ctx, provider: string) {
  const row = (await listIntegrations(ctx)).find((r) => r.provider === provider);
  return row ? { connected: true as const, meta: row.meta as Record<string, unknown>, status: row.status, lastCheckedAt: row.lastCheckedAt, lastError: row.lastError } : { connected: false as const };
}
