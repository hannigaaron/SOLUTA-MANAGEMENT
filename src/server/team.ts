import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan, ROLES, type Role } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { newToken, sha256, hashPassword } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { getPlan } from "@/lib/plans";
import { createSession } from "@/server/accounts";
import { z } from "zod";

export async function listMembers(ctx: Ctx) {
  return db
    .select({ userId: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.memberships.role })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(eq(schema.memberships.workspaceId, ctx.workspaceId));
}

export async function listInvitations(ctx: Ctx) {
  return db.select().from(schema.invitations).where(and(eq(schema.invitations.workspaceId, ctx.workspaceId), isNull(schema.invitations.acceptedAt), gt(schema.invitations.expiresAt, new Date())));
}

async function seatsUsed(organizationId: string) {
  const rows = await db.execute(sql`select count(distinct m.user_id)::int as n from memberships m join workspaces w on w.id = m.workspace_id where w.organization_id = ${organizationId}`);
  return (rows.rows[0] as { n: number }).n;
}

export async function inviteMember(ctx: Ctx, emailRaw: string, role: Role) {
  assertCan(ctx.role, "team:manage");
  const email = z.string().email().safeParse(emailRaw.trim().toLowerCase());
  if (!email.success) throw new UserError("Bitte gib eine gültige E-Mail-Adresse an.");
  if (!ROLES.includes(role) || role === "owner") throw new UserError("Diese Rolle kann nicht vergeben werden.");
  if (role === "admin" && ctx.role !== "owner") throw new UserError("Nur der Inhaber kann Admins ernennen.");
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  if (!plan.features.team) throw new UserError(`Teamfunktionen sind ab dem Pro-Tarif verfügbar (aktuell: ${plan.name}).`);
  const used = await seatsUsed(ctx.organizationId);
  const pending = (await listInvitations(ctx)).length;
  if (used + pending >= plan.maxSeats) throw new UserError(`Dein Tarif ${plan.name} erlaubt ${plan.maxSeats} Nutzer.`);
  const token = newToken(24);
  await db.insert(schema.invitations).values({ workspaceId: ctx.workspaceId, email: email.data, role, tokenHash: sha256(token), invitedBy: ctx.userId, expiresAt: new Date(Date.now() + 7 * 86400_000) });
  await audit(ctx.workspaceId, ctx.actor, "team.invited", "invitation", email.data, { role });
  const [ws] = await db.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId)).limit(1);
  const { sendSystemMail } = await import("@/server/mail");
  const base = process.env.APP_URL || "http://localhost:3000";
  const mail = await sendSystemMail(email.data, `Einladung zu ${ws.name} auf Soluta`, `Du wurdest zu ${ws.name} auf Soluta eingeladen.\n\nAnnehmen (7 Tage gültig, einmalig):\n${base}/invite/${token}`);
  return { token, mailSent: mail.sent, mailReason: mail.reason };
}

export async function invitationInfo(token: string) {
  const [inv] = await db
    .select({ id: schema.invitations.id, email: schema.invitations.email, role: schema.invitations.role, workspaceName: schema.workspaces.name, workspaceId: schema.workspaces.id })
    .from(schema.invitations)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.invitations.workspaceId))
    .where(and(eq(schema.invitations.tokenHash, sha256(token)), isNull(schema.invitations.acceptedAt), gt(schema.invitations.expiresAt, new Date())))
    .limit(1);
  return inv ?? null;
}

/** Bestehender Nutzer nimmt eine Einladung an. Die E-Mail-Adresse muss zur Einladung passen. */
export async function acceptInvitation(userId: string, token: string) {
  const inv = await invitationInfo(token);
  if (!inv) throw new UserError("Diese Einladung ist ungültig oder abgelaufen.");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (user.email.toLowerCase() !== inv.email.toLowerCase()) throw new UserError(`Die Einladung gilt für ${inv.email}. Melde dich mit dieser Adresse an.`);
  await db.insert(schema.memberships).values({ userId, workspaceId: inv.workspaceId, role: inv.role }).onConflictDoNothing();
  await db.update(schema.invitations).set({ acceptedAt: new Date() }).where(eq(schema.invitations.id, inv.id));
  await audit(inv.workspaceId, { type: "user", id: userId }, "team.joined", "user", userId, { role: inv.role });
  return inv.workspaceId;
}

/** Neuer Nutzer registriert sich über eine Einladung (ohne eigene Organisation). */
export async function registerViaInvitation(token: string, name: string, password: string) {
  const inv = await invitationInfo(token);
  if (!inv) throw new UserError("Diese Einladung ist ungültig oder abgelaufen.");
  if (name.trim().length < 2) throw new UserError("Bitte gib deinen Namen an.");
  if (password.length < 10) throw new UserError("Das Passwort braucht mindestens 10 Zeichen.");
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, inv.email.toLowerCase())).limit(1);
  if (existing) throw new UserError("Für diese Adresse gibt es schon ein Konto. Bitte melde dich an.");
  const [user] = await db.insert(schema.users).values({ name: name.trim(), email: inv.email.toLowerCase(), passwordHash: await hashPassword(password) }).returning();
  await acceptInvitation(user.id, token);
  return { userId: user.id, workspaceId: inv.workspaceId, session: await createSession(user.id) };
}

export async function changeRole(ctx: Ctx, userId: string, role: Role) {
  assertCan(ctx.role, "team:manage");
  if (role === "owner" || !ROLES.includes(role)) throw new UserError("Diese Rolle kann nicht vergeben werden.");
  const [target] = await db.select().from(schema.memberships).where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.workspaceId, ctx.workspaceId))).limit(1);
  if (!target) throw new UserError("Mitglied nicht gefunden.");
  if (target.role === "owner") throw new UserError("Die Rolle des Inhabers kann nicht geändert werden.");
  if ((role === "admin" || target.role === "admin") && ctx.role !== "owner") throw new UserError("Nur der Inhaber kann Admin-Rechte ändern.");
  await db.update(schema.memberships).set({ role }).where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "team.role_changed", "user", userId, { role });
}

export async function removeMember(ctx: Ctx, userId: string) {
  assertCan(ctx.role, "team:manage");
  const [target] = await db.select().from(schema.memberships).where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.workspaceId, ctx.workspaceId))).limit(1);
  if (!target) throw new UserError("Mitglied nicht gefunden.");
  if (target.role === "owner") throw new UserError("Der Inhaber kann nicht entfernt werden.");
  if (target.role === "admin" && ctx.role !== "owner") throw new UserError("Nur der Inhaber kann Admins entfernen.");
  await db.delete(schema.memberships).where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "team.removed", "user", userId);
}
