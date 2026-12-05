import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Field, inputCls } from "@/components/ui";
import { saveAgentAction } from "@/app/actions";
import { TOOLS } from "@/server/ai/tools";
import type { schema } from "@/db";

export function AgentForm({ agent }: { agent?: typeof schema.aiAgents.$inferSelect }) {
  return (
    <ActionForm action={saveAgentAction} className="space-y-3">
      <input type="hidden" name="id" value={agent?.id ?? ""} />
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><input name="name" defaultValue={agent?.name} required className={inputCls} placeholder="Vertriebsassistent" /></Field><Field label="Aufgabe in einem Satz"><input name="role" defaultValue={agent?.role} required className={inputCls} placeholder="Qualifiziert neue Leads und bereitet Follow-ups vor" /></Field></div>
      <Field label="Anweisungen" hint="Was soll der Agent tun, wie soll er klingen, was darf er nie tun?"><textarea name="instructions" rows={5} defaultValue={agent?.instructions} required className={inputCls} /></Field>
      <Field label="Tonalität"><input name="tone" defaultValue={agent?.tone ?? ""} className={inputCls} placeholder="direkt, freundlich, per du" /></Field>
      <fieldset><legend className="mb-1 text-sm font-medium">Erlaubte Werkzeuge</legend><p className="mb-2 text-xs text-muted">Der Agent bekommt nur diese Werkzeuge. Aktionen mit Folgen brauchen trotzdem deine Bestätigung.</p>
        <div className="grid gap-1 sm:grid-cols-2">{TOOLS.map((t) => <label key={t.name} className="flex items-start gap-2 text-sm"><input type="checkbox" name="tools" value={t.name} defaultChecked={agent?.allowedTools.includes(t.name)} className="mt-1" /><span>{t.name}{t.critical && <Badge tone="warn">braucht Bestätigung</Badge>}</span></label>)}</div></fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={agent?.enabled ?? true} value="on" />Aktiv</label>
      <SubmitButton>{agent ? "Speichern" : "Agent erstellen"}</SubmitButton>
    </ActionForm>
  );
}

