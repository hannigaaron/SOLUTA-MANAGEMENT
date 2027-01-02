import { registrationAlwaysOpen } from "@/lib/edition";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { hashPassword, newToken, sha256, verifyPassword } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { audit } from "@/lib/audit";
import type { Ctx } from "@/lib/ctx";
import type { Role } from "@/lib/rbac";
import { getPlan } from "@/lib/plans";

export const SESSION_DAYS = 30;

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Bitte gib deinen Namen an.").max(120),
  email: z.string().trim().toLowerCase().email("Bitte gib eine gültige E-Mail-Adresse an."),
  password: z.string().min(10, "Das Passwort braucht mindestens 10 Zeichen.").max(200),
  workspaceName: z.string().trim().min(2, "Bitte gib den Namen deines Unternehmens an.").max(120),
});

export const DEFAULT_STAGES: { name: string; kind: "open" | "won" | "lost" }[] = [
  { name: "Neuer Lead", kind: "open" },
  { name: "Kontaktiert", kind: "open" },
  { name: "Interessiert", kind: "open" },
  { name: "Beratung gebucht", kind: "open" },
  { name: "Angebot erstellt", kind: "open" },
  { name: "Kunde gewonnen", kind: "won" },
  { name: "Verloren", kind: "lost" },
];

export function slugify(input: string): string {
  const s = input
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || "unternehmen";
}

async function uniqueWorkspaceSlug(base: string): Promise<string> {
  const root = slugify(base);
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? root : `${root}-${newToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
    const [hit] = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).where(eq(schema.workspaces.slug, candidate)).limit(1);
    if (!hit) return candidate;
  }
  throw new Error("Kein freier Workspace-Name gefunden.");
}

export async function createSession(userId: string) {
  const token = newToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(schema.sessions).values({ userId, tokenHash: sha256(token), expiresAt });
  return { token, expiresAt };
}

export async function destroySession(token: string) {
  await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
}

export async function userFromSession(token: string | undefined | null) {
  if (!token) return null;
  const [row] = await db
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/** Darf sich jemand ohne Einladung registrieren? In der Shop-Edition nur, solange es noch kein Konto gibt. */
export async function registrationOpen(): Promise<boolean> {
  if (registrationAlwaysOpen()) return true;
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  return !u;
}

/** Legt Nutzer, Organisation, Workspace, Inhaber-Mitgliedschaft und Standard-Pipeline in einer Transaktion an. */
export async function registerAccount(input: z.input<typeof registerSchema>) {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const { name, email, password, workspaceName } = parsed.data;

  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing) throw new UserError("Mit dieser E-Mail-Adresse gibt es bereits ein Konto.", "Melde dich an oder nutze eine andere Adresse.");

  const passwordHash = await hashPassword(password);
  const slug = await uniqueWorkspaceSlug(workspaceName);

  const result = await db.transaction(async (tx) => {
    const [user] = await tx.insert(schema.users).values({ name, email, passwordHash }).returning();
    const [org] = await tx.insert(schema.organizations).values({ name: workspaceName }).returning();
    const [ws] = await tx.insert(schema.workspaces).values({ organizationId: org.id, name: workspaceName, slug }).returning();
    await tx.insert(schema.memberships).values({ userId: user.id, workspaceId: ws.id, role: "owner" });
    await tx.insert(schema.pipelineStages).values(DEFAULT_STAGES.map((s, i) => ({ workspaceId: ws.id, name: s.name, kind: s.kind, position: i })));
    return { user, org, ws };
  });
  await audit(result.ws.id, { type: "user", id: result.user.id }, "account.registered", "workspace", result.ws.id);
  const session = await createSession(result.user.id);
  return { userId: result.user.id, workspaceId: result.ws.id, session };
}

export async function login(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Gleiche Antwortzeit und gleiche Meldung, ob die Adresse existiert oder nicht.
  const ok = user ? await verifyPassword(password, user.passwordHash) : (await verifyPassword(password, "scrypt$AAAA$AAAA"), false);
  if (!user || !ok) throw new UserError("E-Mail oder Passwort stimmt nicht.");
  const session = await createSession(user.id);
  return { userId: user.id, session };
}

export async function listWorkspacesForUser(userId: string) {
  return db
    .select({
      id: schema.workspaces.id,
      name: schema.workspaces.name,
      slug: schema.workspaces.slug,
      role: schema.memberships.role,
      organizationId: schema.workspaces.organizationId,
      profile: schema.workspaces.profile,
      onboardingCompleted: schema.workspaces.onboardingCompleted,
    })
    .from(schema.memberships)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.memberships.workspaceId))
    .where(eq(schema.memberships.userId, userId))
    .orderBy(schema.workspaces.createdAt);
}

/**
 * Einziger Weg, einen Ctx zu erzeugen: Mitgliedschaft muss existieren.
 * Wirft, wenn der Nutzer kein Mitglied des Workspaces ist (Tenant-Isolation).
 */
export async function buildCtx(userId: string, workspaceId: string): Promise<Ctx | null> {
  const [row] = await db
    .select({ role: schema.memberships.role, organizationId: schema.workspaces.organizationId })
    .from(schema.memberships)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.memberships.workspaceId))
    .where(and(eq(schema.memberships.userId, userId), eq(schema.memberships.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return null;
  return { userId, workspaceId, organizationId: row.organizationId, role: row.role as Role, actor: { type: "user", id: userId } };
}

/** Ctx für Systemprozesse (Job-Worker, Webhooks). Role "admin" ist nur intern, nie über Nutzereingaben erreichbar. */
export async function systemCtx(workspaceId: string, actor: Ctx["actor"] = { type: "system" }): Promise<Ctx> {
  const [ws] = await db.select({ organizationId: schema.workspaces.organizationId }).from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId)).limit(1);
  if (!ws) throw new Error("Workspace nicht gefunden.");
  return { userId: null, workspaceId, organizationId: ws.organizationId, role: "admin", actor };
}

export async function createWorkspaceInOrg(ctx: Ctx, name: string) {
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  const existing = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).where(eq(schema.workspaces.organizationId, org.id));
  if (existing.length >= plan.maxWorkspaces) {
    throw new UserError(`Dein Tarif ${plan.name} erlaubt ${plan.maxWorkspaces} Unternehmen.`, "Wechsle in den Agency-Tarif, um mehrere Kundenunternehmen zu verwalten.");
  }
  if (!ctx.userId) throw new UserError("Nur Nutzer können Workspaces anlegen.");
  const slug = await uniqueWorkspaceSlug(name);
  const ws = await db.transaction(async (tx) => {
    const [w] = await tx.insert(schema.workspaces).values({ organizationId: org.id, name, slug }).returning();
    await tx.insert(schema.memberships).values({ userId: ctx.userId!, workspaceId: w.id, role: "owner" });
    await tx.insert(schema.pipelineStages).values(DEFAULT_STAGES.map((s, i) => ({ workspaceId: w.id, name: s.name, kind: s.kind, position: i })));
    return w;
  });
  await audit(ws.id, ctx.actor, "workspace.created", "workspace", ws.id);
  return ws;
}


/** Fordert einen Reset an. Antwortet immer gleich, damit keine Adressen erraten werden können. */
export async function requestPasswordReset(emailRaw: string, baseUrl: string): Promise<{ mailConfigured: boolean }> {
  const email = emailRaw.trim().toLowerCase();
  const { sendSystemMail } = await import("@/server/mail");
  const configured = Boolean(process.env.SMTP_URL && process.env.MAIL_FROM);
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!user) return { mailConfigured: configured };
  const token = newToken(32);
  await db.insert(schema.passwordResets).values({ userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60 * 60_000) });
  await sendSystemMail(user.email, "Passwort zurücksetzen", `Hallo ${user.name},\n\nüber diesen Link setzt du dein Passwort zurück (60 Minuten gültig, einmalig):\n${baseUrl}/reset/${token}\n\nHast du das nicht angefordert, ignoriere diese Mail.`);
  return { mailConfigured: configured };
}

export async function resetPassword(token: string, newPassword: string) {
  if (newPassword.length < 10) throw new UserError("Das Passwort braucht mindestens 10 Zeichen.");
  if (newPassword.length > 200) throw new UserError("Das Passwort ist zu lang.");
  const hash = sha256(token);
  const [row] = await db.select().from(schema.passwordResets).where(and(eq(schema.passwordResets.tokenHash, hash), gt(schema.passwordResets.expiresAt, new Date()))).limit(1);
  if (!row || row.usedAt) throw new UserError("Der Link ist ungültig oder abgelaufen.", "Fordere einen neuen Link an.");
  // atomar beanspruchen
  const claimed = await db.update(schema.passwordResets).set({ usedAt: new Date() }).where(and(eq(schema.passwordResets.id, row.id), sql`${schema.passwordResets.usedAt} is null`)).returning({ id: schema.passwordResets.id });
  if (!claimed[0]) throw new UserError("Der Link ist ungültig oder abgelaufen.");
  await db.update(schema.users).set({ passwordHash: await hashPassword(newPassword) }).where(eq(schema.users.id, row.userId));
  // alle Sitzungen beenden
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, row.userId));
}
