import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { buildCtx } from "@/server/accounts";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
export const TOKEN_PREFIX = "slt_";
const MAX_TOKENS = 10;

/** Erzeugt einen Schlüssel. Der Klartext wird genau einmal zurückgegeben und nie gespeichert. */
export async function createApiToken(ctx: Ctx, name: string): Promise<string> {
  assertCan(ctx.role, "integrations:manage");
  if (!ctx.userId) throw new UserError("Nur Nutzer können Schlüssel erzeugen.");
  const n = name.trim();
  if (!n) throw new UserError("Bitte gib dem Schlüssel einen Namen, zum Beispiel Claude.");
  const active = await db.select({ id: schema.apiTokens.id }).from(schema.apiTokens).where(and(eq(schema.apiTokens.workspaceId, ctx.workspaceId), isNull(schema.apiTokens.revokedAt)));
  if (active.length >= MAX_TOKENS) throw new UserError(`Du kannst höchstens ${MAX_TOKENS} Schlüssel gleichzeitig haben.`, "Widerrufe nicht mehr benötigte Schlüssel.");
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  await db.insert(schema.apiTokens).values({ workspaceId: ctx.workspaceId, userId: ctx.userId, name: n.slice(0, 80), tokenHash: hash(token) });
  await audit(ctx.workspaceId, ctx.actor, "api_token.created", "api_token", n.slice(0, 80));
  return token;
}

export async function listApiTokens(ctx: Ctx) {
  assertCan(ctx.role, "integrations:manage");
  return db.select({ id: schema.apiTokens.id, name: schema.apiTokens.name, lastUsedAt: schema.apiTokens.lastUsedAt, revokedAt: schema.apiTokens.revokedAt, createdAt: schema.apiTokens.createdAt })
    .from(schema.apiTokens).where(eq(schema.apiTokens.workspaceId, ctx.workspaceId)).orderBy(desc(schema.apiTokens.createdAt));
}

export async function revokeApiToken(ctx: Ctx, id: string) {
  assertCan(ctx.role, "integrations:manage");
  await db.update(schema.apiTokens).set({ revokedAt: new Date() }).where(and(eq(schema.apiTokens.id, id), eq(schema.apiTokens.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "api_token.revoked", "api_token", id);
}

/** Schlüssel prüfen. Der Zugriff hat genau die Rechte des Nutzers, der den Schlüssel erzeugt hat, und nur in diesem Unternehmen. */
export async function authenticateToken(token: string): Promise<Ctx | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const [row] = await db.select().from(schema.apiTokens).where(and(eq(schema.apiTokens.tokenHash, hash(token)), isNull(schema.apiTokens.revokedAt))).limit(1);
  if (!row) return null;
  const ctx = await buildCtx(row.userId, row.workspaceId);
  if (!ctx) return null;
  void db.update(schema.apiTokens).set({ lastUsedAt: new Date() }).where(eq(schema.apiTokens.id, row.id)).catch(() => {});
  return ctx;
}
