import { NextResponse } from "next/server";
import { handleStripeEvent, verifyStripeSignature } from "@/server/billing";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Stripe ist nicht konfiguriert (STRIPE_WEBHOOK_SECRET fehlt)." }, { status: 501 });
  const raw = await req.text();
  let ev;
  try {
    ev = verifyStripeSignature(raw, req.headers.get("stripe-signature"), secret);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ungültig" }, { status: 400 });
  }
  const r = await handleStripeEvent(ev);
  return NextResponse.json({ received: true, ...r });
}
