import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateToken } from "@/server/api-tokens";
import { SHOP_TOOLS } from "@/server/ai/shop-tools";
import { executeTool } from "@/server/ai/tools";
import { can } from "@/lib/rbac";
import { rateLimit } from "@/lib/rate-limit";

/**
 * MCP-Server (Streamable HTTP, nur JSON-Antworten) für Claude und andere MCP-Programme.
 * Anmeldung: Authorization: Bearer slt_...  Der Schlüssel wird in Soluta unter Verbinden erzeugt.
 * Angeboten werden nur die Shop-Werkzeuge. Sie ändern Daten in Soluta, löschen nichts und lösen keine Zahlungen aus.
 */
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const rl = await rateLimit(`mcp:${token.slice(0, 16) || req.headers.get("x-forwarded-for") || "anon"}`, 120, 60_000);
  if (!rl.ok) return NextResponse.json(fail(null, -32000, "Zu viele Anfragen."), { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const ctx = token ? await authenticateToken(token) : null;
  if (!ctx) return NextResponse.json(fail(null, -32001, "Nicht angemeldet. Der Schlüssel fehlt oder ist widerrufen."), { status: 401, headers: { "WWW-Authenticate": "Bearer" } });

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json(fail(null, -32700, "Ungültiges JSON."), { status: 400 }); }
  const batch = Array.isArray(body);
  const msgs = (batch ? body : [body]) as Rpc[];
  const out: unknown[] = [];

  for (const m of msgs) {
    if (!m || typeof m !== "object" || typeof m.method !== "string") { out.push(fail(null, -32600, "Ungültige Anfrage.")); continue; }
    const isNotification = m.id === undefined;
    switch (m.method) {
      case "initialize": {
        const asked = String((m.params as { protocolVersion?: string } | undefined)?.protocolVersion ?? "");
        out.push(ok(m.id, { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "soluta-shop", version: "1.0.0" }, instructions: "Werkzeuge für den Dropshipping-Shop in Soluta. Trage nur echte Zahlen ein. Pausiere keine Anzeigen, dafür ist der Nutzer selbst im Werbekonto zuständig." }));
        break;
      }
      case "ping": out.push(ok(m.id, {})); break;
      case "tools/list":
        out.push(ok(m.id, { tools: SHOP_TOOLS.filter((t) => can(ctx.role, t.permission)).map((t) => { const s = z.toJSONSchema(t.input) as Record<string, unknown>; delete s.$schema; return { name: t.name, description: t.description, inputSchema: s }; }) }));
        break;
      case "tools/call": {
        const p = (m.params ?? {}) as { name?: string; arguments?: unknown };
        const allowed = SHOP_TOOLS.map((t) => t.name);
        const res = await executeTool(ctx, String(p.name ?? ""), p.arguments, { allowed });
        out.push(ok(m.id, { content: [{ type: "text", text: JSON.stringify(res.result) }], isError: res.status !== "done" }));
        break;
      }
      default:
        if (!isNotification) out.push(fail(m.id, -32601, `Die Methode ${m.method} wird nicht unterstützt.`));
    }
  }
  if (out.length === 0) return new NextResponse(null, { status: 202 });
  return NextResponse.json(batch ? out : out[0]);
}

export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
