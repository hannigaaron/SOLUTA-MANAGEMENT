import { NextResponse } from "next/server";
import { InboundAuthError, receiveInboundLead } from "@/server/inbound";
import { UserError } from "@/lib/errors";
import "@/server/automations/engine"; // registriert Job-Handler

/**
 * Eingehender Webhook: POST mit "Authorization: Bearer <token>" und JSON-Body.
 * Antwortet bei falschem Token immer gleich (401), ohne zu verraten, ob der Workspace existiert.
 */
export async function POST(req: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 50_000) return NextResponse.json({ error: "Die Anfrage ist zu groß." }, { status: 413 });
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ungültiges JSON." }, { status: 400 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  try {
    const r = await receiveInboundLead(workspaceId, token, body, ip);
    return NextResponse.json({ ok: true, leadId: r.leadId, created: r.created }, { status: r.created ? 201 : 200 });
  } catch (e) {
    if (e instanceof InboundAuthError) return NextResponse.json({ error: "Nicht autorisiert." }, { status: 401 });
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.message.startsWith("Zu viele") ? 429 : 400 });
    console.error("[inbound-webhook]", e);
    return NextResponse.json({ error: "Das hat nicht geklappt." }, { status: 500 });
  }
}
