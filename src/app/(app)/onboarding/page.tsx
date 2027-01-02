import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { getWorkspace } from "@/server/workspace";
import { saveProfileAction, aiProfileSummaryAction, createFromTemplateAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, inputCls, Notice, PageHeader, ButtonLink } from "@/components/ui";
import { aiConfigured } from "@/server/ai/client";
import { TEMPLATES } from "@/server/automations/templates";

export const metadata = { title: "Einrichtung" };
export const dynamic = "force-dynamic";

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ step?: string; created?: string }> }) {
  const { ctx } = await requireCtx();
  const w = await getWorkspace(ctx);
  const p = w.profile as Record<string, string>;
  const sp = await searchParams;
  const step = Math.min(3, Math.max(1, parseInt(sp.step ?? "1", 10) || 1));
  const rec = (p.recommendedTemplates ?? "").split(",").filter(Boolean);
  const firstTemplates = TEMPLATES.filter((t) => ["new_lead", "form_notify", "lead_followup"].includes(t.key));

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Richte dein Unternehmen ein" subtitle={`Schritt ${step} von 3. Diese Angaben nutzt die KI als Kontext. Du kannst alles später ändern.`} />
      <ol className="mb-6 flex gap-2" aria-label="Fortschritt">{[1, 2, 3].map((n) => <li key={n} className={`h-1.5 flex-1 rounded ${n <= step ? "bg-brand" : "bg-stone-200"}`} />)}</ol>

      {step === 1 && (
        <Card>
          <ActionForm action={saveProfileAction} className="space-y-4">
            <input type="hidden" name="next" value="/onboarding?step=2" />
            <Field label="Wie heißt dein Unternehmen?"><input name="name" defaultValue={w.name} required className={inputCls} /></Field>
            <Field label="In welcher Branche bist du tätig?"><input name="industry" defaultValue={w.industry ?? ""} placeholder="z. B. Online-Coaching, Personal Training, Agentur" className={inputCls} /></Field>
            <Field label="Was verkaufst du?"><textarea name="offer" defaultValue={p.offer ?? ""} rows={2} className={inputCls} placeholder="z. B. 4-monatiges Online-Coaching für Unternehmer" /></Field>
            <Field label="Wer ist deine Zielgruppe?"><textarea name="audience" defaultValue={p.audience ?? ""} rows={2} className={inputCls} /></Field>
            <Field label="Wie gewinnst du aktuell Kunden?"><textarea name="acquisition" defaultValue={p.acquisition ?? ""} rows={2} className={inputCls} placeholder="z. B. Instagram, Empfehlungen, Website" /></Field>
            <Field label="Welche Prozesse möchtest du automatisieren?"><textarea name="goals" defaultValue={p.goals ?? ""} rows={2} className={inputCls} placeholder="z. B. Anfragen erfassen, Follow-ups, Onboarding" /></Field>
            <SubmitButton>Weiter</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {step === 2 && (
        <Card title="Dein Unternehmensprofil">
          {p.summary ? <p className="mb-4 text-sm">{p.summary}</p> : <p className="mb-4 text-sm text-muted">Die KI kann dein Geschäftsmodell zusammenfassen und passende erste Automatisierungen vorschlagen.</p>}
          {aiConfigured() ? (
            <ActionForm action={aiProfileSummaryAction} className="mb-4"><SubmitButton variant="secondary">{p.summary ? "Neu zusammenfassen" : "Profil von der KI zusammenfassen lassen"}</SubmitButton></ActionForm>
          ) : <div className="mb-4"><Notice tone="neutral">Die KI ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt). Du kannst diesen Schritt überspringen. Alles andere funktioniert.</Notice></div>}
          <div className="rounded-lg border border-line p-3 text-sm">
            <p className="font-medium">Integrationen</p>
            <p className="mt-1 text-muted">Aktuell verfügbar: E-Mail-Versand per SMTP. Instagram, Google, Stripe und weitere sind geplant (siehe Integrationen). Du kannst jetzt starten, ohne etwas zu verbinden.</p>
            <Link href="/integrations" className="mt-2 inline-block text-brand underline">E-Mail-Versand einrichten</Link>
          </div>
          <div className="mt-5 flex gap-2"><ButtonLink href="/onboarding?step=1" variant="secondary">Zurück</ButtonLink><ButtonLink href="/onboarding?step=3">Weiter</ButtonLink></div>
        </Card>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <Card title="Deine erste Automatisierung">
            {sp.created && <div className="mb-3"><Notice tone="ok">Entwurf angelegt. Du findest ihn unter Automationen, testest ihn dort und aktivierst ihn.</Notice></div>}
            <p className="mb-3 text-sm text-muted">Wähle eine Vorlage. Sie wird als Entwurf angelegt. Du testest sie per Trockenlauf und aktivierst sie danach selbst.</p>
            <ul className="space-y-3">
              {firstTemplates.map((t) => (
                <li key={t.key} className="rounded-lg border border-line p-3">
                  <p className="text-sm font-medium">{t.name} {rec.includes(t.key) && <span className="ml-1 rounded-full bg-brand-soft px-2 py-0.5 text-xs text-brand">Empfohlen</span>}</p>
                  <p className="mt-1 text-sm text-muted">{t.description}</p>
                  <form action={createFromTemplateAction} className="mt-2"><input type="hidden" name="key" value={t.key} /><input type="hidden" name="returnTo" value="/onboarding?step=3" /><button className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-stone-50">Als Entwurf anlegen</button></form>
                </li>
              ))}
            </ul>
          </Card>
          <ActionForm action={saveProfileAction}>
            <input type="hidden" name="complete" value="1" /><input type="hidden" name="name" value={w.name} />
            <input type="hidden" name="next" value="/dashboard" />
            <div className="flex gap-2"><ButtonLink href="/onboarding?step=2" variant="secondary">Zurück</ButtonLink><SubmitButton>Zum Dashboard</SubmitButton></div>
          </ActionForm>
        </div>
      )}
    </div>
  );
}
