import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { makeTenant, db, schema } from "./helpers";
import { setLlmClientForTests, type LlmClient, type LlmRequest, type LlmResponse } from "@/server/ai/client";
import { runConversation, generateStructured, conversationMessages } from "@/server/ai/command";
import { decidePending, executeTool } from "@/server/ai/tools";
import { usageSummary } from "@/server/ai/usage";
import { createLead } from "@/server/crm";
import { saveAutomation, getAutomation } from "@/server/automations/engine";
import { inviteMember, registerViaInvitation, acceptInvitation, changeRole, removeMember, listMembers } from "@/server/team";
import { saveAgent } from "@/server/workspace";
import { exportWorkspaceData, deleteWorkspace } from "@/server/workspace";

/** Skriptgesteuerter Modell-Ersatz: NUR für Tests der Tool-Schleife. */
class Scripted implements LlmClient {
  calls: LlmRequest[] = [];
  constructor(private script: ((req: LlmRequest, n: number) => LlmResponse)[]) {}
  async create(req: LlmRequest) { this.calls.push(req); return this.script[Math.min(this.calls.length - 1, this.script.length - 1)](req, this.calls.length); }
}
const text = (t: string, out = 50): LlmResponse => ({ content: [{ type: "text", text: t }], stopReason: "end_turn", usage: { input: 1000, output: out } });
const use = (name: string, input: Record<string, unknown>, id = "tu_1"): LlmResponse => ({ content: [{ type: "tool_use", id, name, input }], stopReason: "tool_use", usage: { input: 1000, output: 100 } });

afterEach(() => setLlmClientForTests(null));

describe("KI-Command-Center", () => {
  it("ohne API-Schlüssel: klare Meldung statt Fake-Antwort", async () => {
    const t = await makeTenant();
    const old = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
    await expect(runConversation(t.ctx, { text: "Hallo" })).rejects.toThrow(/noch nicht eingerichtet/);
    if (old) process.env.ANTHROPIC_API_KEY = old;
  });

  it("Tool-Schleife: liest echte Daten, legt Lead an, speichert Verlauf, bucht Verbrauch", async () => {
    const t = await makeTenant();
    await createLead(t.ctx, { name: "Alt Lead", email: "alt@example.com" });
    const llm = new Scripted([
      () => use("get_business_metrics", { period: "month" }),
      (req) => {
        const last = req.messages.at(-1)!.content as { content: string }[];
        expect(JSON.parse(last[0].content).leads).toBe(1); // echte Daten kommen beim Modell an
        return use("create_lead", { name: "Neu Lead", email: "neu@example.com" }, "tu_2");
      },
      () => text("Du hast 1 Lead. Ich habe Neu Lead angelegt."),
    ]);
    setLlmClientForTests(llm);
    const r = await runConversation(t.ctx, { text: "Wie viele Leads habe ich und lege Neu Lead an" });
    expect(r.reply).toContain("Neu Lead");
    expect(r.actions.map((a) => a.tool)).toEqual(["get_business_metrics", "create_lead"]);
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, t.workspaceId))).toHaveLength(2);
    const u = await usageSummary(t.ctx.organizationId);
    expect(u.used).toBeGreaterThan(0);
    expect((await conversationMessages(t.ctx, r.conversationId)).at(-1)!.text).toContain("Neu Lead");
    // Folgenachricht im selben Gespräch sieht den Verlauf
    setLlmClientForTests(new Scripted([(req) => { expect(req.messages.length).toBeGreaterThan(3); return text("ok"); }]));
    await runConversation(t.ctx, { conversationId: r.conversationId, text: "Danke" });
  });

  it("kritische Aktion wird NICHT ausgeführt, bis der Nutzer bestätigt; Doppelbestätigung führt nicht doppelt aus", async () => {
    const t = await makeTenant();
    const { lead } = await createLead(t.ctx, { name: "Weg damit", email: "weg@example.com" });
    setLlmClientForTests(new Scripted([() => use("delete_lead", { leadId: lead.id }), () => text("Wartet auf deine Bestätigung.")]));
    const r = await runConversation(t.ctx, { text: "Lösche den Lead" });
    expect(r.actions[0].status).toBe("pending_approval");
    expect(await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id))).toHaveLength(1);
    const res = await decidePending(t.ctx, r.actions[0].pendingId!, true);
    expect(res.status).toBe("executed");
    expect(await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id))).toHaveLength(0);
    await expect(decidePending(t.ctx, r.actions[0].pendingId!, true)).rejects.toThrow(/bereits entschieden/);
  });

  it("Ablehnen führt nichts aus; fremder Workspace kann nicht bestätigen", async () => {
    const a = await makeTenant("A"); const b = await makeTenant("B");
    const { lead } = await createLead(a.ctx, { name: "Bleibt", email: "bleibt@example.com" });
    const out = await executeTool(a.ctx, "delete_lead", { leadId: lead.id });
    expect(out.status).toBe("pending_approval");
    await expect(decidePending(b.ctx, out.pendingId!, true)).rejects.toThrow(/gibt es nicht/);
    expect((await decidePending(a.ctx, out.pendingId!, false)).status).toBe("rejected");
    expect(await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id))).toHaveLength(1);
  });

  it("KI umgeht keine Rechte: Viewer bekommt Schreib-Tools nicht und Aufrufe werden abgelehnt", async () => {
    const t = await makeTenant();
    const viewer = { ...t.ctx, role: "viewer" as const };
    const llm = new Scripted([() => use("create_lead", { name: "Hack" }), () => text("nicht möglich")]);
    setLlmClientForTests(llm);
    const r = await runConversation(viewer, { text: "Lege einen Lead an" }).catch((e) => e);
    expect((r as Error).message).toMatch(/Berechtigung/); // viewer hat kein ai:use
    const member = { ...t.ctx, role: "member" as const };
    const out = await executeTool(member, "activate_automation", { automationId: crypto.randomUUID() });
    expect(out.status).toBe("error");
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, t.workspaceId))).toHaveLength(0);
    const defs = llm.calls[0]?.tools?.map((x) => x.name) ?? [];
    expect(defs).not.toContain("create_lead");
  });

  it("Ungültige Tool-Eingaben und erfundene Tools werden abgefangen", async () => {
    const t = await makeTenant();
    expect((await executeTool(t.ctx, "create_lead", { name: 42 })).status).toBe("error");
    expect((await executeTool(t.ctx, "drop_database", {})).status).toBe("error");
    expect((await executeTool(t.ctx, "update_lead", { leadId: crypto.randomUUID(), name: "x" })).status).toBe("error");
  });

  it("KI legt Automatisierung nur als inaktiven Entwurf an; Aktivierung ist kritisch", async () => {
    const t = await makeTenant();
    const out = await executeTool(t.ctx, "create_automation", { name: "Aus Vorlage", triggerType: "lead_created", templateKey: "new_lead" });
    expect(out.status).toBe("done");
    const a = (await getAutomation(t.ctx, (out.result as { id: string }).id))!;
    expect(a.status).toBe("draft");
    expect(a.createdBy).toBe("ai");
    const act = await executeTool(t.ctx, "activate_automation", { automationId: a.id });
    expect(act.status).toBe("pending_approval");
    expect((await getAutomation(t.ctx, a.id))!.status).toBe("draft");
  });

  it("Kontingent: bei ausgeschöpftem Tarif wird nicht mehr aufgerufen", async () => {
    const t = await makeTenant();
    const llm = new Scripted([() => text("hi")]);
    setLlmClientForTests(llm);
    await db.insert(schema.aiUsage).values({ workspaceId: t.workspaceId, kind: "command", model: "x", credits: 300 });
    await expect(runConversation(t.ctx, { text: "Hallo" })).rejects.toThrow(/Kontingent.*aufgebraucht/);
    expect(llm.calls).toHaveLength(0);
    await db.update(schema.organizations).set({ extraAiCredits: 100 }).where(eq(schema.organizations.id, t.ctx.organizationId));
    await runConversation(t.ctx, { text: "Hallo" });
    expect(llm.calls).toHaveLength(1);
  });

  it("Strukturierte Erzeugung validiert das Ergebnis", async () => {
    const t = await makeTenant();
    const sch = z.object({ headline: z.string() });
    setLlmClientForTests(new Scripted([() => use("out", { headline: "Hi" })]));
    expect((await generateStructured(t.ctx, { instruction: "x", schema: sch, toolName: "out", toolDescription: "d" })).headline).toBe("Hi");
    setLlmClientForTests(new Scripted([() => use("out", { falsch: 1 })]));
    await expect(generateStructured(t.ctx, { instruction: "x", schema: sch, toolName: "out", toolDescription: "d" })).rejects.toThrow(/ungültiges Format/);
  });

  it("Agent: nur erlaubte Tools, nur ab Pro, Anweisungen im System-Prompt", async () => {
    const t = await makeTenant();
    await expect(saveAgent(t.ctx, { name: "Vertrieb", role: "Sales", instructions: "Hilf", allowedTools: ["list_leads"] })).rejects.toThrow(/ab dem Pro-Tarif/);
    await db.update(schema.organizations).set({ plan: "pro" }).where(eq(schema.organizations.id, t.ctx.organizationId));
    const id = await saveAgent(t.ctx, { name: "Vertrieb", role: "Sales", instructions: "Sei knapp.", allowedTools: ["list_leads", "delete_lead", "gibt_es_nicht"] });
    const llm = new Scripted([(req) => { expect(req.system).toContain("Sei knapp."); return use("create_lead", { name: "Nicht erlaubt" }); }, () => text("ok")]);
    setLlmClientForTests(llm);
    const r = await runConversation(t.ctx, { text: "Lege Lead an", agentId: id });
    expect(r.actions[0].status).toBe("error"); // create_lead nicht in allowedTools
    expect(llm.calls[0].tools!.map((x) => x.name).sort()).toEqual(["delete_lead", "list_leads"]);
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, t.workspaceId))).toHaveLength(0);
  });
});

describe("Team", () => {
  it("Starter kann nicht einladen; Pro: Einladung, Registrierung per Link, Rollenregeln", async () => {
    const t = await makeTenant();
    await expect(inviteMember(t.ctx, "x@example.com", "member")).rejects.toThrow(/ab dem Pro-Tarif/);
    await db.update(schema.organizations).set({ plan: "pro" }).where(eq(schema.organizations.id, t.ctx.organizationId));
    await expect(inviteMember(t.ctx, "x@example.com", "owner")).rejects.toThrow(/nicht vergeben/);
    const { token } = await inviteMember(t.ctx, "kollege@example.com", "member");
    await expect(registerViaInvitation("falsch", "Kollege", "passwort-12345")).rejects.toThrow(/ungültig/);
    const r = await registerViaInvitation(token, "Kollege Eins", "passwort-12345");
    expect(r.workspaceId).toBe(t.workspaceId);
    await expect(registerViaInvitation(token, "Nochmal", "passwort-12345")).rejects.toThrow(/ungültig/); // Token einmalig
    const members = await listMembers(t.ctx);
    expect(members.find((m) => m.email === "kollege@example.com")!.role).toBe("member");
    const mCtx = { ...t.ctx, userId: r.userId, role: "member" as const };
    await expect(inviteMember(mCtx, "z@example.com", "viewer")).rejects.toThrow(/Berechtigung/);
    await changeRole(t.ctx, r.userId, "manager");
    await expect(changeRole(t.ctx, t.userId, "viewer")).rejects.toThrow(/Inhabers/);
    await removeMember(t.ctx, r.userId);
    expect((await listMembers(t.ctx)).map((m) => m.email)).not.toContain("kollege@example.com");
  });
  it("Einladung gilt nur für die eingeladene E-Mail", async () => {
    const t = await makeTenant(); const other = await makeTenant();
    await db.update(schema.organizations).set({ plan: "pro" }).where(eq(schema.organizations.id, t.ctx.organizationId));
    const { token } = await inviteMember(t.ctx, "richtig@example.com", "viewer");
    await expect(acceptInvitation(other.userId, token)).rejects.toThrow(/gilt für richtig@example.com/);
  });
});

describe("Datenschutz", () => {
  it("Export enthält Daten des Workspaces und keine Zugangsdaten; Löschen entfernt alles", async () => {
    const t = await makeTenant(); const other = await makeTenant("Anderer");
    await createLead(t.ctx, { name: "Export Lead", email: "exp@example.com" });
    await createLead(other.ctx, { name: "Fremd", email: "fremd@example.com" });
    const { saveCredentials } = await import("@/server/integrations/store");
    await saveCredentials(t.ctx, "smtp", { url: "smtp://u:p@h", from: "a@b.de" });
    const data = await exportWorkspaceData(t.ctx);
    const json = JSON.stringify(data);
    expect(json).toContain("Export Lead");
    expect(json).not.toContain("Fremd");
    expect(json).not.toContain("smtp://u:p@h");
    await expect(deleteWorkspace(t.ctx, "falscher name")).rejects.toThrow(/stimmt nicht/);
    await expect(deleteWorkspace({ ...t.ctx, role: "admin" }, "x")).rejects.toThrow(/Berechtigung/);
    const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, t.workspaceId));
    await deleteWorkspace(t.ctx, ws.name);
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, t.workspaceId))).toHaveLength(0);
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, other.workspaceId))).toHaveLength(1);
  });
});
