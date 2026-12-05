import { requireCtx } from "@/lib/session";
import { PageHeader, Card } from "@/components/ui";
import { HelpChat } from "@/components/help-chat";
import { HELP_TEXT } from "@/server/ai/help";
import { aiConfigured } from "@/server/ai/client";

export const metadata = { title: "Hilfe" };

export default async function HelpPage() {
  await requireCtx();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Hilfe" subtitle="Frage den Hilfe-Assistenten oder lies die Kurzanleitung." />
      <Card title="Hilfe-Assistent"><HelpChat enabled={aiConfigured()} /></Card>
      <Card title="Kurzanleitung" className="mt-4"><pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-stone-700">{HELP_TEXT.trim()}</pre></Card>
    </div>
  );
}
