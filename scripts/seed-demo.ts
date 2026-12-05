/**
 * Legt ein klar gekennzeichnetes DEMO-Konto mit Beispieldaten an.
 * Alle Personen und Zahlen sind erfunden. Der Workspace trägt profile.demo=true und zeigt ein Banner.
 * Die Daten laufen durch die echte Logik (Automationen, Queue, Bewertung), es wird nichts vorgetäuscht.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();
const { db, schema, pool } = await import("../src/db");
const { eq } = await import("drizzle-orm");
const { registerAccount, buildCtx, createWorkspaceInOrg } = await import("../src/server/accounts");
const { createLead, listStages, moveLead, createTask, logActivity } = await import("../src/server/crm");
const { saveAutomation, setAutomationStatus } = await import("../src/server/automations/engine");
const { TEMPLATES } = await import("../src/server/automations/templates");
const { createFunnelWithPages, setPublished } = await import("../src/server/funnels");
const { processJobs } = await import("../src/server/jobs");

const EMAIL = "demo@soluta.example";
const PASSWORD = "demo-passwort-2026";
const [old] = await db.select().from(schema.users).where(eq(schema.users.email, EMAIL)).limit(1);
if (old) { console.log("Demo-Konto existiert bereits:", EMAIL); await pool.end(); process.exit(0); }

const r = await registerAccount({ name: "Demo Nutzer", email: EMAIL, password: PASSWORD, workspaceName: "DEMO Fitness-Coaching" });
const ctx = (await buildCtx(r.userId, r.workspaceId))!;
await db.update(schema.organizations).set({ plan: "agency", planStatus: "active" }).where(eq(schema.organizations.id, ctx.organizationId));
await db.update(schema.workspaces).set({ onboardingCompleted: true, industry: "Fitness und Coaching", profile: { demo: true, offer: "12-Wochen Online-Coaching für Kraft und Ernährung", audience: "Berufstätige, 25 bis 45, die nachhaltig Muskeln aufbauen wollen", tone: "direkt, per du" } }).where(eq(schema.workspaces.id, ctx.workspaceId));

for (const key of ["new_lead", "weekly_report", "new_customer"]) {
  const t = TEMPLATES.find((x) => x.key === key)!;
  const a = await saveAutomation(ctx, { name: t.name, description: t.description, triggerType: t.trigger, triggerConfig: t.triggerConfig, steps: t.steps, templateKey: t.key });
  await setAutomationStatus(ctx, a.id, "active");
}

const f = await createFunnelWithPages(ctx, { name: "Gratis-Erstgespräch", goal: "Leads für das Online-Coaching", landingTitle: "Dein Körper in 12 Wochen: kostenloses Erstgespräch", offer: "Kostenloses 20-Minuten-Erstgespräch mit Trainingsanalyse", audience: "Berufstätige, die Muskeln aufbauen wollen", benefits: ["Persönlicher Trainingsplan", "Ernährung ohne Verzicht", "Wöchentliches Feedback"] });
const landing = await db.select().from(schema.pages).where(eq(schema.pages.workspaceId, ctx.workspaceId));
for (const p of landing) if (p.kind === "landing") await setPublished(ctx, p.id, true);

const stages = await listStages(ctx);
const st = (n: string) => stages.find((s) => s.name === n)!.id;
const people: [string, string, string, number | undefined, string?][] = [
  ["Lena Beispiel", "lena@demo.example", "Instagram", 149000, "Kunde gewonnen"],
  ["Tom Muster", "tom@demo.example", "Landingpage", 149000, "Angebot erstellt"],
  ["Sara Probe", "sara@demo.example", "Empfehlung", 99000, "Beratung gebucht"],
  ["Jonas Test", "jonas@demo.example", "Landingpage", undefined, "Interessiert"],
  ["Mia Demo", "mia@demo.example", "Instagram", undefined, "Kontaktiert"],
  ["Paul Sample", "paul@demo.example", "Landingpage", undefined],
  ["Nina Platzhalter", "nina@demo.example", "Instagram", undefined],
  ["Ben Beispiel", "ben@demo.example", "Landingpage", undefined],
];
for (const [name, email, source, deal, stage] of people) {
  const lead = await createLead(ctx, { name, email, source, dealValueCents: deal, phone: "0170 0000000", notes: "DEMO-Datensatz, erfundene Person." }, { consent: { granted: source !== "Empfehlung", text: "Demo-Einwilligung", source: "demo" } });
  if (stage) await moveLead(ctx, lead.lead.id, st(stage));
}
await processJobs(100);
const [lenaLead] = await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, ctx.workspaceId)).limit(1);
await createTask(ctx, { title: "Demo: Angebot an Tom Muster nachfassen", dueAt: new Date(Date.now() - 86400_000) });
await logActivity(ctx, lenaLead.id, "note", "Demo-Notiz: Startgespräch war sehr positiv.");

// Zwei weitere Demo-Kunden für das Agentur-Dashboard
for (const name of ["DEMO Yoga-Studio Nord", "DEMO Ernährungsberatung Süd"]) {
  const w = await createWorkspaceInOrg(ctx, name);
  await db.update(schema.workspaces).set({ onboardingCompleted: true, profile: { demo: true } }).where(eq(schema.workspaces.id, w.id));
  const c2 = (await buildCtx(r.userId, w.id))!;
  await createLead(c2, { name: "Demo Interessent", email: `x@${w.slug}.example`, source: "Landingpage", notes: "DEMO-Datensatz." });
  await createTask(c2, { title: "Demo: Rückruf", dueAt: new Date(Date.now() - 3600_000) });
}
console.log(`Demo bereit. Login: ${EMAIL} / ${PASSWORD}`);
await pool.end();
