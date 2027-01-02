import { isShopEdition } from "@/lib/edition";
import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { getWorkspace, listAudit } from "@/server/workspace";
import { usageSummary } from "@/server/ai/usage";
import { PLANS } from "@/lib/plans";
import { Badge, Card, Field, inputCls, Notice, PageHeader, fmtDate, ButtonLink } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { billingConfigured } from "@/server/billing";
import { checkoutAction, portalAction, deleteWorkspaceAction, saveProfileAction } from "@/app/actions";
import { can } from "@/lib/rbac";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";

export const metadata = { title: "Einstellungen" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { ctx } = await requireCtx();
  const [w, usage, audit] = await Promise.all([getWorkspace(ctx), usageSummary(ctx.organizationId), listAudit(ctx, 25)]);
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const p = w.profile as Record<string, string>;
  const shopEd = isShopEdition();
  const manage = can(ctx.role, "workspace:manage");
  return (
    <div className="space-y-6">
      <PageHeader title="Einstellungen" />
      <Card title="Unternehmensprofil">
        <ActionForm action={saveProfileAction} className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><input name="name" defaultValue={w.name} className={inputCls} disabled={!manage} /></Field>
          <Field label="Branche"><input name="industry" defaultValue={w.industry ?? ""} className={inputCls} disabled={!manage} /></Field>
          <Field label="Angebot"><textarea name="offer" rows={2} defaultValue={p.offer ?? ""} className={inputCls} disabled={!manage} /></Field>
          <Field label="Zielgruppe"><textarea name="audience" rows={2} defaultValue={p.audience ?? ""} className={inputCls} disabled={!manage} /></Field>
          <Field label="Kundengewinnung"><textarea name="acquisition" rows={2} defaultValue={p.acquisition ?? ""} className={inputCls} disabled={!manage} /></Field>
          <Field label="Ziele und Prozesse"><textarea name="goals" rows={2} defaultValue={p.goals ?? ""} className={inputCls} disabled={!manage} /></Field>
          <Field label="Tonalität"><input name="tone" defaultValue={p.tone ?? ""} className={inputCls} disabled={!manage} placeholder="z. B. direkt, per du" /></Field>
          {manage && <div className="sm:col-span-2"><SubmitButton>Speichern</SubmitButton></div>}
        </ActionForm>
      </Card>
      <Card title={shopEd ? "KI-Verbrauch" : "Tarif und KI-Verbrauch"}>
        {!shopEd && <p className="text-sm">Aktueller Tarif: <strong>{usage.plan.name}</strong> ({usage.plan.priceEur} € / Monat)</p>}
        <div className="mt-3"><div className="flex justify-between text-sm"><span>KI-Credits diesen Monat</span><span className="tabular-nums">{usage.used} / {usage.limit}</span></div><div className="mt-1 h-2 rounded bg-stone-100" role="progressbar" aria-valuenow={usage.percent} aria-valuemin={0} aria-valuemax={100}><div className={`h-2 rounded ${usage.percent >= 90 ? "bg-danger" : usage.percent >= 80 ? "bg-warn" : "bg-brand"}`} style={{ width: `${usage.percent}%` }} /></div>
          <p className="mt-1 text-xs text-muted">1 Credit entspricht 1.000 gewichteten Tokens (Eingabe zählt 1, Ausgabe zählt 5; schnelle Modelle ein Viertel). {usage.inputTokens.toLocaleString("de-DE")} Eingabe- und {usage.outputTokens.toLocaleString("de-DE")} Ausgabe-Tokens verbraucht. Zusatzkontingent: {org.extraAiCredits} Credits.</p></div>
        {!shopEd && <><table className="mt-4 w-full text-sm"><thead><tr className="text-left text-xs uppercase text-muted"><th className="py-1">Tarif</th><th>Preis</th><th>Credits</th><th>Nutzer</th><th>Unternehmen</th><th></th></tr></thead><tbody>{Object.values(PLANS).map((pl) => <tr key={pl.key} className="border-t border-line"><td className="py-1.5">{pl.name}{pl.key === usage.plan.key && <Badge tone="brand">aktuell</Badge>}</td><td>{pl.priceEur} €</td><td>{pl.aiCreditsPerMonth}</td><td>{pl.maxSeats}</td><td>{pl.maxWorkspaces}</td><td>{billingConfigured(pl.key) && pl.key !== usage.plan.key && can(ctx.role, "billing:manage") && <ActionForm action={checkoutAction}><input type="hidden" name="plan" value={pl.key} /><SubmitButton variant="secondary">Wählen</SubmitButton></ActionForm>}</td></tr>)}</tbody></table>
        <div className="mt-3">{billingConfigured() ? (can(ctx.role, "billing:manage") && org.stripeCustomerId && <ActionForm action={portalAction}><SubmitButton variant="secondary">Abo und Rechnungen verwalten</SubmitButton></ActionForm>) : <Notice tone="neutral">Online-Zahlung ist auf diesem Server noch nicht eingerichtet (Stripe-Schlüssel fehlen). Tarifwechsel macht bis dahin der Betreiber.</Notice>}</div></>}
      </Card>
      <Card title="Daten und Datenschutz">
        <p className="mb-3 text-sm text-muted">Export enthält alle Daten dieses Unternehmens als JSON (ohne Zugangsdaten). Löschen entfernt das Unternehmen mit allen Leads, Seiten und Protokollen endgültig. Einzelne Leads löscht du im CRM.</p>
        {can(ctx.role, "data:export") && <ButtonLink href="/api/export" variant="secondary">Alle Daten exportieren</ButtonLink>}
        {can(ctx.role, "workspace:delete") && (
          <ActionForm action={deleteWorkspaceAction} className="mt-5 max-w-md space-y-2 border-t border-line pt-4">
            <Field label={`Zum Löschen den Namen eingeben: ${w.name}`}><input name="confirm" className={inputCls} autoComplete="off" /></Field>
            <SubmitButton variant="danger">Unternehmen endgültig löschen</SubmitButton>
          </ActionForm>
        )}
      </Card>
      <Card title="Aktivitätsprotokoll (letzte 25)">
        <ul className="divide-y divide-line text-sm">{audit.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span><code className="text-xs">{a.action}</code> <span className="text-xs text-muted">({a.actorType})</span></span><span className="text-xs text-muted">{fmtDate(a.createdAt, true)}</span></li>)}</ul>
      </Card>
      <p className="text-xs text-muted">Fehlt etwas? <Link href="/help" className="underline">Hilfe</Link></p>
    </div>
  );
}
