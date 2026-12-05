import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { Chat } from "@/components/chat";
import { PageHeader, Notice } from "@/components/ui";
import { conversationMessages, listConversations } from "@/server/ai/command";
import { aiConfigured } from "@/server/ai/client";
import { usageSummary } from "@/server/ai/usage";
import { can } from "@/lib/rbac";

export const metadata = { title: "KI-Assistent" };
export const dynamic = "force-dynamic";

const SUGGESTIONS = ["Welche Leads muss ich heute kontaktieren?", "Wie viele Leads hatte ich diesen Monat?", "Erstelle mir einen Contentplan für nächste Woche", "Welche Aufgaben sollte ich heute priorisieren?", "Warum ist eine meiner Automatisierungen fehlgeschlagen?"];

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { ctx } = await requireCtx();
  const { c } = await searchParams;
  const [convs, usage] = await Promise.all([listConversations(ctx), usageSummary(ctx.organizationId)]);
  const messages = c ? await conversationMessages(ctx, c) : [];
  const initial = messages.filter((m) => m.text).map((m) => ({ role: m.role as "user" | "assistant", text: m.text }));
  const reason = !can(ctx.role, "ai:use") ? "Mit deiner Rolle kannst du den Assistenten nicht nutzen." : !aiConfigured() ? "Die KI ist noch nicht eingerichtet: ANTHROPIC_API_KEY fehlt (siehe ENVIRONMENT.md). Alle anderen Funktionen laufen ohne KI." : usage.remaining <= 0 ? "Dein KI-Kontingent für diesen Monat ist aufgebraucht." : undefined;
  return (
    <div>
      <PageHeader title="KI-Assistent" subtitle={`Verbrauch diesen Monat: ${usage.used} von ${usage.limit} Credits (${usage.percent} %).`} />
      {usage.percent >= 80 && usage.remaining > 0 && <div className="mb-3"><Notice tone="warn">Du hast {usage.percent} % deines KI-Kontingents verbraucht.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <Chat key={c ?? "new"} initial={initial} conversationId={c ?? null} suggestions={SUGGESTIONS} disabledReason={reason} />
        <aside aria-label="Gespräche"><p className="mb-2 text-sm font-semibold">Gespräche</p>
          <Link href="/assistant" className="mb-2 block rounded-lg border border-line px-3 py-2 text-sm hover:bg-stone-50">+ Neues Gespräch</Link>
          <ul className="space-y-1">{convs.slice(0, 15).map((x) => <li key={x.id}><Link href={`/assistant?c=${x.id}`} className={`block truncate rounded-lg px-3 py-1.5 text-sm hover:bg-stone-100 ${x.id === c ? "bg-stone-100 font-medium" : ""}`}>{x.title}</Link></li>)}</ul>
        </aside>
      </div>
    </div>
  );
}
