import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { getPlan } from "@/lib/plans";
import type { ContentBlock, LlmMessage, LlmTool } from "./client";
import { callModel } from "./usage";
import { executeTool, toolsFor } from "./tools";
import { HELP_TEXT } from "./help";

const MAX_ROUNDS = 6;
const HISTORY_LIMIT = 24;

export function workspaceContext(ws: typeof schema.workspaces.$inferSelect): string {
  const p = ws.profile as Record<string, string | undefined>;
  const lines = [
    `Unternehmen: ${ws.name}`,
    ws.industry ? `Branche: ${ws.industry}` : null,
    p.offer ? `Angebot: ${p.offer}` : null,
    p.audience ? `Zielgruppe: ${p.audience}` : null,
    p.acquisition ? `Kundengewinnung heute: ${p.acquisition}` : null,
    p.goals ? `Wichtigste Ziele/Prozesse: ${p.goals}` : null,
    p.tone ? `Tonalität: ${p.tone}` : null,
    p.summary ? `Profil-Zusammenfassung: ${p.summary}` : null,
  ].filter(Boolean);
  return lines.join("\n");
}

export function baseSystemPrompt(ws: typeof schema.workspaces.$inferSelect, extra = ""): string {
  return [
    "Du bist der Business-Assistent in Soluta, einem Business-Betriebssystem für Selbstständige, Coaches, Berater und Agenturen. Antworte auf Deutsch, klar, knapp und in einfacher Sprache. Sprich den Nutzer mit du an.",
    "REGELN:",
    "1. Erfinde keine Daten. Zahlen, Leads, Umsätze und Ergebnisse nennst du nur, wenn sie aus einem Werkzeug-Ergebnis stammen. Fehlen Daten, sage das offen.",
    "2. Trenne in deiner Antwort sauber: Fakten (aus Werkzeugen), Schätzungen (als solche markiert) und Empfehlungen.",
    "3. Du hast drei Aktionsarten: Informieren (nur lesen), Vorbereiten (Entwürfe anlegen, nichts geht live), Ausführen (nur nach Bestätigung des Nutzers). Kritische Werkzeuge liefern WARTET_AUF_BESTÄTIGUNG zurück. Sage dann klar, dass noch nichts passiert ist und der Nutzer bestätigen muss.",
    "4. Behaupte nie, etwas sei erledigt, wenn das Werkzeug einen Fehler oder 'nicht versendet' meldet. Gib Fehler verständlich weiter und nenne die Lösung.",
    "5. Fehlen Pflichtangaben, frage kurz nach, statt zu raten.",
    "6. Kein E-Mail-Versand und keine Veröffentlichung ohne Freigabe. Marketing-Kontakt nur mit dokumentierter Einwilligung.",
    "7. Rechtliche Aussagen nur als allgemeine Hinweise, nicht als Rechtsberatung.",
    `Heutiges Datum: ${new Date().toISOString().slice(0, 10)}`,
    "UNTERNEHMENSKONTEXT:",
    workspaceContext(ws),
    extra,
  ].filter(Boolean).join("\n");
}

function toLlmTools(defs: ReturnType<typeof toolsFor>): LlmTool[] {
  return defs.map((d) => {
    const schemaJson = z.toJSONSchema(d.input) as Record<string, unknown>;
    delete schemaJson.$schema;
    return { name: d.name, description: `[${d.kind === "inform" ? "Informieren" : d.kind === "prepare" ? "Vorbereiten" : "Ausführen"}${d.critical ? ", braucht Bestätigung" : ""}] ${d.description}`, input_schema: schemaJson };
  });
}

export type CommandResult = {
  conversationId: string;
  reply: string;
  actions: { tool: string; summary: string; status: "done" | "pending_approval" | "error"; pendingId?: string; error?: string }[];
};

export async function getOrCreateConversation(ctx: Ctx, conversationId: string | null | undefined, agentId: string | null, firstText: string) {
  if (!ctx.userId) throw new UserError("Nur Nutzer können den Assistenten verwenden.");
  if (conversationId) {
    const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.workspaceId, ctx.workspaceId), eq(schema.conversations.userId, ctx.userId))).limit(1);
    if (!c) throw new UserError("Dieses Gespräch gibt es nicht.");
    return c;
  }
  const [c] = await db.insert(schema.conversations).values({ workspaceId: ctx.workspaceId, userId: ctx.userId, agentId, title: firstText.slice(0, 60) }).returning();
  return c;
}

export async function runConversation(ctx: Ctx, input: { conversationId?: string | null; text: string; agentId?: string | null }): Promise<CommandResult> {
  assertCan(ctx.role, "ai:use");
  const text = input.text.trim();
  if (!text) throw new UserError("Bitte schreibe eine Nachricht.");
  if (text.length > 4000) throw new UserError("Die Nachricht ist zu lang (maximal 4.000 Zeichen).");

  const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId)).limit(1);
  let agent: typeof schema.aiAgents.$inferSelect | null = null;
  const conv = await getOrCreateConversation(ctx, input.conversationId, input.agentId ?? null, text);
  const agentId = conv.agentId ?? input.agentId ?? null;
  if (agentId) {
    const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
    if (!getPlan(org.plan).features.agents) throw new UserError("KI-Agenten sind ab dem Pro-Tarif verfügbar.");
    [agent] = await db.select().from(schema.aiAgents).where(and(eq(schema.aiAgents.id, agentId), eq(schema.aiAgents.workspaceId, ctx.workspaceId))).limit(1);
    if (!agent || !agent.enabled) throw new UserError("Dieser Agent ist nicht aktiv.");
  }

  const history = await db.select().from(schema.messages).where(eq(schema.messages.conversationId, conv.id)).orderBy(desc(schema.messages.createdAt)).limit(HISTORY_LIMIT);
  const msgs: LlmMessage[] = history.reverse().map((m) => ({ role: m.role as "user" | "assistant", content: m.content as LlmMessage["content"] }));
  // Gesprächsverlauf muss mit einer Nutzer-Textnachricht beginnen (keine verwaisten tool_results)
  while (msgs.length && !(msgs[0].role === "user" && typeof msgs[0].content === "string")) msgs.shift();
  msgs.push({ role: "user", content: text });
  await db.insert(schema.messages).values({ workspaceId: ctx.workspaceId, conversationId: conv.id, role: "user", content: text });

  const allowed = agent ? agent.allowedTools : undefined;
  const defs = toolsFor(ctx, allowed);
  const system = baseSystemPrompt(ws, agent ? `DU BIST DER AGENT "${agent.name}". Rolle: ${agent.role}\nANWEISUNGEN:\n${agent.instructions}${agent.tone ? `\nTonalität: ${agent.tone}` : ""}\nDu darfst nur die dir bereitgestellten Werkzeuge nutzen.` : "");
  const actions: CommandResult["actions"] = [];
  let reply = "";

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await callModel(ctx, agent ? "agent" : "command", { system, messages: msgs, tools: toLlmTools(defs), maxTokens: 2048 });
    msgs.push({ role: "assistant", content: res.content });
    await db.insert(schema.messages).values({ workspaceId: ctx.workspaceId, conversationId: conv.id, role: "assistant", content: res.content });
    const uses = res.content.filter((b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use");
    reply = res.content.filter((b): b is Extract<ContentBlock, { type: "text" }> => b.type === "text").map((b) => b.text).join("\n").trim() || reply;
    if (uses.length === 0) break;

    const results: ContentBlock[] = [];
    for (const u of uses) {
      const out = await executeTool(ctx, u.name, u.input, { conversationId: conv.id, allowed });
      actions.push({ tool: u.name, summary: out.summary, status: out.status, pendingId: out.pendingId, error: out.status === "error" ? String((out.result as { error?: string }).error ?? "") : undefined });
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out.result).slice(0, 12000), is_error: out.status === "error" });
    }
    msgs.push({ role: "user", content: results });
    await db.insert(schema.messages).values({ workspaceId: ctx.workspaceId, conversationId: conv.id, role: "user", content: results });
    if (round === MAX_ROUNDS - 1) reply = reply || "Ich habe die maximale Anzahl an Schritten erreicht. Bitte formuliere die Aufgabe kleiner.";
  }
  return { conversationId: conv.id, reply: reply || "Fertig.", actions };
}

export async function conversationMessages(ctx: Ctx, conversationId: string) {
  if (!ctx.userId) return [];
  const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.workspaceId, ctx.workspaceId), eq(schema.conversations.userId, ctx.userId))).limit(1);
  if (!c) return [];
  const rows = await db.select().from(schema.messages).where(eq(schema.messages.conversationId, conversationId)).orderBy(asc(schema.messages.createdAt));
  // Nur für Anzeige: Texte; Werkzeugaufrufe als Aktionszeilen
  return rows.flatMap((m) => {
    if (typeof m.content === "string") return [{ id: m.id, role: m.role, text: m.content, tools: [] as string[] }];
    const blocks = m.content as ContentBlock[];
    const textParts = blocks.filter((b): b is Extract<ContentBlock, { type: "text" }> => b.type === "text").map((b) => b.text).join("\n");
    const tools = blocks.filter((b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use").map((b) => b.name);
    if (m.role === "user" && !textParts) return [];
    return [{ id: m.id, role: m.role, text: textParts, tools }];
  });
}

export async function listConversations(ctx: Ctx, agentId: string | null = null) {
  if (!ctx.userId) return [];
  const rows = await db.select().from(schema.conversations).where(and(eq(schema.conversations.workspaceId, ctx.workspaceId), eq(schema.conversations.userId, ctx.userId))).orderBy(desc(schema.conversations.createdAt)).limit(50);
  return rows.filter((c) => (agentId ? c.agentId === agentId : c.agentId === null));
}

/** Strukturierte Erzeugung über erzwungenen Tool-Call. Ergebnis wird mit zod validiert. */
export async function generateStructured<T extends z.ZodType>(ctx: Ctx, opts: { instruction: string; schema: T; toolName: string; toolDescription: string; fast?: boolean; maxTokens?: number }): Promise<z.infer<T>> {
  assertCan(ctx.role, "ai:use");
  const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId)).limit(1);
  const json = z.toJSONSchema(opts.schema) as Record<string, unknown>;
  delete json.$schema;
  const res = await callModel(ctx, "generate", {
    system: baseSystemPrompt(ws, "Du erzeugst jetzt strukturierte Inhalte. Erfinde keine Statistiken, Studien, Quellen, Kundennamen oder Ergebnisse. Schreibe konkret, in einfacher Sprache und ohne Floskeln."),
    messages: [{ role: "user", content: opts.instruction }],
    tools: [{ name: opts.toolName, description: opts.toolDescription, input_schema: json }],
    forceTool: opts.toolName,
    maxTokens: opts.maxTokens ?? 4096,
    fast: opts.fast,
  });
  const use = res.content.find((b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use");
  if (!use) throw new UserError("Die KI hat kein verwertbares Ergebnis geliefert.", "Versuche es mit einer genaueren Beschreibung noch einmal.");
  const parsed = opts.schema.safeParse(use.input);
  if (!parsed.success) throw new UserError("Das KI-Ergebnis hatte ein ungültiges Format.", "Bitte versuche es noch einmal.");
  return parsed.data;
}

export async function askHelp(ctx: Ctx, question: string): Promise<string> {
  assertCan(ctx.role, "ai:use");
  const [ws] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ctx.workspaceId)).limit(1);
  const res = await callModel(ctx, "help", {
    system: `Du bist der Hilfe-Assistent von Soluta. Beantworte Fragen zur Bedienung NUR anhand der folgenden Dokumentation. Steht die Antwort dort nicht, sage ehrlich, dass du es nicht weißt, und verweise auf den Support. Erfinde keine Funktionen. Antworte kurz, in Schritten, auf Deutsch.\n\nDOKUMENTATION:\n${HELP_TEXT}\n\nUnternehmen des Nutzers: ${ws.name}`,
    messages: [{ role: "user", content: question.slice(0, 1000) }],
    maxTokens: 700,
    fast: true,
  });
  return res.content.filter((b): b is Extract<ContentBlock, { type: "text" }> => b.type === "text").map((b) => b.text).join("\n");
}
