import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { SERVICE_TEMPLATES } from "@/lib/shop-content";
import { CopyText } from "@/components/copy-text";
import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Antwortvorlagen" };

export default async function TemplatesPage() {
  await requireCtx();
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/shop" className="text-muted hover:underline">← Zurück zur Woche</Link></p>
      <PageHeader title="Antwortvorlagen für Kunden" subtitle="Ergänze alles in eckigen Klammern und kopiere den Text. Zu einer gespeicherten Anfrage füllt Soluta die Antwort schon für dich aus." />
      <div className="space-y-4">
        {SERVICE_TEMPLATES.map((t) => (
          <Card key={t.key} title={t.title}>
            <p className="mb-2 text-xs text-muted">Wann: {t.when}</p>
            <CopyText text={t.text} label={t.title} rows={Math.min(12, t.text.split("\n").length + 1)} />
          </Card>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted">Prüfe die Fristen und Angaben mit deinen Widerrufs- und Versandbedingungen. Die Vorlagen sind keine Rechtsberatung.</p>
    </div>
  );
}
