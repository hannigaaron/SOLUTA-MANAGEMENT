"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "./action-form";
import { saveAutomationAction } from "@/app/actions";
import { btn, cx, inputCls } from "./ui";

export type ActionMeta = { type: string; label: string; description: string; fields: { key: string; label: string; kind: "text" | "textarea" | "number" | "select"; options?: string[]; placeholder?: string }[] };
type Step = { id: string; type: string; config: Record<string, unknown> };

const TRIGGERS = [
  { key: "lead_created", label: "Ein neuer Lead entsteht" },
  { key: "form_submitted", label: "Ein Formular wird abgeschickt" },
  { key: "lead_stage_changed", label: "Ein Lead wechselt die Phase" },
  { key: "manual", label: "Ich starte sie manuell auf einem Lead" },
  { key: "schedule", label: "Nach Zeitplan (täglich oder wöchentlich)" },
];
const OPT_LABEL: Record<string, string> = { draft: "Als Entwurf zur Freigabe", send: "Automatisch senden (nur mit Einwilligung und SMTP)", transactional: "Service-Nachricht", marketing: "Marketing (Einwilligung nötig)", equals: "ist gleich", not_equals: "ist nicht gleich", contains: "enthält", gte: "ist mindestens", is_true: "ist ja", is_false: "ist nein", stage: "Phase", source: "Quelle", category: "Kategorie", score: "Punktzahl", has_email: "Hat E-Mail", has_phone: "Hat Telefon", marketing_consent: "Marketing-Einwilligung" };

export function AutomationBuilder({ id, name, description, triggerType, toStage, schedule, initialSteps, actions, readOnly }: { id?: string; name: string; description: string; triggerType: string; toStage: string; schedule?: { frequency?: string; hour?: number; weekday?: number }; initialSteps: Step[]; actions: ActionMeta[]; readOnly: boolean }) {
  const [steps, setSteps] = useState<Step[]>(initialSteps);
  const [trigger, setTrigger] = useState(triggerType);
  const meta = (t: string) => actions.find((a) => a.type === t);
  const setCfg = (i: number, k: string, v: unknown) => setSteps((s) => s.map((st, j) => (j === i ? { ...st, config: { ...st.config, [k]: v } } : st)));
  const move = (i: number, d: -1 | 1) => setSteps((x) => { const y = [...x]; const j = i + d; if (j < 0 || j >= y.length) return x; [y[i], y[j]] = [y[j], y[i]]; return y; });

  return (
    <ActionForm action={saveAutomationAction} className="space-y-5">
      <input type="hidden" name="id" value={id ?? ""} />
      <input type="hidden" name="steps" value={JSON.stringify(steps)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-medium">Name</span><input name="name" defaultValue={name} required className={inputCls} disabled={readOnly} /></label>
        <label className="block text-sm"><span className="mb-1 block font-medium">Beschreibung</span><input name="description" defaultValue={description} className={inputCls} disabled={readOnly} /></label>
      </div>
      <section className="rounded-xl border border-brand/30 bg-brand-soft/50 p-4">
        <p className="mb-2 text-sm font-semibold">1. Wann soll es starten? (Auslöser)</p>
        <select name="triggerType" value={trigger} onChange={(e) => setTrigger(e.target.value)} className={inputCls} disabled={readOnly} aria-label="Auslöser">{TRIGGERS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
        {trigger === "lead_stage_changed" && <label className="mt-3 block text-sm"><span className="mb-1 block font-medium">Nur wenn die neue Phase so heißt (optional)</span><input name="toStage" defaultValue={toStage} placeholder="z. B. Kunde gewonnen" className={inputCls} disabled={readOnly} /></label>}
        {trigger === "schedule" && (
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="block text-sm"><span className="mb-1 block font-medium">Rhythmus</span><select name="frequency" defaultValue={schedule?.frequency ?? "weekly"} className={inputCls} disabled={readOnly}><option value="daily">Täglich</option><option value="weekly">Wöchentlich</option></select></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Wochentag (bei wöchentlich)</span><select name="weekday" defaultValue={schedule?.weekday ?? 1} className={inputCls} disabled={readOnly}>{["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"].map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Ab Uhrzeit (Berlin)</span><input name="hour" type="number" min={0} max={23} defaultValue={schedule?.hour ?? 8} className={inputCls} disabled={readOnly} /></label>
            <p className="text-xs text-muted sm:col-span-3">Zeitplan-Automationen haben keinen Lead. Nutze Schritte ohne Lead, z. B. Wochenbericht, Aufgabe, Benachrichtigung oder Webhook.</p>
          </div>
        )}
      </section>
      <section>
        <p className="mb-2 text-sm font-semibold">2. Was soll passieren? (Schritte, von oben nach unten)</p>
        <ol className="space-y-3">
          {steps.map((st, i) => {
            const m = meta(st.type);
            return (
              <li key={st.id} className="rounded-xl border border-line bg-surface p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold">{i + 1}</span>
                  <select value={st.type} onChange={(e) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, type: e.target.value, config: {} } : x)))} className={cx(inputCls, "max-w-xs")} aria-label={`Schritt ${i + 1}`} disabled={readOnly}>{actions.map((a) => <option key={a.type} value={a.type}>{a.label}</option>)}</select>
                  {!readOnly && <div className="ml-auto flex gap-1"><button type="button" onClick={() => move(i, -1)} aria-label="Nach oben" className="rounded px-2 py-1 text-sm hover:bg-stone-100">↑</button><button type="button" onClick={() => move(i, 1)} aria-label="Nach unten" className="rounded px-2 py-1 text-sm hover:bg-stone-100">↓</button><button type="button" onClick={() => setSteps((s) => s.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-sm text-danger hover:bg-danger-soft">Entfernen</button></div>}
                </div>
                {m && <p className="mb-2 text-xs text-muted">{m.description}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                  {m?.fields.map((f) => (
                    <label key={f.key} className={cx("block text-sm", f.kind === "textarea" && "sm:col-span-2")}>
                      <span className="mb-1 block font-medium">{f.label}</span>
                      {f.kind === "select" ? (
                        <select value={String(st.config[f.key] ?? f.options?.[0] ?? "")} onChange={(e) => setCfg(i, f.key, e.target.value)} className={inputCls} disabled={readOnly}>{f.options?.map((o) => <option key={o} value={o}>{OPT_LABEL[o] ?? o}</option>)}</select>
                      ) : f.kind === "textarea" ? (
                        <textarea value={String(st.config[f.key] ?? "")} onChange={(e) => setCfg(i, f.key, e.target.value)} rows={4} className={inputCls} disabled={readOnly} />
                      ) : (
                        <input type={f.kind === "number" ? "number" : "text"} value={String(st.config[f.key] ?? "")} onChange={(e) => setCfg(i, f.key, f.kind === "number" ? Number(e.target.value) : e.target.value)} placeholder={f.placeholder} className={inputCls} disabled={readOnly} />
                      )}
                    </label>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
        {!readOnly && <button type="button" onClick={() => setSteps((s) => [...s, { id: crypto.randomUUID(), type: "create_task", config: {} }])} className={cx(btn.base, btn.secondary, "mt-3")}>+ Schritt hinzufügen</button>}
        <p className="mt-2 text-xs text-muted">Platzhalter: {"{{lead.name}}"}, {"{{lead.first_name}}"}, {"{{lead.email}}"}, {"{{workspace.name}}"}. Bedingungen beenden den Ablauf, wenn sie nicht erfüllt sind.</p>
      </section>
      {!readOnly && <SubmitButton>Speichern</SubmitButton>}
    </ActionForm>
  );
}
