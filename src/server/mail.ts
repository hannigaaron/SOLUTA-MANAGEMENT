import nodemailer, { type Transporter } from "nodemailer";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { UserError } from "@/lib/errors";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { getCredentials } from "@/server/integrations/store";

type SmtpCreds = { url: string; from: string };

let override: Transporter | null = null;
/** Nur für Tests. */
export function setMailTransportForTests(t: Transporter | null) {
  override = t;
}

export async function mailConfig(workspaceId: string): Promise<{ transporter: Transporter; from: string } | null> {
  const creds = await getCredentials<SmtpCreds>(workspaceId, "smtp");
  const url = creds?.url ?? process.env.SMTP_URL;
  const from = creds?.from ?? process.env.MAIL_FROM;
  if (override) return { transporter: override, from: from ?? "test@soluta.local" };
  if (!url || !from) return null;
  return { transporter: nodemailer.createTransport(url), from };
}

export async function emailConfigured(workspaceId: string) {
  return (await mailConfig(workspaceId)) !== null;
}

export async function verifySmtp(url: string) {
  const t = nodemailer.createTransport(url);
  await t.verify();
}

/**
 * Regeln für Versand:
 * - status muss "approved" sein (Freigabe durch Nutzer oder durch ausdrücklich konfigurierten Auto-Versand)
 * - Marketing-Mails nur mit dokumentierter Einwilligung des Leads
 * - Ohne konfigurierten Provider wird NICHT versendet; die Nachricht bleibt freigegeben im Postausgang.
 */
export async function dispatchMessage(workspaceId: string, messageId: string): Promise<{ sent: boolean; reason?: string }> {
  const [msg] = await db.select().from(schema.outboundMessages).where(and(eq(schema.outboundMessages.id, messageId), eq(schema.outboundMessages.workspaceId, workspaceId))).limit(1);
  if (!msg) throw new UserError("Nachricht nicht gefunden.");
  if (msg.status === "sent") return { sent: true };
  if (msg.status !== "approved") return { sent: false, reason: "Nachricht ist nicht freigegeben." };

  if (msg.purpose === "marketing") {
    const [lead] = msg.leadId ? await db.select().from(schema.leads).where(and(eq(schema.leads.id, msg.leadId), eq(schema.leads.workspaceId, workspaceId))).limit(1) : [];
    if (!lead?.marketingConsent) {
      await db.update(schema.outboundMessages).set({ status: "failed", error: "Keine dokumentierte Einwilligung für Marketing-E-Mails." }).where(eq(schema.outboundMessages.id, msg.id));
      return { sent: false, reason: "Keine dokumentierte Einwilligung für Marketing-E-Mails." };
    }
  }
  const cfg = await mailConfig(workspaceId);
  if (!cfg) {
    const reason = "Kein E-Mail-Versand eingerichtet. Verbinde unter Integrationen einen SMTP-Zugang.";
    await db.update(schema.outboundMessages).set({ error: reason }).where(eq(schema.outboundMessages.id, msg.id));
    return { sent: false, reason };
  }
  try {
    await cfg.transporter.sendMail({ from: cfg.from, to: msg.toEmail, subject: msg.subject, text: msg.body });
    await db.update(schema.outboundMessages).set({ status: "sent", sentAt: new Date(), error: null }).where(eq(schema.outboundMessages.id, msg.id));
    if (msg.leadId) await db.insert(schema.leadActivities).values({ workspaceId, leadId: msg.leadId, type: "email", summary: `E-Mail gesendet: ${msg.subject}`, data: { messageId: msg.id } });
    return { sent: true };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    await db.update(schema.outboundMessages).set({ status: "failed", error: reason }).where(eq(schema.outboundMessages.id, msg.id));
    return { sent: false, reason };
  }
}

export async function createDraft(
  workspaceId: string,
  input: { leadId?: string | null; toEmail: string; subject: string; body: string; purpose?: "transactional" | "marketing"; createdBy: string; runId?: string },
) {
  const [row] = await db.insert(schema.outboundMessages).values({ workspaceId, ...input, leadId: input.leadId ?? null, purpose: input.purpose ?? "transactional", status: "draft" }).returning();
  return row;
}

export async function approveAndSend(ctx: Ctx, messageId: string) {
  assertCan(ctx.role, "approvals:decide");
  const res = await db
    .update(schema.outboundMessages)
    .set({ status: "approved", approvedBy: ctx.userId })
    .where(and(eq(schema.outboundMessages.id, messageId), eq(schema.outboundMessages.workspaceId, ctx.workspaceId), eq(schema.outboundMessages.status, "draft")))
    .returning({ id: schema.outboundMessages.id });
  if (!res[0]) {
    const [existing] = await db.select({ status: schema.outboundMessages.status }).from(schema.outboundMessages).where(and(eq(schema.outboundMessages.id, messageId), eq(schema.outboundMessages.workspaceId, ctx.workspaceId))).limit(1);
    if (!existing) throw new UserError("Nachricht nicht gefunden.");
    if (existing.status !== "approved") throw new UserError("Diese Nachricht kann nicht mehr freigegeben werden.");
  }
  await audit(ctx.workspaceId, ctx.actor, "message.approved", "message", messageId);
  return dispatchMessage(ctx.workspaceId, messageId);
}

export async function rejectMessage(ctx: Ctx, messageId: string) {
  assertCan(ctx.role, "approvals:decide");
  await db.update(schema.outboundMessages).set({ status: "rejected" }).where(and(eq(schema.outboundMessages.id, messageId), eq(schema.outboundMessages.workspaceId, ctx.workspaceId), eq(schema.outboundMessages.status, "draft")));
}

export async function updateDraft(ctx: Ctx, messageId: string, subject: string, body: string) {
  assertCan(ctx.role, "crm:write");
  await db.update(schema.outboundMessages).set({ subject: subject.slice(0, 300), body: body.slice(0, 20000) }).where(and(eq(schema.outboundMessages.id, messageId), eq(schema.outboundMessages.workspaceId, ctx.workspaceId), eq(schema.outboundMessages.status, "draft")));
}


/** Systemmails (Einladung, Passwort-Reset) über die Plattform-SMTP-Konfiguration (SMTP_URL, MAIL_FROM). */
export async function sendSystemMail(to: string, subject: string, text: string): Promise<{ sent: boolean; reason?: string }> {
  const url = process.env.SMTP_URL;
  const from = process.env.MAIL_FROM;
  const transporter = override ?? (url && from ? nodemailer.createTransport(url) : null);
  if (!transporter) return { sent: false, reason: "Kein E-Mail-Versand eingerichtet (SMTP_URL und MAIL_FROM fehlen)." };
  try {
    await transporter.sendMail({ from: from ?? "test@soluta.local", to, subject, text });
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
