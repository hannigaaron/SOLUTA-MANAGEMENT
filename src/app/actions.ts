"use server";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { safe, str, type ActionState } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { SESSION_COOKIE, WS_COOKIE, requireCtx, setSessionCookie, setWorkspaceCookie, getSession } from "@/lib/session";
import { requestPasswordReset, resetPassword, login, registerAccount, registrationOpen, destroySession, createWorkspaceInOrg, buildCtx } from "@/server/accounts";
import * as crm from "@/server/crm";
import * as funnels from "@/server/funnels";
import * as auto from "@/server/automations/engine";
import { TEMPLATES } from "@/server/automations/templates";
import * as team from "@/server/team";
import * as ws from "@/server/workspace";
import * as mail from "@/server/mail";
import * as integ from "@/server/integrations/store";
import * as inbound from "@/server/inbound";
import { decidePending } from "@/server/ai/tools";
import { runConversation, generateStructured, askHelp } from "@/server/ai/command";

async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

// ───────── Auth ─────────
export const loginAction = safe(async (_p: ActionState, fd: FormData) => {
  const ip = await clientIp();
  const rl = await rateLimit(`login:${ip}`, 10, 10 * 60_000);
  if (!rl.ok) throw new UserError(`Zu viele Versuche. Bitte warte ${Math.ceil(rl.retryAfterSec / 60)} Minute(n).`);
  const r = await login(str(fd, "email"), str(fd, "password"));
  await setSessionCookie(r.session.token);
  const next = str(fd, "next");
  redirect(next.startsWith("/") && !next.startsWith("//") && !(isShopEdition() && next === "/dashboard") ? next : homePath());
});

export const forgotPasswordAction = safe(async (_p: ActionState, fd: FormData) => {
  const ip = await clientIp();
  if (!(await rateLimit(`forgot:${ip}`, 5, 60 * 60_000)).ok) throw new UserError("Zu viele Anfragen. Bitte versuche es später erneut.");
  const base = process.env.APP_URL || "http://localhost:3000";
  const { mailConfigured } = await requestPasswordReset(str(fd, "email"), base);
  return { ok: mailConfigured ? "Wenn ein Konto mit dieser Adresse existiert, ist eine E-Mail unterwegs." : "Der E-Mail-Versand ist auf diesem Server nicht eingerichtet. Der Betreiber muss SMTP_URL und MAIL_FROM setzen, dann funktioniert das Zurücksetzen." };
});

export const resetPasswordAction = safe(async (_p: ActionState, fd: FormData) => {
  const ip = await clientIp();
  if (!(await rateLimit(`reset:${ip}`, 10, 60 * 60_000)).ok) throw new UserError("Zu viele Versuche. Bitte versuche es später erneut.");
  if (str(fd, "password") !== str(fd, "password2")) throw new UserError("Die Passwörter stimmen nicht überein.");
  await resetPassword(str(fd, "token"), str(fd, "password"));
  redirect("/login?reset=1");
});

export const registerAction = safe(async (_p: ActionState, fd: FormData) => {
  const ip = await clientIp();
  if (!(await rateLimit(`register:${ip}`, 5, 60 * 60_000)).ok) throw new UserError("Zu viele Registrierungen von dieser Adresse. Bitte versuche es später erneut.");
  if (str(fd, "terms") !== "on") throw new UserError("Bitte akzeptiere die Nutzungsbedingungen und die Datenschutzhinweise.");
  if (!(await registrationOpen())) throw new UserError("Die Registrierung ist geschlossen.", "Bitte den Inhaber um eine Einladung.");
  const r = await registerAccount({ name: str(fd, "name"), email: str(fd, "email"), password: str(fd, "password"), workspaceName: str(fd, "workspaceName") });
  await setSessionCookie(r.session.token);
  await setWorkspaceCookie(r.workspaceId);
  redirect(isShopEdition() ? "/shop" : "/onboarding");
});

export async function logoutAction() {
  const c = await cookies();
  const t = c.get(SESSION_COOKIE)?.value;
  if (t) await destroySession(t);
  c.delete(SESSION_COOKIE);
  c.delete(WS_COOKIE);
  redirect("/login");
}

export async function switchWorkspaceAction(fd: FormData) {
  const s = await requireCtx();
  const id = str(fd, "workspaceId");
  if (await buildCtx(s.user.id, id)) await setWorkspaceCookie(id);
  redirect(homePath());
}

export const createWorkspaceAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const w = await createWorkspaceInOrg(ctx, str(fd, "name"));
  await setWorkspaceCookie(w.id);
  redirect(isShopEdition() ? "/shop" : "/onboarding");
});

export const acceptInviteAction = safe(async (_p: ActionState, fd: FormData) => {
  const token = str(fd, "token");
  const s = await getSession();
  if (s) {
    const wsId = await team.acceptInvitation(s.user.id, token);
    await setWorkspaceCookie(wsId);
  } else {
    const r = await team.registerViaInvitation(token, str(fd, "name"), str(fd, "password"));
    await setSessionCookie(r.session.token);
    await setWorkspaceCookie(r.workspaceId);
  }
  redirect(homePath());
});

// ───────── Onboarding / Profil ─────────
export const saveProfileAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ws.saveProfile(ctx, {
    name: str(fd, "name"),
    industry: str(fd, "industry"),
    profile: { offer: str(fd, "offer"), audience: str(fd, "audience"), acquisition: str(fd, "acquisition"), goals: str(fd, "goals"), tone: str(fd, "tone") },
    completeOnboarding: str(fd, "complete") === "1",
  });
  revalidatePath("/", "layout");
  if (str(fd, "next")) redirect(str(fd, "next"));
  return { ok: "Profil gespeichert." };
});

export const aiProfileSummaryAction = safe(async () => {
  const { ctx } = await requireCtx();
  const w = await ws.getWorkspace(ctx);
  const out = await generateStructured(ctx, {
    instruction: `Fasse das Geschäftsmodell dieses Unternehmens in maximal 4 Sätzen zusammen und nenne 3 sinnvolle erste Automatisierungen aus den Vorlagen (${TEMPLATES.map((t) => t.key).join(", ")}). Nutze nur die vorhandenen Angaben.\n${JSON.stringify({ name: w.name, industry: w.industry, ...(w.profile as object) })}`,
    schema: z.object({ summary: z.string(), recommendedTemplates: z.array(z.string()).max(3) }),
    toolName: "save_profile_summary", toolDescription: "Speichert die Zusammenfassung des Geschäftsmodells", fast: true, maxTokens: 700,
  });
  await ws.saveProfile(ctx, { profile: { summary: out.summary, recommendedTemplates: out.recommendedTemplates.join(",") } });
  revalidatePath("/onboarding");
  return { ok: "Profil durch die KI zusammengefasst." };
});

// ───────── CRM ─────────
export const createLeadAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const value = str(fd, "value");
  const { lead } = await crm.createLead(ctx, { name: str(fd, "name"), email: str(fd, "email") || undefined, phone: str(fd, "phone") || undefined, company: str(fd, "company") || undefined, source: str(fd, "source") || "manual", notes: str(fd, "notes") || undefined, dealValueCents: value ? Math.round(parseFloat(value.replace(",", ".")) * 100) : undefined });
  revalidatePath("/crm");
  redirect(`/crm/${lead.id}`);
});

export async function moveLeadAction(fd: FormData) {
  const { ctx } = await requireCtx();
  try { await crm.moveLead(ctx, str(fd, "leadId"), str(fd, "stageId")); } catch (e) { if (!(e instanceof UserError)) throw e; }
  revalidatePath("/crm");
  revalidatePath(`/crm/${str(fd, "leadId")}`);
}

export const addNoteAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await crm.addNote(ctx, str(fd, "leadId"), str(fd, "text"));
  revalidatePath(`/crm/${str(fd, "leadId")}`);
  return { ok: "Notiz gespeichert." };
});

export const createTaskAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const due = str(fd, "due");
  await crm.createTask(ctx, { title: str(fd, "title"), leadId: str(fd, "leadId") || null, dueAt: due ? new Date(due) : null });
  revalidatePath("/", "layout");
  return { ok: "Aufgabe angelegt." };
});

export async function toggleTaskAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await crm.completeTask(ctx, str(fd, "taskId"), str(fd, "done") === "1");
  revalidatePath("/", "layout");
}

export const updateLeadAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const value = str(fd, "value");
  await crm.updateLead(ctx, str(fd, "leadId"), { name: str(fd, "name"), email: str(fd, "email") || null, phone: str(fd, "phone") || null, company: str(fd, "company") || null, notes: str(fd, "notes") || null, dealValueCents: value ? Math.round(parseFloat(value.replace(",", ".")) * 100) : null });
  revalidatePath(`/crm/${str(fd, "leadId")}`);
  return { ok: "Gespeichert." };
});

export async function deleteLeadAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await crm.deleteLead(ctx, str(fd, "leadId"));
  revalidatePath("/crm");
  redirect("/crm");
}

export const addStageAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await crm.addStage(ctx, str(fd, "name"));
  revalidatePath("/crm");
  return { ok: "Phase hinzugefügt." };
});

export const renameStageAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await crm.renameStage(ctx, str(fd, "stageId"), str(fd, "name"));
  revalidatePath("/crm");
  return { ok: "Umbenannt." };
});

export const runAutomationOnLeadAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await auto.runManually(ctx, str(fd, "automationId"), str(fd, "leadId"));
  revalidatePath(`/crm/${str(fd, "leadId")}`);
  return { ok: "Automatisierung gestartet. Den Ablauf siehst du unter Automationen > Läufe." };
});

// ───────── Funnels ─────────
export const createFunnelAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const benefits = str(fd, "benefits").split("\n").map((s) => s.trim()).filter(Boolean);
  const r = await funnels.createFunnelWithPages(ctx, { name: str(fd, "name"), goal: str(fd, "goal"), landingTitle: str(fd, "name"), offer: str(fd, "offer") || str(fd, "name"), audience: str(fd, "audience") || undefined, benefits });
  revalidatePath("/funnels");
  redirect(`/funnels/pages/${r.landing.id}`);
});

export const aiFunnelAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const idea = str(fd, "idea").trim();
  if (idea.length < 10) throw new UserError("Beschreibe dein Angebot in mindestens einem Satz.");
  const blockSchema = z.object({
    funnelName: z.string(),
    headline: z.string(), subline: z.string(), benefits: z.array(z.string()).min(3).max(6),
    objections: z.array(z.object({ q: z.string(), a: z.string() })).max(4),
    ctaLabel: z.string(), thanksHeadline: z.string(), thanksBody: z.string(),
  });
  const out = await generateStructured(ctx, {
    instruction: `Erstelle einen Funnel-Entwurf (Landingpage + Dankesseite) für dieses Angebot. Keine erfundenen Zahlen, Testimonials oder Garantien. Konkreter Nutzen, kurze Sätze.\nAngebot: ${idea}`,
    schema: blockSchema, toolName: "save_funnel_draft", toolDescription: "Speichert den Funnel-Entwurf",
  });
  const r = await funnels.createFunnelWithPages(ctx, {
    name: out.funnelName, landingTitle: out.funnelName, thanksHeadline: out.thanksHeadline, thanksBody: out.thanksBody,
    blocks: [
      { type: "hero", headline: out.headline, subline: out.subline, ctaLabel: out.ctaLabel, ctaTarget: "#anfrage" },
      { type: "bullets", title: "Das bekommst du", items: out.benefits },
      ...(out.objections.length ? [{ type: "faq" as const, items: out.objections }] : []),
      { type: "form", formId: "00000000-0000-0000-0000-000000000000", title: "Unverbindlich anfragen" },
    ],
  });
  revalidatePath("/funnels");
  redirect(`/funnels/pages/${r.landing.id}`);
});

export const savePageAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  let blocks: unknown;
  try { blocks = JSON.parse(str(fd, "blocks")); } catch { throw new UserError("Die Blöcke konnten nicht gelesen werden."); }
  await funnels.updatePage(ctx, str(fd, "pageId"), { title: str(fd, "title"), blocks, theme: { primary: str(fd, "primary") || "#1f4d3f", font: "sans" } });
  revalidatePath(`/funnels/pages/${str(fd, "pageId")}`);
  return { ok: "Seite gespeichert." };
});

export async function publishPageAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await funnels.setPublished(ctx, str(fd, "pageId"), str(fd, "publish") === "1");
  revalidatePath(`/funnels/pages/${str(fd, "pageId")}`);
  revalidatePath("/funnels");
}

// ───────── Automationen ─────────
export async function createFromTemplateAction(fd: FormData) {
  const { ctx } = await requireCtx();
  const t = TEMPLATES.find((x) => x.key === str(fd, "key"));
  if (!t) redirect("/automations");
  const a = await auto.saveAutomation(ctx, { name: t.name, description: t.description, triggerType: t.trigger, triggerConfig: t.triggerConfig, steps: t.steps, templateKey: t.key });
  const back = str(fd, "returnTo");
  redirect(back.startsWith("/") && !back.startsWith("//") ? `${back}${back.includes("?") ? "&" : "?"}created=${a.id}` : `/automations/${a.id}`);
}

export const saveAutomationAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  let steps: unknown;
  try { steps = JSON.parse(str(fd, "steps")); } catch { throw new UserError("Die Schritte konnten nicht gelesen werden."); }
  const toStage = str(fd, "toStage").trim();
  const id = str(fd, "id");
  const a = await auto.saveAutomation(ctx, { id: id || undefined, name: str(fd, "name"), description: str(fd, "description"), triggerType: str(fd, "triggerType"), triggerConfig: str(fd, "triggerType") === "schedule" ? { frequency: str(fd, "frequency") === "daily" ? "daily" : "weekly", weekday: Math.min(7, Math.max(1, Number(str(fd, "weekday")) || 1)), hour: Math.min(23, Math.max(0, Number(str(fd, "hour")) || 0)) } : toStage ? { toStage } : {}, steps });
  revalidatePath("/automations");
  if (!id) redirect(`/automations/${a.id}`);
  return { ok: "Automatisierung gespeichert. Teste sie mit einem Trockenlauf, bevor du sie aktivierst." };
});

export async function automationStatusAction(fd: FormData) {
  const { ctx } = await requireCtx();
  try { await auto.setAutomationStatus(ctx, str(fd, "id"), str(fd, "status") as "active" | "paused" | "draft"); } catch (e) { if (!(e instanceof UserError)) throw e; redirect(`/automations/${str(fd, "id")}?error=${encodeURIComponent(e.message + (e.hint ? " " + e.hint : ""))}`); }
  revalidatePath("/automations");
  revalidatePath(`/automations/${str(fd, "id")}`);
}

export async function testAutomationAction(fd: FormData) {
  const { ctx } = await requireCtx();
  const runId = await auto.testAutomation(ctx, str(fd, "id"));
  redirect(`/automations/runs/${runId}`);
}

export async function deleteAutomationAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await auto.deleteAutomation(ctx, str(fd, "id"));
  redirect("/automations");
}

export async function cancelRunAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await auto.cancelRun(ctx, str(fd, "runId"));
  revalidatePath(`/automations/runs/${str(fd, "runId")}`);
}

export async function pauseAllAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await auto.setAutomationsPaused(ctx, str(fd, "paused") === "1");
  revalidatePath("/", "layout");
}

// ───────── KI ─────────
export async function chatAction(input: { text: string; conversationId?: string | null; agentId?: string | null }) {
  const { ctx } = await requireCtx();
  try {
    const r = await runConversation(ctx, input);
    revalidatePath("/", "layout");
    return { ok: true as const, ...r };
  } catch (e) {
    if (e instanceof UserError) return { ok: false as const, error: e.hint ? `${e.message} ${e.hint}` : e.message };
    console.error("[chat]", e);
    return { ok: false as const, error: "Das hat nicht geklappt. Bitte versuche es noch einmal." };
  }
}

export async function decideActionAction(input: { pendingId: string; approve: boolean }) {
  const { ctx } = await requireCtx();
  try {
    const r = await decidePending(ctx, input.pendingId, input.approve);
    revalidatePath("/", "layout");
    return { ok: true as const, status: r.status };
  } catch (e) {
    return { ok: false as const, error: e instanceof UserError ? e.message : "Das hat nicht geklappt." };
  }
}

export async function helpAction(question: string) {
  const { ctx } = await requireCtx();
  try {
    return { ok: true as const, answer: await askHelp(ctx, question) };
  } catch (e) {
    return { ok: false as const, error: e instanceof UserError ? (e.hint ? `${e.message} ${e.hint}` : e.message) : "Das hat nicht geklappt." };
  }
}

export const generateContentPlanAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const topic = str(fd, "topic").trim();
  const days = Math.min(30, Math.max(3, parseInt(str(fd, "days") || "14", 10)));
  const platform = str(fd, "platform") || "instagram";
  const out = await generateStructured(ctx, {
    instruction: `Erstelle einen Contentplan für ${days} Tage auf ${platform}. Schwerpunkt: ${topic || "Passend zum Unternehmensprofil"}. Pro Eintrag ein konkreter Titel/Hook und ein fertiger Text-Entwurf. Heute ist ${new Date().toISOString().slice(0, 10)}. Maximal ${Math.min(days, 14)} Einträge, verteilt über den Zeitraum.`,
    schema: z.object({ items: z.array(z.object({ dayOffset: z.number().int().min(0).max(60), format: z.string(), title: z.string(), body: z.string() })).min(1).max(14) }),
    toolName: "save_content_plan", toolDescription: "Speichert den Contentplan", maxTokens: 6000,
  });
  for (const it of out.items) {
    await ws.saveContent(ctx, { platform, format: it.format, title: it.title, body: it.body, status: "draft", scheduledFor: new Date(Date.now() + it.dayOffset * 86400_000).toISOString() });
  }
  revalidatePath("/marketing");
  return { ok: `${out.items.length} Entwürfe angelegt. Prüfe sie, bevor du sie veröffentlichst.` };
});

export const saveContentAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ws.saveContent(ctx, { id: str(fd, "id") || undefined, platform: str(fd, "platform"), format: str(fd, "format"), title: str(fd, "title"), body: str(fd, "body"), status: str(fd, "status") || "idea", scheduledFor: str(fd, "scheduledFor") || null });
  revalidatePath("/marketing");
  return { ok: "Gespeichert." };
});

export async function deleteContentAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await ws.deleteContent(ctx, str(fd, "id"));
  revalidatePath("/marketing");
}

export const generateProductAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const idea = str(fd, "idea").trim();
  if (idea.length < 10) throw new UserError("Beschreibe die Produktidee in mindestens einem Satz.");
  const out = await generateStructured(ctx, {
    instruction: `Entwickle ein digitales Produkt (${str(fd, "kind") || "guide"}) zu dieser Idee. Liefere Titel, Zielgruppe, Gliederung (5 bis 8 Kapitel) und den vollständigen Text in Markdown. Keine erfundenen Quellen, Studien oder Statistiken. Fachliche Aussagen vorsichtig formulieren.\nIdee: ${idea}`,
    schema: z.object({ title: z.string(), audience: z.string(), outline: z.array(z.string()).min(3).max(10), contentMarkdown: z.string() }),
    toolName: "save_product", toolDescription: "Speichert das Produkt", maxTokens: 8000,
  });
  const id = await ws.saveProduct(ctx, { title: out.title, kind: str(fd, "kind") || "guide", audience: out.audience, outline: out.outline, content: out.contentMarkdown });
  redirect(`/products/${id}`);
});

export const saveProductAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ws.saveProduct(ctx, { id: str(fd, "id") || undefined, title: str(fd, "title"), kind: str(fd, "kind") || "guide", audience: str(fd, "audience"), outline: str(fd, "outline").split("\n").map((s) => s.trim()).filter(Boolean), content: str(fd, "content") });
  revalidatePath("/products");
  return { ok: "Gespeichert." };
});

// ───────── Agenten ─────────
export const saveAgentAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const id = await ws.saveAgent(ctx, { id: str(fd, "id") || undefined, name: str(fd, "name"), role: str(fd, "role"), instructions: str(fd, "instructions"), tone: str(fd, "tone"), allowedTools: fd.getAll("tools").map(String), enabled: str(fd, "enabled") !== "off" });
  revalidatePath("/agents");
  if (!str(fd, "id")) redirect(`/agents/${id}`);
  return { ok: "Agent gespeichert." };
});

export async function deleteAgentAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await ws.deleteAgent(ctx, str(fd, "id"));
  redirect("/agents");
}

// ───────── Freigaben / Postausgang ─────────
export const approveMessageAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const r = await mail.approveAndSend(ctx, str(fd, "id"));
  revalidatePath("/inbox");
  return r.sent ? { ok: "E-Mail gesendet." } : { error: `Freigegeben, aber nicht gesendet: ${r.reason}` };
});

export const rejectMessageAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await mail.rejectMessage(ctx, str(fd, "id"));
  revalidatePath("/inbox");
});

export const updateDraftAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await mail.updateDraft(ctx, str(fd, "id"), str(fd, "subject"), str(fd, "body"));
  revalidatePath("/inbox");
  return { ok: "Entwurf gespeichert." };
});

export const retrySendAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const r = await mail.dispatchMessage(ctx.workspaceId, str(fd, "id"));
  revalidatePath("/inbox");
  return r.sent ? { ok: "E-Mail gesendet." } : { error: r.reason };
});

export async function markNotificationsReadAction() {
  const { ctx } = await requireCtx();
  await ws.markNotificationsRead(ctx);
  revalidatePath("/", "layout");
}

// ───────── Team ─────────
export const inviteAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const { token, mailSent, mailReason } = await team.inviteMember(ctx, str(fd, "email"), str(fd, "role") as never);
  const base = process.env.APP_URL || "http://localhost:3000";
  revalidatePath("/team");
  return { ok: mailSent ? `Einladung per E-Mail gesendet. Link zum Teilen (7 Tage gültig, einmalig): ${base}/invite/${token}` : `Einladung angelegt, aber nicht per E-Mail gesendet (${mailReason}). Gib diesen Link weiter (7 Tage gültig, einmalig): ${base}/invite/${token}` };
});

export const changeRoleAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await team.changeRole(ctx, str(fd, "userId"), str(fd, "role") as never);
  revalidatePath("/team");
  return { ok: "Rolle geändert." };
});

export const removeMemberAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await team.removeMember(ctx, str(fd, "userId"));
  revalidatePath("/team");
  return { ok: "Entfernt." };
});

// ───────── Integrationen / Einstellungen ─────────
export const saveSmtpAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const url = str(fd, "url").trim();
  const from = str(fd, "from").trim();
  if (!/^smtps?:\/\//i.test(url)) throw new UserError("Die SMTP-Adresse muss mit smtp:// oder smtps:// beginnen.", "Beispiel: smtps://benutzer:passwort@smtp.example.com:465");
  if (!z.string().email().safeParse(from.replace(/^.*<(.+)>$/, "$1")).success) throw new UserError("Bitte gib eine gültige Absenderadresse an.");
  try { await mail.verifySmtp(url); } catch (e) {
    throw new UserError("Die Verbindung zum E-Mail-Server hat nicht geklappt.", `Prüfe Server, Port und Zugangsdaten. Details: ${(e instanceof Error ? e.message : "").slice(0, 160)}`);
  }
  await integ.saveCredentials(ctx, "smtp", { url, from }, { from, host: new URL(url).hostname });
  revalidatePath("/integrations");
  return { ok: "Verbunden. E-Mails aus dem Postausgang können jetzt gesendet werden." };
});

export const createInboundTokenAction = safe(async () => {
  const { ctx } = await requireCtx();
  const token = await inbound.createInboundToken(ctx);
  revalidatePath("/integrations");
  return { ok: `Neuer Token, nur jetzt sichtbar. Kopiere ihn: ${token}` };
});

export async function disconnectAction(fd: FormData) {
  const { ctx } = await requireCtx();
  await integ.disconnect(ctx, str(fd, "provider"));
  revalidatePath("/integrations");
}

export const deleteWorkspaceAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx, workspaces } = await requireCtx();
  await ws.deleteWorkspace(ctx, str(fd, "confirm"));
  const rest = workspaces.filter((w) => w.id !== ctx.workspaceId);
  if (rest[0]) await setWorkspaceCookie(rest[0].id);
  redirect(rest[0] ? homePath() : "/login");
});


// ───────── Abo ─────────
export const checkoutAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const plan = str(fd, "plan");
  if (!["starter", "pro", "agency"].includes(plan)) throw new UserError("Unbekannter Tarif.");
  const { createCheckoutUrl } = await import("@/server/billing");
  redirect(await createCheckoutUrl(ctx, plan as "starter" | "pro" | "agency", process.env.APP_URL || "http://localhost:3000"));
});

export const portalAction = safe(async () => {
  const { ctx } = await requireCtx();
  const { createPortalUrl } = await import("@/server/billing");
  redirect(await createPortalUrl(ctx, process.env.APP_URL || "http://localhost:3000"));
});

// ───────── Eigene Domains ─────────
export const addDomainAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const { addDomain } = await import("@/server/domains");
  await addDomain(ctx, str(fd, "hostname"));
  revalidatePath("/domains");
  return { ok: "Domain angelegt. Trage jetzt die DNS-Einträge ein und klicke auf Prüfen." };
});

export const verifyDomainAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const { verifyDomain } = await import("@/server/domains");
  const r = await verifyDomain(ctx, str(fd, "id"));
  revalidatePath("/domains");
  if (!r.verified) throw new UserError(r.error ?? "Nicht verifiziert.");
  return { ok: "Domain bestätigt. Sie liefert jetzt deine Seiten aus." };
});

export const domainHomeAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const { setHomePage } = await import("@/server/domains");
  await setHomePage(ctx, str(fd, "id"), str(fd, "slug"));
  revalidatePath("/domains");
  return { ok: "Startseite gespeichert." };
});

export const removeDomainAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const { removeDomain } = await import("@/server/domains");
  await removeDomain(ctx, str(fd, "id"));
  revalidatePath("/domains");
  return { ok: "Domain entfernt." };
});

// ───────── Shop: Produkt-Tests ─────────
import * as shop from "@/server/shop";
import { isShopEdition, homePath } from "@/lib/edition";

function shopProductInput(fd: FormData): shop.ProductInput {
  return {
    id: str(fd, "id") || undefined, name: str(fd, "name"), supplierUrl: str(fd, "supplierUrl"), notes: str(fd, "notes"), shopifyRef: str(fd, "shopifyRef"), metaRef: str(fd, "metaRef"),
    sellPrice: str(fd, "sellPrice"), vatPct: str(fd, "vatPct"), cogs: str(fd, "cogs"), shippingCost: str(fd, "shippingCost"),
    feePct: str(fd, "feePct"), feeFixed: str(fd, "feeFixed"), returnRatePct: str(fd, "returnRatePct"),
    assumedCpc: str(fd, "assumedCpc"), assumedCvrPct: str(fd, "assumedCvrPct"), testBudget: str(fd, "testBudget"), testDays: str(fd, "testDays"),
  };
}

export const saveShopProductAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const isNew = !str(fd, "id");
  const id = await shop.saveProduct(ctx, shopProductInput(fd));
  revalidatePath("/shop");
  if (isNew) redirect(`/shop/${id}`);
  return { ok: "Gespeichert. Die Zahlen unten sind neu berechnet." };
});

export const shopProductStatusAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.setProductStatus(ctx, str(fd, "id"), str(fd, "status"));
  revalidatePath("/shop", "layout");
  return { ok: "Status geändert." };
});

export const deleteShopProductAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.deleteProduct(ctx, str(fd, "id"));
  redirect("/shop");
});

export const addSpendAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.addSpend(ctx, str(fd, "id"), str(fd, "day"), str(fd, "amount"), str(fd, "clicks"));
  revalidatePath("/shop", "layout");
  return { ok: "Werbeausgabe gespeichert." };
});

export const addOrderAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.addOrder(ctx, str(fd, "id"), { externalId: str(fd, "externalId"), day: str(fd, "day"), quantity: str(fd, "quantity"), gross: str(fd, "gross"), refund: str(fd, "refund") });
  revalidatePath("/shop", "layout");
  return { ok: "Bestellung gespeichert." };
});

export const setRefundAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.setRefund(ctx, str(fd, "orderId"), str(fd, "refund"));
  revalidatePath("/shop", "layout");
  return { ok: "Erstattung gespeichert." };
});

export const importSpendAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const r = await shop.importSpendCsv(ctx, str(fd, "id"), str(fd, "csv"));
  revalidatePath("/shop", "layout");
  return { ok: `${r.imported} Tage importiert, ${r.skipped} übersprungen.${r.problems.length ? " " + r.problems.join(" ") : ""}` };
});

export const importOrdersAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const r = await shop.importOrdersCsv(ctx, str(fd, "id"), str(fd, "csv"));
  revalidatePath("/shop", "layout");
  return { ok: `${r.imported} Bestellungen importiert, ${r.skipped} übersprungen (bereits vorhanden oder Folgezeilen). Bestellungen älter als 14 Tage gelten als zugestellt, die anderen als neu.${r.problems.length ? " " + r.problems.join(" ") : ""}` };
});

export const shopCheckAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const answers: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("q_")) answers[k.slice(2)] = String(v);
  await shop.saveCheck(ctx, str(fd, "id"), answers);
  revalidatePath("/shop", "layout");
  return { ok: "Antworten gespeichert." };
});

export const shopCopyAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.generateCopy(ctx, str(fd, "id"));
  revalidatePath("/shop", "layout");
  return { ok: "Textentwürfe erstellt. Prüfe sie, bevor du sie benutzt." };
});

export const shopStepAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.setStepDone(ctx, str(fd, "key"), str(fd, "done") === "1");
  revalidatePath("/shop", "layout");
  return { ok: "Gespeichert." };
});

export const shopModeAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.setSimpleMode(ctx, str(fd, "on") === "1");
  revalidatePath("/", "layout");
  return { ok: "Gespeichert." };
});

export const shopAutomationsAction = safe(async (_p: ActionState, _fd: FormData) => {
  const { ctx } = await requireCtx();
  await shop.enableShopAutomations(ctx);
  revalidatePath("/shop", "layout");
  return { ok: "Eingeschaltet. Du bekommst täglich um 9 Uhr die Bewertung und montags um 8 Uhr den Wochenbericht." };
});

// ───────── Shop: Betrieb ─────────
import * as ops from "@/server/shop-ops";

export const saveSupplierAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.saveSupplier(ctx, { id: str(fd, "id") || undefined, name: str(fd, "name"), contact: str(fd, "contact"), url: str(fd, "url"), leadTimeDays: str(fd, "leadTimeDays"), notes: str(fd, "notes") });
  revalidatePath("/shop", "layout");
  return { ok: "Lieferant gespeichert." };
});

export const deleteSupplierAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.deleteSupplier(ctx, str(fd, "id"));
  revalidatePath("/shop", "layout");
  return { ok: "Lieferant gelöscht." };
});

export const setProductSupplierAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.setProductSupplier(ctx, str(fd, "id"), str(fd, "supplierId") || null);
  revalidatePath("/shop", "layout");
  return { ok: "Lieferant zugeordnet." };
});

export const updateFulfillmentAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.updateFulfillment(ctx, str(fd, "orderId"), { status: str(fd, "status"), trackingNo: str(fd, "trackingNo"), supplierCost: str(fd, "supplierCost") });
  revalidatePath("/shop", "layout");
  return { ok: "Gespeichert." };
});

export const addTicketAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.addTicket(ctx, { subject: str(fd, "subject"), orderNo: str(fd, "orderNo"), note: str(fd, "note"), dueOn: str(fd, "dueOn") });
  revalidatePath("/shop", "layout");
  return { ok: "Anfrage gespeichert." };
});

export const ticketStatusAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.setTicketStatus(ctx, str(fd, "id"), str(fd, "status") === "done" ? "done" : "open");
  revalidatePath("/shop", "layout");
  return { ok: "Gespeichert." };
});

export const addCostAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.addCost(ctx, { name: str(fd, "name"), amount: str(fd, "amount"), kind: str(fd, "kind"), startMonth: str(fd, "startMonth"), endMonth: str(fd, "endMonth") });
  revalidatePath("/shop", "layout");
  return { ok: "Kosten gespeichert." };
});

export const deleteCostAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.deleteCost(ctx, str(fd, "id"));
  revalidatePath("/shop", "layout");
  return { ok: "Kosten gelöscht." };
});

export const savePartnersAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.savePartners(ctx, { founderA: str(fd, "founderA"), founderB: str(fd, "founderB"), splitA: str(fd, "splitA") });
  revalidatePath("/shop", "layout");
  return { ok: "Aufteilung gespeichert." };
});

export const saveCreativeAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.saveCreative(ctx, { id: str(fd, "id") || undefined, productId: str(fd, "productId"), name: str(fd, "name"), kind: str(fd, "kind"), hook: str(fd, "hook"), status: str(fd, "status"), notes: str(fd, "notes") });
  revalidatePath("/shop", "layout");
  return { ok: "Creative gespeichert." };
});

export const deleteCreativeAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await ops.deleteCreative(ctx, str(fd, "id"));
  revalidatePath("/shop", "layout");
  return { ok: "Creative gelöscht." };
});

// ───────── Verbindungen: Shopify und Claude-Zugang ─────────
import * as shopifyApi from "@/server/shopify";
import * as metaAds from "@/server/meta-ads";
import * as apiTokens from "@/server/api-tokens";

export const connectShopifyAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await shopifyApi.connectShopify(ctx, { shop: str(fd, "shop"), clientId: str(fd, "clientId"), clientSecret: str(fd, "clientSecret"), token: str(fd, "token") });
  const r = await shopifyApi.syncShopifyOrders(ctx, { days: 60 });
  await shop.enableShopAutomations(ctx);
  revalidatePath("/shop", "layout");
  return { ok: `Shopify ist verbunden. ${shopifyText(r)} Ab jetzt läuft das jeden Morgen automatisch.` };
});

function shopifyText(r: shopifyApi.SyncResult) {
  const parts = [`${r.imported} neue Bestellungen, ${r.updated} aktualisiert.`];
  if (r.skippedUnpaid) parts.push(`${r.skippedUnpaid} noch nicht bezahlt, die kommen nach der Zahlung.`);
  if (r.unmatched) parts.push(`${r.unmatched} Positionen passen zu keinem Produkt (${r.unmatchedTitles.join(", ")}). Trage im Produkt die Shopify-Kennung ein.`);
  return parts.join(" ");
}

function metaText(r: metaAds.SpendSync) {
  const parts = [`${r.days} Tageswerte übernommen.`];
  if (r.keptManual) parts.push(`${r.keptManual} von Hand eingetragene Tage blieben unverändert.`);
  if (r.unmatched.length) parts.push(`Diese Kampagnen passen zu keinem Produkt: ${r.unmatched.join(", ")}. Trage im Produkt den Kampagnennamen ein.`);
  return parts.join(" ");
}

export const syncShopifyAction = safe(async () => {
  const { ctx } = await requireCtx();
  const r = await shopifyApi.syncShopifyOrders(ctx, { days: 60 });
  revalidatePath("/shop", "layout");
  return { ok: shopifyText(r) };
});

export const disconnectShopifyAction = safe(async () => {
  const { ctx } = await requireCtx();
  await shopifyApi.disconnectShopify(ctx);
  await shop.pauseSyncAutomation(ctx, "shopify_sync");
  revalidatePath("/shop", "layout");
  return { ok: "Shopify ist getrennt." };
});

export const connectMetaAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await metaAds.connectMeta(ctx, str(fd, "account"), str(fd, "token"));
  const r = await metaAds.syncMetaSpend(ctx, { days: 30 });
  await shop.enableShopAutomations(ctx);
  revalidatePath("/shop", "layout");
  return { ok: `Meta ist verbunden. ${metaText(r)} Ab jetzt läuft das jeden Morgen automatisch.` };
});

export const syncMetaAction = safe(async () => {
  const { ctx } = await requireCtx();
  const r = await metaAds.syncMetaSpend(ctx, { days: 30 });
  revalidatePath("/shop", "layout");
  return { ok: metaText(r) };
});

export const disconnectMetaAction = safe(async () => {
  const { ctx } = await requireCtx();
  await metaAds.disconnectMeta(ctx);
  await shop.pauseSyncAutomation(ctx, "meta_sync");
  revalidatePath("/shop", "layout");
  return { ok: "Meta ist getrennt." };
});

export const markOrderedAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const n = await ops.markOrdered(ctx, str(fd, "ids").split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)));
  revalidatePath("/shop", "layout");
  return { ok: `${n} ${n === 1 ? "Bestellung" : "Bestellungen"} als bestellt markiert.` };
});

export const importTrackingAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const r = await ops.importTracking(ctx, str(fd, "lines"));
  revalidatePath("/shop", "layout");
  const text = `${r.updated} Sendungsnummern übernommen.${r.problems.length ? ` Nicht übernommen: ${r.problems.slice(0, 5).join(" ")}` : ""}`;
  return r.updated === 0 ? { error: text } : { ok: text };
});

export const createApiTokenAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  const token = await apiTokens.createApiToken(ctx, str(fd, "name"));
  revalidatePath("/shop/verbinden");
  return { ok: `Dein Schlüssel (wird nur jetzt angezeigt, kopiere ihn sofort): ${token}` };
});

export const revokeApiTokenAction = safe(async (_p: ActionState, fd: FormData) => {
  const { ctx } = await requireCtx();
  await apiTokens.revokeApiToken(ctx, str(fd, "id"));
  revalidatePath("/shop/verbinden");
  return { ok: "Schlüssel widerrufen." };
});
