import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { newToken, sha256 } from "@/lib/crypto";
import type { Ctx } from "@/lib/ctx";
import { UserError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { createLead } from "@/server/crm";
import { systemCtx } from "@/server/accounts";
import { getCredentials, saveCredentials } from "@/server/integrations/store";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";

const PROVIDER = "inbound_webhook";

/** Erzeugt einen neuen Token. Er wird nur einmal angezeigt, gespeichert wird nur der Hash. */
export async function createInboundToken(ctx: Ctx): Promise<string> {
  const token = `sol_${newToken(24)}`;
  await saveCredentials(ctx, PROVIDER, { tokenHash: sha256(token) }, { prefix: token.slice(0, 8), rotatedAt: new Date().toISOString() });
  return token;
}

const payload = z
  .object({
    name: z.string().trim().max(200).optional(),
    email: z.string().trim().email().max(320).optional(),
    phone: z.string().trim().max(60).optional(),
    company: z.string().trim().max(200).optional(),
    notes: z.string().trim().max(5000).optional(),
    source: z.string().trim().max(80).optional(),
    /** Das sendende System bestätigt, dass die Person Marketing-E-Mails zugestimmt hat. */
    consent: z.boolean().optional(),
  })
  .refine((v) => v.name || v.email, { message: "Bitte sende mindestens name oder email." });

export class InboundAuthError extends Error {}

export async function receiveInboundLead(workspaceId: string, token: string | null, body: unknown, ip: string) {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) throw new InboundAuthError("Nicht gefunden.");
  const pre = await rateLimit(`inbound-ip:${ip}`, 300, 60_000);
  if (!pre.ok) throw new UserError("Zu viele Anfragen. Bitte versuche es später erneut.");

  const creds = token ? await getCredentials<{ tokenHash: string }>(workspaceId, PROVIDER) : null;
  const given = Buffer.from(sha256(token ?? ""), "hex");
  const expected = Buffer.from(creds?.tokenHash ?? "", "hex");
  if (!creds || given.length !== expected.length || !timingSafeEqual(given, expected)) throw new InboundAuthError("Ungültiger Token.");

  const rl = await rateLimit(`inbound:${workspaceId}`, 120, 60_000);
  if (!rl.ok) throw new UserError("Zu viele Anfragen. Bitte versuche es später erneut.");

  const parsed = payload.safeParse(body);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Ungültige Daten.");
  const d = parsed.data;

  const [ws] = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId)).limit(1);
  if (!ws) throw new InboundAuthError("Nicht gefunden.");

  const ctx = await systemCtx(workspaceId, { type: "public" });
  const consent = d.consent === true;
  const { lead, created } = await createLead(
    ctx,
    { name: d.name || d.email!, email: d.email, phone: d.phone || undefined, company: d.company || undefined, source: d.source ? `Webhook: ${d.source}` : "Webhook", notes: d.notes || undefined },
    { consent: { granted: consent, text: "Einwilligung vom sendenden System gemeldet (eingehender Webhook).", source: "webhook", ip }, upsertByEmail: true },
  );
  return { leadId: lead.id, created };
}
