import { NextResponse } from "next/server";
import { submitPublicForm } from "@/server/funnels";
import { UserError } from "@/lib/errors";
import "@/server/automations/engine"; // registriert Job-Handler

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Formular nicht gefunden." }, { status: 404 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 50_000) return NextResponse.json({ error: "Die Anfrage ist zu groß." }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  try {
    const r = await submitPublicForm(id, body, { ip });
    return NextResponse.json({ ok: true, redirect: r.redirect, message: r.message });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.message.startsWith("Zu viele") ? 429 : 400 });
    console.error("[form]", e);
    return NextResponse.json({ error: "Das hat nicht geklappt. Bitte versuche es später erneut." }, { status: 500 });
  }
}
