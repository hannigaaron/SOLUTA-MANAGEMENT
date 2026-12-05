import { NextResponse, type NextRequest } from "next/server";

/**
 * Eigene Domains: Anfragen von fremden Hostnamen werden auf /sites/<host>/... umgeschrieben.
 * Die Seite prüft dort in der Datenbank, ob die Domain verifiziert ist. Alles andere liefert 404.
 */
function platformHosts(): Set<string> {
  const s = new Set<string>(["localhost", "127.0.0.1"]);
  try { s.add(new URL(process.env.APP_URL || "http://localhost:3000").hostname); } catch { /* ignorieren */ }
  for (const h of (process.env.APP_HOSTS ?? "").split(",")) if (h.trim()) s.add(h.trim().toLowerCase());
  return s;
}

export function proxy(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (!host || platformHosts().has(host)) return NextResponse.next();
  const { pathname } = req.nextUrl;
  // Öffentliche Formular-API und statische Dateien funktionieren auf jeder Domain.
  if (pathname.startsWith("/api/public/") || pathname.startsWith("/_next/") || pathname === "/favicon.ico") return NextResponse.next();
  if (pathname.startsWith("/sites/") || pathname.startsWith("/api/")) return new NextResponse("Nicht gefunden", { status: 404 });
  const url = req.nextUrl.clone();
  url.pathname = `/sites/${host}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
