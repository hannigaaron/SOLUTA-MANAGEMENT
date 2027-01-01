import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { SERVICE_TEMPLATES } from "@/lib/shop-content";
import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Antwortvorlagen" };

export default async function TemplatesPage() {
  await requireCtx();
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/shop" className="text-muted hover:underline">← Zurück zur Woche</Link></p>
      <PageHeader title="Antwortvorlagen für Kunden" subtitle="Markiere den Text, kopiere ihn und ersetze alles in eckigen Klammern. So beantwortest du eine Anfrage in zwei Minuten." />
      <div className="space-y-4">
        {SERVICE_TEMPLATES.map((t) => (
          <Card key={t.key} title={t.title}>
            <p className="mb-2 text-xs text-muted">Wann: {t.when}</p>
            <textarea readOnly rows={Math.min(12, t.text.split("\n").length + 1)} defaultValue={t.text} aria-label={t.title} className="w-full rounded-lg border border-line bg-stone-50 p-3 text-sm" />
          </Card>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted">Prüfe die Fristen und Angaben mit deinen Widerrufs- und Versandbedingungen. Die Vorlagen sind keine Rechtsberatung.</p>
    </div>
  );
}
