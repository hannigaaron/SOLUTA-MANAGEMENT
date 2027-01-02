import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Block, FormField } from "@/db/schema";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { slugify, systemCtx } from "@/server/accounts";
import { createLead } from "@/server/crm";
import { fireTrigger } from "@/server/automations/trigger";
import { getPlan } from "@/lib/plans";

export const DEFAULT_FIELDS: FormField[] = [
  { key: "name", label: "Name", type: "text", required: true },
  { key: "email", label: "E-Mail", type: "email", required: true },
  { key: "phone", label: "Telefon (optional)", type: "tel", required: false },
  { key: "message", label: "Deine Nachricht", type: "textarea", required: false },
];

export const DEFAULT_CONSENT =
  "Ich bin einverstanden, dass meine Angaben zur Bearbeitung meiner Anfrage und für die Kontaktaufnahme per E-Mail oder Telefon verwendet werden. Ich kann diese Einwilligung jederzeit widerrufen.";

export async function createForm(ctx: Ctx, input: { name: string; fields?: FormField[]; consentText?: string; successMessage?: string }) {
  assertCan(ctx.role, "funnels:write");
  const name = input.name.trim();
  if (!name) throw new UserError("Bitte gib dem Formular einen Namen.");
  const fields = input.fields ?? DEFAULT_FIELDS;
  if (!fields.some((f) => f.key === "email" && f.required)) throw new UserError("Ein Formular braucht ein Pflichtfeld für die E-Mail-Adresse.");
  if (!fields.some((f) => f.key === "name")) throw new UserError("Ein Formular braucht ein Feld für den Namen.");
  const [row] = await db.insert(schema.forms).values({ workspaceId: ctx.workspaceId, name, fields, consentText: input.consentText ?? DEFAULT_CONSENT, successMessage: input.successMessage ?? "Danke! Wir melden uns bei dir." }).returning();
  await audit(ctx.workspaceId, ctx.actor, "form.created", "form", row.id);
  return row;
}

export async function listForms(ctx: Ctx) {
  return db.select().from(schema.forms).where(eq(schema.forms.workspaceId, ctx.workspaceId)).orderBy(desc(schema.forms.createdAt));
}

export function leadMagnetBlocks(opts: { offer: string; audience: string; benefits: string[]; formId: string }): Block[] {
  return [
    { type: "hero", headline: opts.offer, subline: `Für ${opts.audience}`, ctaLabel: "Jetzt anfragen", ctaTarget: "#anfrage" },
    { type: "bullets", title: "Das bekommst du", items: opts.benefits },
    { type: "form", formId: opts.formId, title: "Unverbindlich anfragen" },
  ];
}

/** Erstellt Funnel + Landingpage + Dankesseite + Formular in einem Schritt. */
export async function createFunnelWithPages(
  ctx: Ctx,
  input: { name: string; goal?: string; landingTitle: string; blocks?: Block[]; offer?: string; audience?: string; benefits?: string[]; thanksHeadline?: string; thanksBody?: string },
) {
  assertCan(ctx.role, "funnels:write");
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.funnels).where(eq(schema.funnels.workspaceId, ctx.workspaceId));
  if (n >= plan.maxFunnels) throw new UserError(`Dein Tarif ${plan.name} erlaubt ${plan.maxFunnels} Funnels.`);
  const name = input.name.trim();
  if (!name) throw new UserError("Bitte gib dem Funnel einen Namen.");

  const form = await createForm(ctx, { name: `${name}: Anfrageformular` });
  const base = slugify(name);
  const [funnel] = await db.insert(schema.funnels).values({ workspaceId: ctx.workspaceId, name, goal: input.goal ?? null }).returning();

  const blocks: Block[] = (input.blocks?.length ? input.blocks : leadMagnetBlocks({ offer: input.offer ?? name, audience: input.audience ?? "deine Zielgruppe", benefits: input.benefits?.length ? input.benefits : ["Persönliches Erstgespräch", "Klare nächste Schritte", "Unverbindlich"], formId: form.id })).map((b) => (b.type === "form" ? { ...b, formId: form.id } : b));
  if (!blocks.some((b) => b.type === "form")) blocks.push({ type: "form", formId: form.id, title: "Jetzt anfragen" });

  const landingSlug = await freeSlug(ctx.workspaceId, base);
  const thanksSlug = await freeSlug(ctx.workspaceId, `${base}-danke`);
  const [landing] = await db.insert(schema.pages).values({ workspaceId: ctx.workspaceId, funnelId: funnel.id, kind: "landing", title: input.landingTitle || name, slug: landingSlug, blocks }).returning();
  const [thanks] = await db.insert(schema.pages).values({
    workspaceId: ctx.workspaceId, funnelId: funnel.id, kind: "thanks", title: "Danke", slug: thanksSlug,
    blocks: [{ type: "hero", headline: input.thanksHeadline ?? "Danke für deine Anfrage!", subline: input.thanksBody ?? "Wir melden uns innerhalb von 24 Stunden persönlich bei dir." }],
  }).returning();
  await db.update(schema.forms).set({ successPageSlug: thanks.slug }).where(eq(schema.forms.id, form.id));
  await audit(ctx.workspaceId, ctx.actor, "funnel.created", "funnel", funnel.id);
  return { funnel, landing, thanks, form };
}

async function freeSlug(workspaceId: string, base: string) {
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const [hit] = await db.select({ id: schema.pages.id }).from(schema.pages).where(and(eq(schema.pages.workspaceId, workspaceId), eq(schema.pages.slug, candidate))).limit(1);
    if (!hit) return candidate;
  }
  throw new UserError("Kein freier Seitenname gefunden.");
}

export async function listFunnels(ctx: Ctx) {
  const funnels = await db.select().from(schema.funnels).where(eq(schema.funnels.workspaceId, ctx.workspaceId)).orderBy(desc(schema.funnels.createdAt));
  const pages = await db.select().from(schema.pages).where(eq(schema.pages.workspaceId, ctx.workspaceId));
  return funnels.map((f) => ({ ...f, pages: pages.filter((p) => p.funnelId === f.id) }));
}

export async function getPage(ctx: Ctx, pageId: string) {
  const [p] = await db.select().from(schema.pages).where(and(eq(schema.pages.id, pageId), eq(schema.pages.workspaceId, ctx.workspaceId))).limit(1);
  return p ?? null;
}

const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hero"), headline: z.string().min(1).max(200), subline: z.string().max(400).optional(), ctaLabel: z.string().max(60).optional(), ctaTarget: z.string().max(200).optional() }),
  z.object({ type: z.literal("text"), title: z.string().max(200).optional(), body: z.string().max(5000) }),
  z.object({ type: z.literal("bullets"), title: z.string().max(200).optional(), items: z.array(z.string().max(300)).max(12) }),
  z.object({ type: z.literal("form"), formId: z.string().uuid(), title: z.string().max(200).optional() }),
  z.object({ type: z.literal("cta"), headline: z.string().max(200), ctaLabel: z.string().max(60), ctaTarget: z.string().max(200) }),
  z.object({ type: z.literal("faq"), items: z.array(z.object({ q: z.string().max(300), a: z.string().max(2000) })).max(12) }),
]);
export const blocksSchema = z.array(blockSchema).max(30);

export async function updatePage(ctx: Ctx, pageId: string, patch: { title?: string; blocks?: unknown; theme?: { primary: string; font: string } }) {
  assertCan(ctx.role, "funnels:write");
  const set: Partial<typeof schema.pages.$inferInsert> = {};
  if (patch.title !== undefined) set.title = patch.title.trim().slice(0, 200);
  if (patch.blocks !== undefined) {
    const parsed = blocksSchema.safeParse(patch.blocks);
    if (!parsed.success) throw new UserError("Die Seiteninhalte sind ungültig: " + parsed.error.issues[0].message);
    // Formulare in Blöcken müssen zum Workspace gehören
    for (const b of parsed.data) if (b.type === "form") {
      const [f] = await db.select({ id: schema.forms.id }).from(schema.forms).where(and(eq(schema.forms.id, b.formId), eq(schema.forms.workspaceId, ctx.workspaceId))).limit(1);
      if (!f) throw new UserError("Ein Formular auf dieser Seite gehört nicht zu deinem Unternehmen.");
    }
    set.blocks = parsed.data as Block[];
  }
  if (patch.theme) {
    if (!/^#[0-9a-fA-F]{6}$/.test(patch.theme.primary)) throw new UserError("Ungültige Farbe.");
    set.theme = patch.theme;
  }
  const res = await db.update(schema.pages).set(set).where(and(eq(schema.pages.id, pageId), eq(schema.pages.workspaceId, ctx.workspaceId))).returning();
  if (!res[0]) throw new UserError("Seite nicht gefunden.");
  return res[0];
}

export async function setPublished(ctx: Ctx, pageId: string, published: boolean) {
  assertCan(ctx.role, "funnels:write");
  const [page] = await db.update(schema.pages).set({ published }).where(and(eq(schema.pages.id, pageId), eq(schema.pages.workspaceId, ctx.workspaceId))).returning();
  // Die Dankesseite eines Funnels folgt der Landingpage, sonst führt die Weiterleitung nach dem Absenden ins Leere.
  if (page?.kind === "landing" && page.funnelId) {
    await db.update(schema.pages).set({ published }).where(and(eq(schema.pages.funnelId, page.funnelId), eq(schema.pages.workspaceId, ctx.workspaceId), eq(schema.pages.kind, "thanks")));
  }
  await audit(ctx.workspaceId, ctx.actor, published ? "page.published" : "page.unpublished", "page", pageId);
}

// ───────────── Öffentlicher Bereich ─────────────

export async function getPublicPage(workspaceSlug: string, pageSlug: string, countView = true) {
  const [row] = await db
    .select({ page: schema.pages, workspace: { id: schema.workspaces.id, name: schema.workspaces.name, slug: schema.workspaces.slug } })
    .from(schema.pages)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.pages.workspaceId))
    .where(and(eq(schema.workspaces.slug, workspaceSlug), eq(schema.pages.slug, pageSlug), eq(schema.pages.published, true)))
    .limit(1);
  if (!row) return null;
  const formIds = row.page.blocks.filter((b): b is Extract<Block, { type: "form" }> => b.type === "form").map((b) => b.formId);
  const forms = formIds.length ? await db.select().from(schema.forms).where(and(eq(schema.forms.workspaceId, row.workspace.id), inArray(schema.forms.id, formIds))) : [];
  if (countView) await db.update(schema.pages).set({ views: sql`${schema.pages.views} + 1` }).where(eq(schema.pages.id, row.page.id));
  return { ...row, forms };
}

export type SubmitResult = { ok: true; leadId: string; redirect?: string; message: string };

export async function submitPublicForm(formId: string, data: Record<string, unknown>, meta: { ip: string }): Promise<SubmitResult> {
  const rl = await rateLimit(`form:${formId}:${meta.ip}`, 8, 10 * 60_000);
  if (!rl.ok) throw new UserError("Zu viele Anfragen. Bitte versuche es später erneut.");
  const [form] = await db.select().from(schema.forms).where(eq(schema.forms.id, formId)).limit(1);
  if (!form) throw new UserError("Dieses Formular gibt es nicht.");
  // Honeypot: echte Nutzer lassen das Feld leer. Antwort wirkt erfolgreich, damit Bots nichts lernen.
  if (typeof data["website"] === "string" && data["website"].trim() !== "") return { ok: true, leadId: "", message: form.successMessage };

  const clean: Record<string, string> = {};
  for (const f of form.fields) {
    const v = String(data[f.key] ?? "").trim().slice(0, f.type === "textarea" ? 5000 : 320);
    if (f.required && !v) throw new UserError(`Bitte fülle das Feld "${f.label}" aus.`);
    if (f.type === "email" && v && !z.string().email().safeParse(v).success) throw new UserError("Bitte gib eine gültige E-Mail-Adresse an.");
    clean[f.key] = v;
  }
  const consent = data["consent"] === true || data["consent"] === "on" || data["consent"] === "true";
  if (form.requireConsent && !consent) throw new UserError("Bitte stimme der Verarbeitung deiner Daten zu.");

  const ctx = await systemCtx(form.workspaceId, { type: "public" });
  const { lead, created } = await createLead(
    ctx,
    { name: clean.name || clean.email, email: clean.email, phone: clean.phone || undefined, source: `Formular: ${form.name}`, notes: clean.message || undefined },
    { consent: { granted: consent, text: form.consentText, source: `form:${form.id}`, ip: meta.ip }, upsertByEmail: true },
  );
  // Bei bestehendem Lead: Einwilligung nachtragen, falls neu erteilt
  if (!created && consent && !lead.marketingConsent) {
    await db.update(schema.leads).set({ marketingConsent: true }).where(eq(schema.leads.id, lead.id));
    await db.insert(schema.consentLog).values({ workspaceId: form.workspaceId, leadId: lead.id, email: lead.email, purpose: "marketing_email", granted: true, text: form.consentText, source: `form:${form.id}`, ip: meta.ip });
  }
  const [sub] = await db.insert(schema.formSubmissions).values({ workspaceId: form.workspaceId, formId: form.id, leadId: lead.id, data: clean, ip: meta.ip }).returning();
  await db.update(schema.forms).set({ submissionsCount: sql`${schema.forms.submissionsCount} + 1` }).where(eq(schema.forms.id, form.id));
  await fireTrigger(form.workspaceId, "form_submitted", { leadId: lead.id, formId: form.id, submissionId: sub.id }, `form_submitted:${sub.id}`);
  return { ok: true, leadId: lead.id, redirect: form.successPageSlug ?? undefined, message: form.successMessage };
}
