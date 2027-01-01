import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createServer, type Server } from "node:http";
import nodemailer from "nodemailer";
import { eq, and } from "drizzle-orm";
import { makeTenant, db, schema, resetRateLimits } from "./helpers";
import { processJobs, enqueue, registerHandler, PermanentError } from "@/server/jobs";
import { saveAutomation, setAutomationStatus, testAutomation, runDetail, listRuns, cancelRun, setAutomationsPaused, runManually } from "@/server/automations/engine";
import { TEMPLATES } from "@/server/automations/templates";
import { createFunnelWithPages, setPublished, submitPublicForm, getPublicPage } from "@/server/funnels";
import { createLead, listStages, moveLead } from "@/server/crm";
import { setMailTransportForTests, approveAndSend } from "@/server/mail";
import { saveCredentials } from "@/server/integrations/store";

beforeEach(async () => { await resetRateLimits(); process.env.JOB_BACKOFF_MS = "0"; });
afterEach(() => { setMailTransportForTests(null); vi.useRealTimers(); });

async function runAll() { let total = 0; for (let i = 0; i < 10; i++) { const n = await processJobs(); total += n; if (!n) break; } return total; }
async function waitJobsDue(workspaceId: string) { await db.update(schema.jobs).set({ runAt: new Date(Date.now() - 1000) }).where(eq(schema.jobs.workspaceId, workspaceId)); }

describe("Job-Queue", () => {
  it("wiederholt fehlgeschlagene Jobs und ruft nach dem letzten Versuch den Fehler-Hook auf", async () => {
    let calls = 0; let failedHook = "";
    registerHandler("test_flaky", { run: async () => { calls++; throw new Error("kaputt"); }, onFailed: async (_j, e) => { failedHook = e; } });
    const id = await enqueue("test_flaky", {}, { maxAttempts: 3 });
    await runAll();
    expect(calls).toBe(3);
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id!));
    expect(job.status).toBe("failed");
    expect(failedHook).toBe("kaputt");
  });
  it("dedupe_key verhindert doppeltes Einplanen", async () => {
    registerHandler("test_noop", { run: async () => {} });
    expect(await enqueue("test_noop", {}, { dedupeKey: "k1" })).toBeTruthy();
    expect(await enqueue("test_noop", {}, { dedupeKey: "k1" })).toBeNull();
  });
  it("PermanentError wird nicht wiederholt", async () => {
    let calls = 0;
    registerHandler("test_perm", { run: async () => { calls++; throw new PermanentError("nie"); } });
    await enqueue("test_perm", {});
    await runAll();
    expect(calls).toBe(1);
  });
  it("hängende Jobs (Lock abgelaufen) werden neu übernommen", async () => {
    let calls = 0;
    registerHandler("test_stuck", { run: async () => { calls++; } });
    const id = (await enqueue("test_stuck", {}))!;
    await db.update(schema.jobs).set({ status: "running", lockedAt: new Date(Date.now() - 10 * 60_000), attempts: 1 }).where(eq(schema.jobs.id, id));
    await runAll();
    expect(calls).toBe(1);
  });
});

describe("End-to-End: Landingpage → Formular → Lead → Automatisierung → Freigabe", () => {
  it("läuft komplett durch und ist im Protokoll sichtbar", async () => {
    const t = await makeTenant("Fit");
    const { landing, form } = await createFunnelWithPages(t.ctx, { name: "Coaching Anfrage", landingTitle: "Coaching", offer: "4 Monate Coaching", audience: "Unternehmer" });
    expect(await getPublicPage(t.ctx.workspaceId, landing.slug)).toBeNull(); // unveröffentlicht
    await setPublished(t.ctx, landing.id, true);
    const thanks = (await db.select().from(schema.pages).where(eq(schema.pages.funnelId, landing.funnelId!))).find((p) => p.kind === "thanks")!;
    expect(thanks.published).toBe(true); // Dankesseite folgt der Landingpage
    const pub = await getPublicPage((await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, t.workspaceId)))[0].slug, landing.slug);
    expect(pub?.forms[0].id).toBe(form.id);

    const tpl = TEMPLATES.find((x) => x.key === "new_lead")!;
    const a = await saveAutomation(t.ctx, { name: tpl.name, triggerType: tpl.trigger, steps: tpl.steps });
    await setAutomationStatus(t.ctx, a.id, "active");

    const res = await submitPublicForm(form.id, { name: "Erika Beispiel", email: "erika@example.com", phone: "0170 1234567", message: "Ich möchte in 4 Monaten fitter werden und suche Unterstützung beim Training.", consent: "on", website: "" }, { ip: "1.2.3.4" });
    expect(res.leadId).toBeTruthy();
    expect(res.redirect).toBeTruthy();

    await runAll();
    const runs = await listRuns(t.ctx, a.id);
    expect(runs).toHaveLength(1); // lead_created löst aus; form_submitted ist nicht abonniert
    const d = (await runDetail(t.ctx, runs[0].run.id))!;
    expect(d.run.status).toBe("succeeded");
    expect(d.steps.map((s) => s.status)).toEqual(["succeeded", "succeeded", "succeeded", "succeeded"]);

    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, res.leadId));
    expect(lead.category).toBe("heiß");
    expect(lead.marketingConsent).toBe(true);
    const tasks = await db.select().from(schema.tasks).where(eq(schema.tasks.leadId, lead.id));
    expect(tasks[0].title).toBe("Erika Beispiel kontaktieren");
    const notes = await db.select().from(schema.notifications).where(eq(schema.notifications.workspaceId, t.workspaceId));
    expect(notes.length).toBe(1);
    const [msg] = await db.select().from(schema.outboundMessages).where(eq(schema.outboundMessages.workspaceId, t.workspaceId));
    expect(msg.status).toBe("draft");
    expect(msg.body).toContain("Erika");
    const consent = await db.select().from(schema.consentLog).where(eq(schema.consentLog.leadId, lead.id));
    expect(consent[0].granted).toBe(true);

    // Freigabe ohne SMTP: nicht versendet, ehrliche Meldung
    const r1 = await approveAndSend(t.ctx, msg.id);
    expect(r1.sent).toBe(false);
    expect(r1.reason).toMatch(/Kein E-Mail-Versand/);
    // Mit SMTP (Stub): wird gesendet
    const transport = nodemailer.createTransport({ jsonTransport: true });
    setMailTransportForTests(transport);
    const { dispatchMessage } = await import("@/server/mail");
    expect((await dispatchMessage(t.workspaceId, msg.id)).sent).toBe(true);
    const [after] = await db.select().from(schema.outboundMessages).where(eq(schema.outboundMessages.id, msg.id));
    expect(after.status).toBe("sent");
  });

  it("Formular: Einwilligung Pflicht, Honeypot, Pflichtfelder, Rate-Limit, Doppel-Lead", async () => {
    const t = await makeTenant();
    const { form } = await createFunnelWithPages(t.ctx, { name: "F", landingTitle: "F" });
    await expect(submitPublicForm(form.id, { name: "A", email: "a@example.com" }, { ip: "9.9.9.9" })).rejects.toThrow(/zustimmen|zu/);
    await expect(submitPublicForm(form.id, { name: "A", email: "nope", consent: "on" }, { ip: "9.9.9.9" })).rejects.toThrow(/E-Mail/);
    await expect(submitPublicForm(form.id, { name: "", email: "a@example.com", consent: "on" }, { ip: "9.9.9.9" })).rejects.toThrow(/Name/);
    const bot = await submitPublicForm(form.id, { name: "Bot", email: "bot@example.com", consent: "on", website: "http://spam" }, { ip: "8.8.8.8" });
    expect(bot.leadId).toBe("");
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, t.workspaceId))).toHaveLength(0);
    await submitPublicForm(form.id, { name: "A", email: "a@example.com", consent: "on" }, { ip: "7.7.7.7" });
    await submitPublicForm(form.id, { name: "A", email: "A@example.com", consent: "on" }, { ip: "7.7.7.7" });
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, t.workspaceId))).toHaveLength(1);
    let blocked = false;
    for (let i = 0; i < 10; i++) { try { await submitPublicForm(form.id, { name: "A", email: "a@example.com", consent: "on" }, { ip: "7.7.7.7" }); } catch (e) { blocked = /Zu viele/.test((e as Error).message); } }
    expect(blocked).toBe(true);
  });
  it("Formular eines anderen Workspaces erzeugt Leads nur im eigenen Workspace", async () => {
    const a = await makeTenant("A"); const b = await makeTenant("B");
    const { form } = await createFunnelWithPages(a.ctx, { name: "F", landingTitle: "F" });
    await submitPublicForm(form.id, { name: "Z", email: "z@example.com", consent: "on" }, { ip: "5.5.5.5" });
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, b.workspaceId))).toHaveLength(0);
    expect(await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, a.workspaceId))).toHaveLength(1);
  });
});

describe("Automatisierungs-Engine", () => {
  it("Wartezeit, Bedingung (erfüllt/nicht erfüllt) und Wiederaufnahme", async () => {
    const t = await makeTenant();
    const tpl = TEMPLATES.find((x) => x.key === "lead_followup")!;
    const a = await saveAutomation(t.ctx, { name: "FU", triggerType: tpl.trigger, steps: tpl.steps });
    await setAutomationStatus(t.ctx, a.id, "active");
    const { lead: stays } = await createLead(t.ctx, { name: "Bleibt", email: "bleibt@example.com" });
    const { lead: moves } = await createLead(t.ctx, { name: "Bewegt", email: "bewegt@example.com" });
    await runAll();
    let runs = await listRuns(t.ctx, a.id);
    expect(runs.every((r) => r.run.status === "waiting")).toBe(true);
    expect(await db.select().from(schema.tasks).where(eq(schema.tasks.workspaceId, t.workspaceId))).toHaveLength(0); // noch nichts passiert
    const stages = await listStages(t.ctx);
    await moveLead(t.ctx, moves.id, stages.find((s) => s.name === "Kontaktiert")!.id);
    await waitJobsDue(t.workspaceId);
    await runAll();
    runs = await listRuns(t.ctx, a.id);
    expect(runs.every((r) => r.run.status === "succeeded")).toBe(true);
    const tasks = await db.select().from(schema.tasks).where(eq(schema.tasks.workspaceId, t.workspaceId));
    expect(tasks).toHaveLength(1);
    expect(tasks[0].leadId).toBe(stays.id);
    const skipped = runs.find((r) => r.run.payload.leadId === moves.id)!;
    expect(skipped.run.error).toMatch(/Bedingung nicht erfüllt/);
  });

  it("Stage-Trigger mit Zielphase löst nur dort aus; Duplikat-Ereignisse starten nicht doppelt", async () => {
    const t = await makeTenant();
    const tpl = TEMPLATES.find((x) => x.key === "new_customer")!;
    const a = await saveAutomation(t.ctx, { name: "C", triggerType: tpl.trigger, triggerConfig: tpl.triggerConfig, steps: tpl.steps });
    await setAutomationStatus(t.ctx, a.id, "active");
    const { lead } = await createLead(t.ctx, { name: "K", email: "k@example.com" });
    const stages = await listStages(t.ctx);
    await moveLead(t.ctx, lead.id, stages.find((s) => s.name === "Kontaktiert")!.id);
    expect(await listRuns(t.ctx, a.id)).toHaveLength(0);
    await moveLead(t.ctx, lead.id, stages.find((s) => s.name === "Kunde gewonnen")!.id);
    await runAll();
    expect(await listRuns(t.ctx, a.id)).toHaveLength(1);
    const { fireTrigger } = await import("@/server/automations/trigger");
    await fireTrigger(t.workspaceId, "lead_stage_changed", { leadId: lead.id, toStageName: "Kunde gewonnen" }, "fester-key");
    await fireTrigger(t.workspaceId, "lead_stage_changed", { leadId: lead.id, toStageName: "Kunde gewonnen" }, "fester-key");
    expect(await listRuns(t.ctx, a.id)).toHaveLength(2);
  });

  it("Trockenlauf hat keine Nebenwirkungen", async () => {
    const t = await makeTenant();
    const tpl = TEMPLATES.find((x) => x.key === "new_lead")!;
    const a = await saveAutomation(t.ctx, { name: "T", triggerType: tpl.trigger, steps: tpl.steps });
    await createLead(t.ctx, { name: "Probe", email: "probe@example.com" });
    const runId = (await testAutomation(t.ctx, a.id))!;
    await runAll();
    const d = (await runDetail(t.ctx, runId))!;
    expect(d.run.status).toBe("succeeded");
    expect(JSON.stringify(d.steps.map((s) => s.output))).toContain("Würde");
    expect(await db.select().from(schema.tasks).where(eq(schema.tasks.workspaceId, t.workspaceId))).toHaveLength(0);
    expect(await db.select().from(schema.outboundMessages).where(eq(schema.outboundMessages.workspaceId, t.workspaceId))).toHaveLength(0);
    expect(await db.select().from(schema.notifications).where(eq(schema.notifications.workspaceId, t.workspaceId))).toHaveLength(0);
  });

  it("Fehler: dauerhafter Fehler stoppt den Lauf sichtbar, mit Hinweis und Benachrichtigung", async () => {
    const t = await makeTenant();
    const a = await saveAutomation(t.ctx, { name: "Bad", triggerType: "lead_created", steps: [{ type: "update_lead", config: { stageName: "Gibt es nicht" } }] });
    await setAutomationStatus(t.ctx, a.id, "active");
    await createLead(t.ctx, { name: "L", email: "l@example.com" });
    await runAll();
    const [r] = await listRuns(t.ctx, a.id);
    expect(r.run.status).toBe("failed");
    expect(r.run.error).toMatch(/existiert nicht/);
    const d = (await runDetail(t.ctx, r.run.id))!;
    expect(d.steps[0].status).toBe("failed");
    const n = await db.select().from(schema.notifications).where(eq(schema.notifications.workspaceId, t.workspaceId));
    expect(n.some((x) => x.title.includes("fehlgeschlagen"))).toBe(true);
  });

  it("Fehler: vorübergehender Fehler wird wiederholt und bereits erledigte Schritte nicht doppelt ausgeführt", async () => {
    const t = await makeTenant();
    let hits = 0;
    const srv: Server = createServer((req, res) => { hits++; res.statusCode = hits < 3 ? 503 : 200; res.end("ok"); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    process.env.ALLOW_PRIVATE_WEBHOOKS = "true";
    const port = (srv.address() as { port: number }).port;
    try {
      const a = await saveAutomation(t.ctx, { name: "WH", triggerType: "lead_created", steps: [{ type: "create_task", config: { title: "Einmalig" } }, { type: "webhook", config: { url: `http://127.0.0.1:${port}/hook` } }] });
      await setAutomationStatus(t.ctx, a.id, "active");
      await createLead(t.ctx, { name: "W", email: "w@example.com" });
      await runAll();
      const [r] = await listRuns(t.ctx, a.id);
      expect(r.run.status).toBe("succeeded");
      expect(hits).toBe(3);
      expect(await db.select().from(schema.tasks).where(eq(schema.tasks.workspaceId, t.workspaceId))).toHaveLength(1);
      const d = (await runDetail(t.ctx, r.run.id))!;
      expect(d.steps.filter((s) => s.status === "failed")).toHaveLength(2);
    } finally { srv.close(); delete process.env.ALLOW_PRIVATE_WEBHOOKS; }
  });

  it("Webhook: interne Adressen sind gesperrt (SSRF)", async () => {
    const t = await makeTenant();
    const a = await saveAutomation(t.ctx, { name: "SSRF", triggerType: "lead_created", steps: [{ type: "webhook", config: { url: "http://127.0.0.1:1/x" } }] });
    await setAutomationStatus(t.ctx, a.id, "active");
    await createLead(t.ctx, { name: "S", email: "s@example.com" });
    await runAll();
    const [r] = await listRuns(t.ctx, a.id);
    expect(r.run.status).toBe("failed");
    expect(r.run.error).toMatch(/Interne oder private/);
  });

  it("Not-Aus pausiert Läufe, Fortsetzung danach; Abbrechen funktioniert", async () => {
    const t = await makeTenant();
    const a = await saveAutomation(t.ctx, { name: "P", triggerType: "lead_created", steps: [{ type: "create_task", config: { title: "T" } }] });
    await setAutomationStatus(t.ctx, a.id, "active");
    await setAutomationsPaused(t.ctx, true);
    await createLead(t.ctx, { name: "P1", email: "p1@example.com" });
    await runAll();
    let [r] = await listRuns(t.ctx, a.id);
    expect(r.run.status).toBe("waiting");
    expect(await db.select().from(schema.tasks).where(eq(schema.tasks.workspaceId, t.workspaceId))).toHaveLength(0);
    await setAutomationsPaused(t.ctx, false);
    await waitJobsDue(t.workspaceId);
    await runAll();
    [r] = await listRuns(t.ctx, a.id);
    expect(r.run.status).toBe("succeeded");

    const b = await saveAutomation(t.ctx, { name: "C", triggerType: "lead_created", steps: [{ type: "wait", config: { minutes: 60 } }, { type: "create_task", config: { title: "Nie" } }] });
    await setAutomationStatus(t.ctx, b.id, "active");
    await createLead(t.ctx, { name: "C1", email: "c1@example.com" });
    await runAll();
    const [rb] = await listRuns(t.ctx, b.id);
    await cancelRun(t.ctx, rb.run.id);
    await waitJobsDue(t.workspaceId);
    await runAll();
    expect((await listRuns(t.ctx, b.id))[0].run.status).toBe("cancelled");
    expect((await db.select().from(schema.tasks).where(and(eq(schema.tasks.workspaceId, t.workspaceId), eq(schema.tasks.title, "Nie"))))).toHaveLength(0);
  });

  it("Validierung, Tariflimit und Rollen", async () => {
    const t = await makeTenant();
    await expect(saveAutomation(t.ctx, { name: "X", triggerType: "lead_created", steps: [] })).rejects.toThrow(/mindestens einen Schritt/);
    await expect(saveAutomation(t.ctx, { name: "X", triggerType: "lead_created", steps: [{ type: "hack", config: {} }] })).rejects.toThrow(/Unbekannter Typ/);
    await expect(saveAutomation(t.ctx, { name: "X", triggerType: "lead_created", steps: [{ type: "webhook", config: { url: "ftp://x" } }] })).rejects.toThrow(/Webhook-URL/);
    await expect(saveAutomation({ ...t.ctx, role: "member" }, { name: "X", triggerType: "lead_created", steps: [{ type: "wait", config: { minutes: 5 } }] })).rejects.toThrow(/Berechtigung/);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await saveAutomation(t.ctx, { name: `A${i}`, triggerType: "manual", steps: [{ type: "wait", config: { minutes: 5 } }] })).id);
    for (let i = 0; i < 5; i++) await setAutomationStatus(t.ctx, ids[i], "active");
    await expect(setAutomationStatus(t.ctx, ids[5], "active")).rejects.toThrow(/5 aktive Automatisierungen/);
  });

  it("Auto-Versand: Marketing nur mit Einwilligung; ohne SMTP bleibt es freigegeben, aber ungesendet", async () => {
    const t = await makeTenant();
    const a = await saveAutomation(t.ctx, { name: "M", triggerType: "manual", steps: [{ type: "send_email", config: { mode: "send", purpose: "marketing", subject: "Hi", body: "Text" } }] });
    await setAutomationStatus(t.ctx, a.id, "active");
    const { lead: noConsent } = await createLead(t.ctx, { name: "Nein", email: "nein@example.com" });
    const { lead: consent } = await createLead(t.ctx, { name: "Ja", email: "ja@example.com" }, { consent: { granted: true, text: "ok", source: "test" } });
    await runManually(t.ctx, a.id, noConsent.id);
    await runManually(t.ctx, a.id, consent.id);
    await runAll();
    const msgs = await db.select().from(schema.outboundMessages).where(eq(schema.outboundMessages.workspaceId, t.workspaceId));
    expect(msgs.find((m) => m.toEmail === "nein@example.com")!.status).toBe("draft");
    const ja = msgs.find((m) => m.toEmail === "ja@example.com")!;
    expect(ja.status).toBe("approved");
    expect(ja.error).toMatch(/Kein E-Mail-Versand/);
    // Jetzt SMTP einrichten (verschlüsselt) und manuell erneut anstoßen
    setMailTransportForTests(nodemailer.createTransport({ jsonTransport: true }));
    await saveCredentials(t.ctx, "smtp", { url: "smtp://x", from: "a@b.de" });
    const { dispatchMessage } = await import("@/server/mail");
    expect((await dispatchMessage(t.workspaceId, ja.id)).sent).toBe(true);
  });
});
