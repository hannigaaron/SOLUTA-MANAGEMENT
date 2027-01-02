import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { PermanentError } from "@/server/jobs";
import { createTask, logActivity, scoreLead, stageByName, updateLead } from "@/server/crm";
import { createDraft, dispatchMessage } from "@/server/mail";
import { safeFetch } from "@/server/safe-fetch";

type Lead = typeof schema.leads.$inferSelect;

export type StepEnv = {
  ctx: Ctx;
  runId: string;
  dry: boolean;
  config: Record<string, unknown>;
  payload: Record<string, unknown>;
  lead: Lead | null;
  workspaceName: string;
};

export type StepResult = {
  output: Record<string, unknown>;
  /** Wartezeit in Minuten, danach geht es mit dem nächsten Schritt weiter */
  waitMinutes?: number;
  /** Ablauf beenden (z. B. Bedingung nicht erfüllt) */
  stop?: boolean;
};

async function notifyShop(ctx: Ctx, title: string, body: string, href: string) {
  const members = await db.select({ userId: schema.memberships.userId }).from(schema.memberships).where(and(eq(schema.memberships.workspaceId, ctx.workspaceId), inArray(schema.memberships.role, ["owner", "admin", "manager"])));
  for (const m of members) await db.insert(schema.notifications).values({ workspaceId: ctx.workspaceId, userId: m.userId, title, body, href });
}

export type ActionDef = {
  type: string;
  label: string;
  description: string;
  needsLead: boolean;
  fields: { key: string; label: string; kind: "text" | "textarea" | "number" | "select"; options?: string[]; placeholder?: string }[];
  run: (env: StepEnv) => Promise<StepResult>;
};

export function render(tpl: unknown, env: Pick<StepEnv, "lead" | "workspaceName">): string {
  const s = typeof tpl === "string" ? tpl : "";
  const vars: Record<string, string> = {
    "lead.name": env.lead?.name ?? "",
    "lead.first_name": (env.lead?.name ?? "").split(" ")[0] ?? "",
    "lead.email": env.lead?.email ?? "",
    "lead.phone": env.lead?.phone ?? "",
    "lead.company": env.lead?.company ?? "",
    "lead.source": env.lead?.source ?? "",
    "workspace.name": env.workspaceName,
  };
  return s.replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (_m, k: string) => vars[k] ?? "");
}

function requireLead(env: StepEnv): Lead {
  if (!env.lead) throw new PermanentError("Dieser Schritt braucht einen Lead, aber dem Auslöser ist kein Lead zugeordnet.");
  return env.lead;
}

export const ACTIONS: Record<string, ActionDef> = {
  categorize_lead: {
    type: "categorize_lead",
    label: "Lead bewerten und kategorisieren",
    description: "Vergibt Punkte und die Kategorie heiß, warm oder kalt nach nachvollziehbaren Regeln.",
    needsLead: true,
    fields: [],
    async run(env) {
      const lead = requireLead(env);
      const r = scoreLead(lead);
      if (env.dry) return { output: { preview: `Würde ${lead.name} als "${r.category}" mit ${r.score} Punkten bewerten`, reasons: r.reasons } };
      await updateLead(env.ctx, lead.id, { score: r.score, category: r.category });
      await logActivity(env.ctx, lead.id, "automation", `Bewertet: ${r.category} (${r.score} Punkte)`, { reasons: r.reasons });
      return { output: { score: r.score, category: r.category, reasons: r.reasons } };
    },
  },
  create_task: {
    type: "create_task",
    label: "Aufgabe erstellen",
    description: "Legt eine Aufgabe für dich oder dein Team an.",
    needsLead: false,
    fields: [
      { key: "title", label: "Titel", kind: "text", placeholder: "{{lead.name}} anrufen" },
      { key: "dueInDays", label: "Fällig in (Tagen)", kind: "number", placeholder: "1" },
    ],
    async run(env) {
      const title = render(env.config.title ?? "Aufgabe", env);
      const days = Number(env.config.dueInDays ?? 1);
      if (env.dry) return { output: { preview: `Würde Aufgabe "${title}" erstellen, fällig in ${days} Tag(en)` } };
      const t = await createTask(env.ctx, { title, leadId: env.lead?.id ?? null, dueAt: new Date(Date.now() + days * 86400_000), assigneeId: env.lead?.ownerId ?? null, createdBy: "automation" });
      return { output: { taskId: t.id, title } };
    },
  },
  notify: {
    type: "notify",
    label: "Mich benachrichtigen",
    description: "Zeigt eine Benachrichtigung in Soluta an die Inhaber und Admins.",
    needsLead: false,
    fields: [
      { key: "title", label: "Titel", kind: "text", placeholder: "Neuer Lead: {{lead.name}}" },
      { key: "body", label: "Text", kind: "textarea" },
    ],
    async run(env) {
      const title = render(env.config.title ?? "Benachrichtigung", env);
      const body = render(env.config.body ?? "", env);
      if (env.dry) return { output: { preview: `Würde Benachrichtigung "${title}" senden` } };
      const members = await db.select({ userId: schema.memberships.userId }).from(schema.memberships).where(and(eq(schema.memberships.workspaceId, env.ctx.workspaceId), inArray(schema.memberships.role, ["owner", "admin"])));
      for (const m of members) {
        await db.insert(schema.notifications).values({ workspaceId: env.ctx.workspaceId, userId: m.userId, title, body, href: env.lead ? `/crm/${env.lead.id}` : null });
      }
      return { output: { recipients: members.length, title } };
    },
  },
  weekly_summary: {
    type: "weekly_summary",
    label: "Wochenbericht senden",
    description: "Schickt Inhabern und Admins eine Benachrichtigung mit echten Kennzahlen der letzten Tage (Leads, Kunden, Aufgaben, Fehler).",
    needsLead: false,
    fields: [],
    async run(env) {
      const { businessMetrics } = await import("@/server/metrics");
      const m = await businessMetrics(env.ctx, "week");
      const body = `Neue Leads: ${m.leads}. Neue Kunden: ${m.newCustomers}. Formular-Einsendungen: ${m.formSubmissions}. Offene Aufgaben: ${m.openTasks} (überfällig: ${m.overdueTasks}). Leads ohne Aktivität seit 7 Tagen: ${m.staleLeads7d}. Fehlgeschlagene Automatisierungen: ${m.failedAutomationRuns}. Entwürfe zur Freigabe: ${m.draftEmailsWaiting}.`;
      const title = `Wochenbericht ${env.workspaceName}`;
      if (env.dry) return { output: { preview: `${title}: ${body}` } };
      const members = await db.select({ userId: schema.memberships.userId }).from(schema.memberships).where(and(eq(schema.memberships.workspaceId, env.ctx.workspaceId), inArray(schema.memberships.role, ["owner", "admin"])));
      for (const mem of members) await db.insert(schema.notifications).values({ workspaceId: env.ctx.workspaceId, userId: mem.userId, title, body, href: "/analytics" });
      return { output: { recipients: members.length, body } };
    },
  },
  product_check: {
    type: "product_check",
    label: "Produkt-Tests prüfen",
    description: "Bewertet alle Produkte im Status Im Test nach deinen Regeln und schickt dir eine Benachrichtigung mit Empfehlung (stoppen, weiter testen, skalieren). Sie weist auch darauf hin, wenn Werbeausgaben von gestern fehlen.",
    needsLead: false,
    fields: [],
    async run(env) {
      const { testingVerdicts } = await import("@/server/shop");
      const list = await testingVerdicts(env.ctx);
      if (list.length === 0) return { output: { preview: "Keine Produkte im Status Im Test.", products: 0 } };
      const y = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date(Date.now() - 86400_000));
      const withSpend = await db.select({ p: schema.shopAdSpend.productId }).from(schema.shopAdSpend).where(and(eq(schema.shopAdSpend.workspaceId, env.ctx.workspaceId), eq(schema.shopAdSpend.day, y)));
      const have = new Set(withSpend.map((x) => x.p));
      const eur = (c: number) => (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
      const lines = list.map((x) => `${x.name}: ${x.verdict.label}. Ausgaben ${eur(x.totals.spendCents)}, ${x.totals.orders} Bestellungen, Gewinn ${eur(x.totals.profitCents)}.`);
      const missing = list.filter((x) => !have.has(x.id)).map((x) => x.name);
      const body = lines.join(" ") + (missing.length ? ` Für gestern fehlen Werbeausgaben bei: ${missing.join(", ")}.` : "");
      const title = "Produkt-Tests: Tagesüberblick";
      if (env.dry) return { output: { preview: `${title}: ${body}` } };
      const members = await db.select({ userId: schema.memberships.userId }).from(schema.memberships).where(and(eq(schema.memberships.workspaceId, env.ctx.workspaceId), inArray(schema.memberships.role, ["owner", "admin", "manager"])));
      for (const m of members) await db.insert(schema.notifications).values({ workspaceId: env.ctx.workspaceId, userId: m.userId, title, body, href: "/shop" });
      return { output: { products: list.length, recipients: members.length, body } };
    },
  },
  shopify_sync: {
    type: "shopify_sync",
    label: "Shopify abgleichen",
    description: "Holt neue Bestellungen, Erstattungen, Stornos und Sendungsnummern aus deinem Shopify-Shop (nur lesen).",
    needsLead: false,
    fields: [],
    async run(env) {
      if (env.dry) return { output: { preview: "Würde die Bestellungen der letzten 60 Tage aus Shopify abgleichen." } };
      const { syncShopifyOrders } = await import("@/server/shopify");
      const r = await syncShopifyOrders(env.ctx, { days: 60 });
      if (r.imported > 0 || r.unmatched > 0) await notifyShop(env.ctx, `${r.imported} neue ${r.imported === 1 ? "Bestellung" : "Bestellungen"} aus Shopify`, r.unmatched > 0 ? `${r.unmatched} Positionen passen zu keinem Produkt: ${r.unmatchedTitles.join(", ")}. Trage im Produkt die Shopify-Kennung ein.` : "Die Sammelbestellung für deinen Lieferanten ist vorbereitet.", "/shop/bestellungen?status=new");
      return { output: { preview: `${r.imported} neu, ${r.updated} aktualisiert, ${r.unmatched} ohne Produkt.`, ...r } };
    },
  },
  meta_sync: {
    type: "meta_sync",
    label: "Meta-Werbeausgaben abgleichen",
    description: "Holt die Werbeausgaben der letzten 7 Tage aus deinem Meta-Werbekonto (nur lesen).",
    needsLead: false,
    fields: [],
    async run(env) {
      if (env.dry) return { output: { preview: "Würde die Werbeausgaben der letzten 7 Tage aus Meta abgleichen." } };
      const { syncMetaSpend } = await import("@/server/meta-ads");
      const r = await syncMetaSpend(env.ctx, { days: 7 });
      if (r.unmatched.length > 0) await notifyShop(env.ctx, "Kampagnen ohne Produkt", `Diese Kampagnen passen zu keinem Produkt: ${r.unmatched.join(", ")}. Die Ausgaben fehlen in der Gewinnrechnung. Trage im Produkt den Kampagnennamen ein.`, "/shop");
      return { output: { preview: `${r.days} Tageswerte übernommen.`, ...r } };
    },
  },
  shop_week_report: {
    type: "shop_week_report",
    label: "Shop-Wochenbericht",
    description: "Fasst die letzten 7 Tage je Produkt zusammen: Ausgaben, Bestellungen, Umsatz und Gewinn nach Werbung. Schickt dir das als Benachrichtigung.",
    needsLead: false,
    fields: [],
    async run(env) {
      const { weekReport } = await import("@/server/shop");
      const list = await weekReport(env.ctx);
      if (list.length === 0) return { output: { preview: "Keine Produkte im Test oder in der Skalierung.", products: 0 } };
      const eur = (c: number) => (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
      const sum = list.reduce((a, x) => ({ spend: a.spend + x.totals.spendCents, gross: a.gross + x.totals.grossCents, profit: a.profit + x.totals.profitCents, orders: a.orders + x.totals.orders }), { spend: 0, gross: 0, profit: 0, orders: 0 });
      const lines = list.map((x) => `${x.name}: ${x.totals.orders} Bestellungen, Umsatz ${eur(x.totals.grossCents)}, Werbung ${eur(x.totals.spendCents)}, Gewinn ${eur(x.totals.profitCents)}.`);
      const body = `Letzte 7 Tage gesamt: Umsatz ${eur(sum.gross)}, Werbung ${eur(sum.spend)}, Gewinn nach Werbung ${eur(sum.profit)}. ${lines.join(" ")}`;
      const title = "Shop-Wochenbericht";
      if (env.dry) return { output: { preview: `${title}: ${body}` } };
      const members = await db.select({ userId: schema.memberships.userId }).from(schema.memberships).where(and(eq(schema.memberships.workspaceId, env.ctx.workspaceId), inArray(schema.memberships.role, ["owner", "admin", "manager"])));
      for (const m of members) await db.insert(schema.notifications).values({ workspaceId: env.ctx.workspaceId, userId: m.userId, title, body, href: "/shop" });
      return { output: { products: list.length, recipients: members.length, body } };
    },
  },
  send_email: {
    type: "send_email",
    label: "E-Mail vorbereiten oder senden",
    description: "Erstellt eine E-Mail an den Lead. Standard: Entwurf zur Freigabe. Auto-Versand nur mit Einwilligung und eingerichtetem E-Mail-Versand.",
    needsLead: true,
    fields: [
      { key: "subject", label: "Betreff", kind: "text", placeholder: "Willkommen, {{lead.first_name}}" },
      { key: "body", label: "Text", kind: "textarea" },
      { key: "mode", label: "Modus", kind: "select", options: ["draft", "send"] },
      { key: "purpose", label: "Art", kind: "select", options: ["transactional", "marketing"] },
    ],
    async run(env) {
      const lead = requireLead(env);
      if (!lead.email) return { output: { skipped: true, reason: "Lead hat keine E-Mail-Adresse." } };
      const subject = render(env.config.subject ?? "", env);
      const body = render(env.config.body ?? "", env);
      const purpose = env.config.purpose === "marketing" ? "marketing" : "transactional";
      const wantsSend = env.config.mode === "send";
      if (env.dry) return { output: { preview: `Würde E-Mail "${subject}" an ${lead.email} als ${wantsSend ? "Auto-Versand" : "Entwurf zur Freigabe"} erstellen` } };
      const msg = await createDraft(env.ctx.workspaceId, { leadId: lead.id, toEmail: lead.email, subject, body, purpose, createdBy: "automation", runId: env.runId });
      if (!wantsSend) return { output: { messageId: msg.id, status: "draft", note: "Wartet auf deine Freigabe im Postausgang." } };
      if (purpose === "marketing" && !lead.marketingConsent) {
        return { output: { messageId: msg.id, status: "draft", note: "Keine Einwilligung für Marketing-E-Mails dokumentiert. Bleibt Entwurf." } };
      }
      await db.update(schema.outboundMessages).set({ status: "approved" }).where(eq(schema.outboundMessages.id, msg.id));
      const r = await dispatchMessage(env.ctx.workspaceId, msg.id);
      return { output: { messageId: msg.id, status: r.sent ? "sent" : "approved_not_sent", note: r.reason ?? null } };
    },
  },
  update_lead: {
    type: "update_lead",
    label: "Lead aktualisieren",
    description: "Setzt Kategorie oder Tag und kann den Lead in eine Phase verschieben.",
    needsLead: true,
    fields: [
      { key: "stageName", label: "Phase (Name)", kind: "text", placeholder: "Kontaktiert" },
      { key: "category", label: "Kategorie", kind: "text" },
      { key: "addTag", label: "Tag hinzufügen", kind: "text" },
    ],
    async run(env) {
      const lead = requireLead(env);
      const { stageName, category, addTag } = env.config as { stageName?: string; category?: string; addTag?: string };
      if (env.dry) return { output: { preview: `Würde ${lead.name} aktualisieren: ${JSON.stringify({ stageName, category, addTag })}` } };
      const patch: Parameters<typeof updateLead>[2] = {};
      if (category) patch.category = category;
      if (addTag && !lead.tags.includes(addTag)) patch.tags = [...lead.tags, addTag];
      if (Object.keys(patch).length) await updateLead(env.ctx, lead.id, patch);
      if (stageName) {
        const st = await stageByName(env.ctx, stageName);
        if (!st) throw new PermanentError(`Die Phase "${stageName}" existiert nicht.`, "Prüfe den Phasennamen in der Pipeline.");
        const { moveLead } = await import("@/server/crm");
        await moveLead(env.ctx, lead.id, st.id);
      }
      return { output: { updated: true } };
    },
  },
  add_note: {
    type: "add_note",
    label: "Notiz hinzufügen",
    description: "Schreibt eine Notiz in die Kontakthistorie des Leads.",
    needsLead: true,
    fields: [{ key: "text", label: "Notiz", kind: "textarea" }],
    async run(env) {
      const lead = requireLead(env);
      const text = render(env.config.text ?? "", env);
      if (env.dry) return { output: { preview: `Würde Notiz schreiben: ${text}` } };
      await logActivity(env.ctx, lead.id, "automation", text);
      return { output: { ok: true } };
    },
  },
  wait: {
    type: "wait",
    label: "Warten",
    description: "Pausiert den Ablauf. Danach geht es automatisch weiter.",
    needsLead: false,
    fields: [{ key: "minutes", label: "Minuten", kind: "number", placeholder: "60" }],
    async run(env) {
      const minutes = Math.max(1, Math.min(60 * 24 * 90, Number(env.config.minutes ?? 60)));
      if (env.dry) return { output: { preview: `Würde ${minutes} Minute(n) warten (im Trockenlauf übersprungen)` } };
      return { output: { waitingMinutes: minutes }, waitMinutes: minutes };
    },
  },
  condition: {
    type: "condition",
    label: "Bedingung prüfen",
    description: "Setzt den Ablauf nur fort, wenn die Bedingung erfüllt ist. Sonst endet er hier.",
    needsLead: true,
    fields: [
      { key: "field", label: "Feld", kind: "select", options: ["stage", "source", "category", "score", "has_email", "has_phone", "marketing_consent"] },
      { key: "op", label: "Vergleich", kind: "select", options: ["equals", "not_equals", "contains", "gte", "is_true", "is_false"] },
      { key: "value", label: "Wert", kind: "text" },
    ],
    async run(env) {
      const lead = requireLead(env);
      const fresh = (await db.select().from(schema.leads).where(and(eq(schema.leads.id, lead.id), eq(schema.leads.workspaceId, env.ctx.workspaceId))).limit(1))[0] ?? lead;
      const { field, op, value } = env.config as { field?: string; op?: string; value?: string };
      let actual: string | number | boolean | null = null;
      if (field === "stage") {
        const [st] = fresh.stageId ? await db.select().from(schema.pipelineStages).where(eq(schema.pipelineStages.id, fresh.stageId)).limit(1) : [];
        actual = st?.name ?? null;
      } else if (field === "source") actual = fresh.source;
      else if (field === "category") actual = fresh.category;
      else if (field === "score") actual = fresh.score;
      else if (field === "has_email") actual = !!fresh.email;
      else if (field === "has_phone") actual = !!fresh.phone;
      else if (field === "marketing_consent") actual = fresh.marketingConsent;
      else throw new PermanentError(`Unbekanntes Feld "${field}" in der Bedingung.`);
      const v = String(value ?? "").toLowerCase();
      const a = actual == null ? "" : String(actual).toLowerCase();
      let ok = false;
      switch (op) {
        case "equals": ok = a === v; break;
        case "not_equals": ok = a !== v; break;
        case "contains": ok = a.includes(v); break;
        case "gte": ok = Number(actual ?? 0) >= Number(value ?? 0); break;
        case "is_true": ok = actual === true; break;
        case "is_false": ok = actual === false || actual === null; break;
        default: throw new PermanentError(`Unbekannter Vergleich "${op}".`);
      }
      return { output: { field, op, value, actual, met: ok, ...(env.dry ? { preview: `Bedingung wäre ${ok ? "erfüllt" : "nicht erfüllt"}` } : {}) }, stop: !ok && !env.dry };
    },
  },
  webhook: {
    type: "webhook",
    label: "Webhook aufrufen",
    description: "Sendet die Lead-Daten per HTTP POST an eine URL (z. B. dein eigenes System). Interne Adressen sind gesperrt.",
    needsLead: false,
    fields: [{ key: "url", label: "URL", kind: "text", placeholder: "https://…" }],
    async run(env) {
      const url = String(env.config.url ?? "");
      if (env.dry) return { output: { preview: `Würde POST an ${url} senden (im Trockenlauf nicht ausgeführt)` } };
      const body = JSON.stringify({ event: "automation", workspace: env.workspaceName, lead: env.lead ? { id: env.lead.id, name: env.lead.name, email: env.lead.email, phone: env.lead.phone, source: env.lead.source, category: env.lead.category } : null });
      const res = await safeFetch(url, { body });
      if (res.status >= 500 || res.status === 429) throw new Error(`Webhook antwortete mit Status ${res.status} (wird erneut versucht).`);
      if (!res.ok) throw new PermanentError(`Webhook antwortete mit Status ${res.status}.`, "Prüfe die URL und die Annahmeregeln des Empfängers.");
      return { output: { status: res.status } };
    },
  },
};

export const ACTION_LIST = Object.values(ACTIONS);
