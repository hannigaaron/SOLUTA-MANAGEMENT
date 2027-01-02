import { requireCtx } from "@/lib/session";
import { listIntegrations } from "@/server/integrations/store";
import { Badge, Card, Field, inputCls, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createInboundTokenAction, disconnectAction, saveSmtpAction } from "@/app/actions";
import { aiConfigured } from "@/server/ai/client";
import { can } from "@/lib/rbac";
import { ConfirmButton } from "@/components/confirm-button";

export const metadata = { title: "Integrationen" };
export const dynamic = "force-dynamic";

const PLANNED = [
  ["Instagram und Facebook", "Beiträge planen und veröffentlichen, Nachrichten lesen. Braucht Meta-App-Prüfung (App Review)."],
  ["LinkedIn", "Beiträge veröffentlichen über die offizielle API."],
  ["Meta Ads und Google Ads", "Kampagnen und Kennzahlen lesen. Braucht Entwicklerzugang und Genehmigung der Plattformen."],
  ["Google Analytics, Sheets, Gmail, Kalender", "OAuth-Anbindung über Google Cloud."],
  ["Stripe", "Zahlungen für Umsatz-Kennzahlen und Abrechnung deiner Kunden."],
  ["Calendly", "Terminbuchungen als Auslöser für Automationen."],
  ["MailerLite, Brevo, HubSpot", "Anbindung bestehender E-Mail- und CRM-Dienste."],
];

export default async function IntegrationsPage() {
  const { ctx } = await requireCtx();
  const list = await listIntegrations(ctx);
  const smtp = list.find((i) => i.provider === "smtp");
  const inboundHook = list.find((i) => i.provider === "inbound_webhook");
  const manage = can(ctx.role, "integrations:manage");
  return (
    <div>
      <PageHeader title="Integrationen" subtitle="Hier siehst du ehrlich, was verbunden werden kann und was noch nicht." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="E-Mail-Versand (SMTP)" action={<Badge tone={smtp ? "ok" : process.env.SMTP_URL ? "brand" : "neutral"}>{smtp ? "Verbunden" : process.env.SMTP_URL ? "Über Server-Konfiguration" : "Nicht verbunden"}</Badge>}>
          <p className="mb-3 text-sm text-muted">Versendet freigegebene E-Mails aus dem Postausgang über deinen Mailserver. Zugangsdaten werden verschlüsselt gespeichert und nie im Browser angezeigt.</p>
          {smtp && <p className="mb-3 text-xs text-muted">Server: {String(smtp.meta.host)} · Absender: {String(smtp.meta.from)} · geprüft {fmtDate(smtp.lastCheckedAt, true)}</p>}
          {manage ? (
            <ActionForm action={saveSmtpAction} className="space-y-3">
              <Field label="SMTP-Adresse" hint="Format: smtps://benutzer:passwort@smtp.beispiel.de:465"><input name="url" type="password" autoComplete="off" required className={inputCls} placeholder="smtps://…" /></Field>
              <Field label="Absender"><input name="from" required className={inputCls} placeholder="Name <info@deinefirma.de>" /></Field>
              <SubmitButton>Verbindung testen und speichern</SubmitButton>
            </ActionForm>
          ) : <p className="text-sm text-muted">Nur Admins können Integrationen verwalten.</p>}
          {smtp && manage && <form action={disconnectAction} className="mt-3"><input type="hidden" name="provider" value="smtp" /><ConfirmButton message="Verbindung trennen? Zugangsdaten werden gelöscht." variant="secondary">Trennen</ConfirmButton></form>}
        </Card>
        <Card title="Webhooks (ausgehend)" action={<Badge tone="ok">Verfügbar</Badge>}>
          <p className="text-sm text-muted">Als Schritt „Webhook aufrufen“ in jeder Automatisierung. So verbindest du eigene Systeme oder Dienste wie Zapier oder Make, die eine Webhook-URL anbieten. Interne und private Adressen sind aus Sicherheitsgründen gesperrt.</p>
        </Card>
        <Card title="Formulare (eingehend)" action={<Badge tone="ok">Verfügbar</Badge>}>
          <p className="text-sm text-muted">Formulare auf Soluta-Seiten erzeugen Leads mit dokumentierter Einwilligung.</p>
        </Card>
        <Card title="Webhook (eingehend)" action={<Badge tone={inboundHook ? "ok" : "neutral"}>{inboundHook ? "Token aktiv" : "Kein Token"}</Badge>}>
          <p className="mb-3 text-sm text-muted">Externe Dienste wie Zapier, Make oder dein Kalender können Leads per POST anlegen. Sende JSON mit name oder email (optional phone, company, notes, source, consent) und den Header Authorization: Bearer TOKEN.</p>
          <p className="mb-3 break-all rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs">POST {process.env.APP_URL || "http://localhost:3000"}/api/webhooks/leads/{ctx.workspaceId}</p>
          {inboundHook && <p className="mb-3 text-xs text-muted">Aktiver Token beginnt mit {String(inboundHook.meta.prefix)}… (Der volle Token wird nur bei der Erzeugung angezeigt.)</p>}
          {manage ? (
            <ActionForm action={createInboundTokenAction}>
              <SubmitButton variant="secondary">{inboundHook ? "Neuen Token erzeugen (alter wird ungültig)" : "Token erzeugen"}</SubmitButton>
            </ActionForm>
          ) : <p className="text-sm text-muted">Nur Admins können Tokens erzeugen.</p>}
        </Card>
        <Card title="KI (Claude)" action={<Badge tone={aiConfigured() ? "ok" : "warn"}>{aiConfigured() ? "Eingerichtet" : "Nicht eingerichtet"}</Badge>}>
          <p className="text-sm text-muted">Die KI läuft serverseitig über einen API-Schlüssel des Betreibers (ANTHROPIC_API_KEY), getrennt von jedem persönlichen Konto. Der Verbrauch wird pro Tarif begrenzt.</p>
        </Card>
      </div>
      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Geplant, noch nicht verfügbar</h2>
        <Notice tone="neutral">Diese Integrationen sind nicht gebaut. Es gibt keine Schein-Verbindung. Gründe und Voraussetzungen stehen in INTEGRATIONS.md.</Notice>
        <ul className="mt-3 grid gap-2 md:grid-cols-2">{PLANNED.map(([n, d]) => <li key={n} className="rounded-xl border border-line bg-surface p-4"><p className="flex items-center justify-between text-sm font-medium">{n}<Badge>Geplant</Badge></p><p className="mt-1 text-sm text-muted">{d}</p></li>)}</ul>
      </section>
    </div>
  );
}
