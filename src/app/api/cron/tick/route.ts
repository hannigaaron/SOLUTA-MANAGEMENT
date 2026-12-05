import { NextResponse } from "next/server";
import "@/server/automations/engine";
import { processJobs } from "@/server/jobs";
import { timingSafeEqual } from "node:crypto";

/** Für Umgebungen ohne dauerhaften Prozess: externer Scheduler ruft dies jede Minute auf. Geschützt durch CRON_SECRET. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return NextResponse.json({ error: "Nicht erlaubt." }, { status: 401 });
  const n = await processJobs(50);
  return NextResponse.json({ processed: n });
}
