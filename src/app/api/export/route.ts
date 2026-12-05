import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { exportWorkspaceData } from "@/server/workspace";
import { ForbiddenError } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  try {
    const data = await exportWorkspaceData(s.ctx);
    return new NextResponse(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="soluta-export-${s.active.slug}.json"`, "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
}
