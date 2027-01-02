import { and, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { UserError } from "@/lib/errors";
import { creditsFor, getPlan } from "@/lib/plans";
import { getLlm, MODELS, type LlmRequest, type LlmResponse } from "./client";

function monthStart(d = new Date()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export async function usageSummary(organizationId: string) {
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)).limit(1);
  const plan = getPlan(org.plan);
  const [row] = await db
    .select({ credits: sql<number>`coalesce(sum(${schema.aiUsage.credits}),0)::int`, input: sql<number>`coalesce(sum(${schema.aiUsage.inputTokens}),0)::int`, output: sql<number>`coalesce(sum(${schema.aiUsage.outputTokens}),0)::int` })
    .from(schema.aiUsage)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.aiUsage.workspaceId))
    .where(and(eq(schema.workspaces.organizationId, organizationId), gte(schema.aiUsage.createdAt, monthStart())));
  const limit = plan.aiCreditsPerMonth + org.extraAiCredits;
  return { used: row.credits, limit, remaining: Math.max(0, limit - row.credits), percent: limit ? Math.min(100, Math.round((row.credits / limit) * 100)) : 100, plan, inputTokens: row.input, outputTokens: row.output };
}

export async function assertQuota(ctx: Ctx) {
  const u = await usageSummary(ctx.organizationId);
  if (u.remaining <= 0) {
    throw new UserError(`Dein KI-Kontingent für diesen Monat ist aufgebraucht (${u.used} von ${u.limit} Credits).`, "Du kannst Zusatzkontingent buchen oder in den nächsten Tarif wechseln.");
  }
  return u;
}

export type CallKind = "command" | "generate" | "agent" | "help";

/** Einziger Weg zum Modell: prüft Kontingent, ruft auf, bucht Verbrauch. */
export async function callModel(ctx: Ctx, kind: CallKind, req: Omit<LlmRequest, "model"> & { fast?: boolean }): Promise<LlmResponse> {
  const llm = getLlm();
  if (!llm) throw new UserError("Die KI ist noch nicht eingerichtet.", "Hinterlege ANTHROPIC_API_KEY in den Umgebungsvariablen (siehe ENVIRONMENT.md).");
  await assertQuota(ctx);
  const model = req.fast ? MODELS.fast() : MODELS.main();
  let res: LlmResponse;
  try {
    res = await llm.create({ ...req, model });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new UserError("Die KI-Anfrage ist fehlgeschlagen.", /rate|429|overload/i.test(msg) ? "Das Modell ist gerade ausgelastet. Versuche es in einer Minute erneut." : `Technische Details: ${msg.slice(0, 200)}`);
  }
  await db.insert(schema.aiUsage).values({
    workspaceId: ctx.workspaceId, userId: ctx.userId, kind, model,
    inputTokens: res.usage.input, outputTokens: res.usage.output, credits: creditsFor(res.usage.input, res.usage.output, !!req.fast),
  });
  return res;
}
