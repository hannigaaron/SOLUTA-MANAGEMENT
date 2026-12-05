import { NextResponse } from "next/server";
import { resolveDomain } from "@/server/domains";

/**
 * Für Caddy "on_demand_tls ask": Zertifikate werden nur für verifizierte Kundendomains ausgestellt.
 * Aufruf: GET /api/domains/check?domain=beispiel.de
 */
export async function GET(req: Request) {
  const domain = new URL(req.url).searchParams.get("domain")?.toLowerCase() ?? "";
  if (!domain || domain.length > 253) return new NextResponse(null, { status: 404 });
  const d = await resolveDomain(domain);
  return new NextResponse(null, { status: d ? 200 : 404 });
}
