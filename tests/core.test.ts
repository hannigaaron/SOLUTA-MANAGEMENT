import { describe, it, expect, beforeEach } from "vitest";
import { makeTenant, db, schema, resetRateLimits } from "./helpers";
import { eq } from "drizzle-orm";
import { buildCtx, login, registerAccount, userFromSession, destroySession, createWorkspaceInOrg } from "@/server/accounts";
import { createLead, getLead, listLeads, moveLead, listStages, leadDetail, updateLead, createTask, listOpenTasks } from "@/server/crm";
import { assertCan, can } from "@/lib/rbac";
import { encryptJson, decryptJson, hashPassword, verifyPassword } from "@/lib/crypto";
import { saveCredentials, getCredentials, listIntegrations } from "@/server/integrations/store";
import { UserError } from "@/lib/errors";

beforeEach(() => resetRateLimits());

describe("Registrierung und Login", () => {
  it("legt Konto, Workspace, Owner-Mitgliedschaft und Standard-Pipeline an", async () => {
    const t = await makeTenant();
    const stages = await listStages(t.ctx);
    expect(stages.map((s) => s.name)).toContain("Kunde gewonnen");
    expect(t.ctx.role).toBe("owner");
    const user = await userFromSession(t.session.token);
    expect(user?.email).toBe(t.email);
  });
  it("lehnt doppelte E-Mail und kurze Passwörter ab", async () => {
    const t = await makeTenant();
    await expect(registerAccount({ name: "X Y", email: t.email, password: "passwort-12345", workspaceName: "Neu" })).rejects.toThrow(/bereits ein Konto/);
    await expect(registerAccount({ name: "X Y", email: "neu@example.com", password: "kurz", workspaceName: "Neu" })).rejects.toThrow(/10 Zeichen/);
  });
  it("Login: richtiges Passwort ok, falsches nicht, Session lässt sich beenden", async () => {
    const t = await makeTenant();
    const ok = await login(t.email, "passwort-12345");
    expect((await userFromSession(ok.session.token))?.id).toBe(t.userId);
    await expect(login(t.email, "falsch-falsch-1")).rejects.toThrow(/stimmt nicht/);
    await expect(login("unbekannt@example.com", "irgendwas-123")).rejects.toThrow(/stimmt nicht/);
    await destroySession(ok.session.token);
    expect(await userFromSession(ok.session.token)).toBeNull();
  });
  it("speichert Passwörter nur als Hash", async () => {
    const t = await makeTenant();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, t.userId));
    expect(u.passwordHash).not.toContain("passwort-12345");
    expect(await verifyPassword("passwort-12345", u.passwordHash)).toBe(true);
  });
});

describe("Tenant-Isolation", () => {
  it("Nutzer ohne Mitgliedschaft bekommt keinen Ctx", async () => {
    const a = await makeTenant("A");
    const b = await makeTenant("B");
    expect(await buildCtx(a.userId, b.workspaceId)).toBeNull();
  });
  it("Leads, Details, Updates und Verschieben sind workspace-gebunden", async () => {
    const a = await makeTenant("A");
    const b = await makeTenant("B");
    const { lead } = await createLead(a.ctx, { name: "Max Muster", email: "max@example.com" });
    expect(await getLead(b.ctx, lead.id)).toBeNull();
    expect(await leadDetail(b.ctx, lead.id)).toBeNull();
    expect(await listLeads(b.ctx)).toHaveLength(0);
    await expect(updateLead(b.ctx, lead.id, { name: "Hack" })).rejects.toThrow(/nicht gefunden/);
    const stagesB = await listStages(b.ctx);
    await expect(moveLead(b.ctx, lead.id, stagesB[1].id)).rejects.toThrow(/nicht gefunden/);
    // fremde Phase im eigenen Lead
    const { lead: own } = await createLead(b.ctx, { name: "Eigener", email: "own@example.com" });
    const stagesA = await listStages(a.ctx);
    await expect(moveLead(b.ctx, own.id, stagesA[1].id)).rejects.toThrow(/Phase gibt es nicht/);
    await expect(createTask(b.ctx, { title: "x", leadId: lead.id })).rejects.toThrow(/nicht gefunden/);
  });
  it("gleiche E-Mail darf in verschiedenen Workspaces existieren, nicht doppelt im selben", async () => {
    const a = await makeTenant("A");
    const b = await makeTenant("B");
    await createLead(a.ctx, { name: "X", email: "gleich@example.com" });
    await createLead(b.ctx, { name: "X", email: "gleich@example.com" });
    await expect(createLead(a.ctx, { name: "Y", email: "GLEICH@example.com" })).rejects.toThrow(/existiert bereits/);
  });
});

describe("Rollen und Rechte", () => {
  it("Viewer darf nur lesen", async () => {
    const t = await makeTenant();
    const viewer = { ...t.ctx, role: "viewer" as const };
    await expect(createLead(viewer, { name: "X" })).rejects.toThrow(/keine Berechtigung/);
    expect(can("viewer", "read")).toBe(true);
    expect(can("member", "team:manage")).toBe(false);
    expect(can("admin", "workspace:delete")).toBe(false);
    expect(() => assertCan("manager", "billing:manage")).toThrow();
  });
});

describe("CRM", () => {
  it("Validierung, Aktivitätsverlauf, Phasenwechsel setzt customer_since", async () => {
    const t = await makeTenant();
    await expect(createLead(t.ctx, { name: "", email: "x" })).rejects.toThrow(UserError);
    await expect(createLead(t.ctx, { name: "Ok", email: "kaputt" })).rejects.toThrow(/E-Mail/);
    const { lead } = await createLead(t.ctx, { name: "Anna", email: "anna@example.com", source: "Instagram" });
    const stages = await listStages(t.ctx);
    const won = stages.find((s) => s.kind === "won")!;
    await moveLead(t.ctx, lead.id, won.id);
    const d = await leadDetail(t.ctx, lead.id);
    expect(d!.lead.customerSince).not.toBeNull();
    expect(d!.activities.map((a) => a.type)).toEqual(expect.arrayContaining(["created", "stage_changed"]));
    await createTask(t.ctx, { title: "Anrufen", leadId: lead.id });
    expect((await listOpenTasks(t.ctx)).map((x) => x.task.title)).toContain("Anrufen");
  });
});

describe("Verschlüsselung und Integrationen", () => {
  it("AES-GCM Roundtrip, Manipulation wird erkannt", () => {
    const enc = encryptJson({ token: "geheim" });
    expect(enc).not.toContain("geheim");
    expect(decryptJson<{ token: string }>(enc).token).toBe("geheim");
    const parts = enc.split(".");
    parts[3] = Buffer.from("manipuliert").toString("base64url");
    expect(() => decryptJson(parts.join("."))).toThrow();
  });
  it("Zugangsdaten liegen verschlüsselt in der DB und tauchen in Listen nie auf", async () => {
    const t = await makeTenant();
    await saveCredentials(t.ctx, "smtp", { url: "smtp://user:supergeheim@mail.example.com", from: "a@b.de" });
    const [row] = await db.select().from(schema.integrations).where(eq(schema.integrations.workspaceId, t.workspaceId));
    expect(row.credentialsEnc).not.toContain("supergeheim");
    expect(JSON.stringify(await listIntegrations(t.ctx))).not.toContain("supergeheim");
    expect((await getCredentials<{ url: string }>(t.workspaceId, "smtp"))!.url).toContain("supergeheim");
    const other = await makeTenant();
    expect(await getCredentials(other.workspaceId, "smtp")).toBeNull();
  });
  it("Passwort-Hash ist salted", async () => {
    expect(await hashPassword("abc")).not.toBe(await hashPassword("abc"));
  });
});

describe("Mehrere Workspaces (Agentur)", () => {
  it("Starter-Tarif erlaubt nur ein Unternehmen", async () => {
    const t = await makeTenant();
    await expect(createWorkspaceInOrg(t.ctx, "Zweites")).rejects.toThrow(/erlaubt 1 Unternehmen/);
  });
  it("Agency-Tarif erlaubt weitere, Daten bleiben getrennt", async () => {
    const t = await makeTenant();
    await db.update(schema.organizations).set({ plan: "agency" }).where(eq(schema.organizations.id, t.ctx.organizationId));
    const ws2 = await createWorkspaceInOrg(t.ctx, "Kunde Eins");
    const ctx2 = (await buildCtx(t.userId, ws2.id))!;
    await createLead(t.ctx, { name: "Nur in A", email: "a@example.com" });
    expect(await listLeads(ctx2)).toHaveLength(0);
    expect((await listStages(ctx2)).length).toBeGreaterThan(0);
  });
});
