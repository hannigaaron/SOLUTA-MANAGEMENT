import { headers } from "next/headers";
import { requireCtx } from "@/lib/session";
import { can } from "@/lib/rbac";
import { shopifyStatus } from "@/server/shopify";
import { listApiTokens } from "@/server/api-tokens";
import { Badge, Card, Field, inputCls, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { connectShopifyAction, syncShopifyAction, disconnectShopifyAction, createApiTokenAction, revokeApiTokenAction } from "@/app/actions";

export const metadata = { title: "Verbinden" };
export const dynamic = "force-dynamic";

export default async function ConnectPage() {
  const { ctx } = await requireCtx();
  const manage = can(ctx.role, "integrations:manage");
  const write = can(ctx.role, "shop:write");
  const [shopify, tokens] = await Promise.all([shopifyStatus(ctx), manage ? listApiTokens(ctx) : Promise.resolve([])]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "deine-adresse";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const mcpUrl = `${proto}://${host}/api/mcp`;
  return (
    <div className="space-y-6">
      <PageHeader title="Verbinden" subtitle="Hole Bestellungen automatisch aus deinem Shop und lass Claude mit deinen Shop-Zahlen arbeiten." />

      <Card title="Shopify">
        {shopify.connected ? (
          <div className="space-y-3">
            <p className="text-sm">Verbunden mit <strong>{shopify.shop}</strong> <Badge tone={shopify.status === "connected" ? "ok" : "danger"}>{shopify.status === "connected" ? "Aktiv" : "Fehler"}</Badge></p>
            {shopify.lastError && <Notice tone="danger">{shopify.lastError}</Notice>}
            {write && (
              <ActionForm action={syncShopifyAction} className="flex flex-wrap items-end gap-2">
                <Field label="Zeitraum in Tagen"><input name="days" defaultValue="30" inputMode="numeric" className={inputCls + " w-28"} /></Field>
                <SubmitButton>Jetzt Bestellungen abgleichen</SubmitButton>
              </ActionForm>
            )}
            <p className="text-xs text-muted">Soluta liest nur Bestellungen. Es ändert nichts in deinem Shop. Den täglichen Abgleich schaltest du unter Automatik ein (Aktion: Shopify-Bestellungen abgleichen). Ordne im Produkt die Shopify-Kennung (SKU oder Titel) ein, sonst bleiben Positionen unzugeordnet.</p>
            {manage && <ActionForm action={disconnectShopifyAction}><ConfirmButton message="Shopify trennen? Bereits abgeglichene Bestellungen bleiben erhalten.">Trennen</ConfirmButton></ActionForm>}
          </div>
        ) : manage ? (
          <ActionForm action={connectShopifyAction} className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Shopify: Einstellungen, Apps und Vertriebskanäle, App-Entwicklung, eine App erstellen.</li>
              <li>Unter Admin-API-Zugriffsbereiche das Recht read_orders auswählen (für Bestellungen älter als 60 Tage zusätzlich read_all_orders).</li>
              <li>App installieren und das Admin-API-Zugriffstoken kopieren. Es beginnt meist mit shpat_.</li>
            </ol>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Shop-Adresse" hint="dein-shop.myshopify.com"><input name="shop" required className={inputCls} /></Field>
              <Field label="Admin-API-Zugriffstoken" hint="Wird verschlüsselt gespeichert"><input name="token" type="password" required autoComplete="off" className={inputCls} /></Field>
            </div>
            <SubmitButton>Verbindung prüfen und speichern</SubmitButton>
            <p className="text-xs text-muted">Diese Anbindung ist nach der Shopify-Dokumentation gebaut, aber noch nicht an einem echten Shop getestet. Prüfe die ersten Bestellungen gegen deine Shopify-Übersicht.</p>
          </ActionForm>
        ) : <p className="text-sm text-muted">Nur Admins können Shopify verbinden.</p>}
      </Card>

      <Card title="Amboras">
        <p className="text-sm">Amboras bietet laut eigener Entwicklerdokumentation eine API (Bestellungen abrufen und als CSV exportieren), aber keine dokumentierten Webhooks für Bestellungen. Eine automatische Anbindung in Soluta ist deshalb noch nicht gebaut und steht als nicht verfügbar da.</p>
        <p className="mt-2 text-sm">Bis dahin: Bestellungen aus Amboras als CSV exportieren und unter Bestellungen im Produkt importieren. Oder Claude verbindet sich mit beiden Seiten, siehe unten.</p>
      </Card>

      <Card title="Claude mit Soluta verbinden">
        <p className="text-sm">Claude kann deinen Shop lesen und Zahlen eintragen: Überblick, Produktberichte, Monatsabschluss, Werbeausgaben, Bestellungen, Abwicklung, Kundenanfragen und Produktstatus. Löschen und Zahlungen gibt es dabei nicht. Anzeigen kann Claude nicht pausieren, das machst du im Werbekonto.</p>
        <div className="mt-3 rounded-lg bg-stone-50 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-muted">Adresse des Servers</p><p className="break-all font-mono">{mcpUrl}</p></div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Unten einen Schlüssel erzeugen und sofort kopieren.</li>
          <li>Claude Code: <span className="font-mono text-ink">claude mcp add --transport http soluta-shop {mcpUrl} --header &quot;Authorization: Bearer DEIN_SCHLÜSSEL&quot;</span></li>
          <li>Die Adresse muss aus dem Internet erreichbar sein (https). Auf deinem Rechner unter localhost kann die Claude-App im Browser den Server nicht erreichen.</li>
        </ol>
        {manage ? (
          <div className="mt-4 space-y-3">
            <ActionForm action={createApiTokenAction} className="flex flex-wrap items-end gap-2" resetOnSuccess>
              <Field label="Name des Schlüssels"><input name="name" required defaultValue="Claude" className={inputCls} /></Field>
              <SubmitButton variant="secondary">Schlüssel erzeugen</SubmitButton>
            </ActionForm>
            {tokens.length > 0 && <ul className="divide-y divide-line text-sm">{tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2 py-2"><span className="flex-1">{t.name}<span className="block text-xs text-muted">{t.revokedAt ? "widerrufen" : t.lastUsedAt ? `zuletzt genutzt ${t.lastUsedAt.toLocaleString("de-DE")}` : "noch nie genutzt"}</span></span>
                {!t.revokedAt && <ActionForm action={revokeApiTokenAction}><input type="hidden" name="id" value={t.id} /><ConfirmButton message="Schlüssel widerrufen? Programme mit diesem Schlüssel verlieren sofort den Zugriff.">Widerrufen</ConfirmButton></ActionForm>}</li>))}</ul>}
          </div>
        ) : <p className="mt-3 text-sm text-muted">Nur Admins können Schlüssel erzeugen.</p>}
      </Card>
    </div>
  );
}
