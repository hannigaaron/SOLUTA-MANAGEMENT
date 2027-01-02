import { headers } from "next/headers";
import { requireCtx } from "@/lib/session";
import { can } from "@/lib/rbac";
import { connectionStatus } from "@/server/integrations/store";
import { listApiTokens } from "@/server/api-tokens";
import { Badge, Card, Field, fmtDate, inputCls, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmButton } from "@/components/confirm-button";
import { connectShopifyAction, syncShopifyAction, disconnectShopifyAction, connectMetaAction, syncMetaAction, disconnectMetaAction, createApiTokenAction, revokeApiTokenAction } from "@/app/actions";

export const metadata = { title: "Verbinden" };
export const dynamic = "force-dynamic";

type Conn = { status: string; lastCheckedAt: Date | null; lastError: string | null };
type Act = typeof syncShopifyAction;

function Connected({ name, conn, text, write, manage, sync, off }: { name: string; conn: Conn; text: string; write: boolean; manage: boolean; sync: Act; off: Act }) {
  const ok = conn.status === "connected";
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-sm"><strong>{name}</strong><Badge tone={ok ? "ok" : "danger"}>{ok ? "Läuft" : "Fehler"}</Badge><span className="text-muted">Letzter Abgleich: {fmtDate(conn.lastCheckedAt, true)}</span></p>
      {conn.lastError && <Notice tone="danger">{conn.lastError}</Notice>}
      <p className="text-sm text-muted">{text}</p>
      <div className="flex flex-wrap items-start gap-2">
        {write && <ActionForm action={sync}><SubmitButton variant="secondary">Jetzt abgleichen</SubmitButton></ActionForm>}
        {manage && <ActionForm action={off}><ConfirmButton message="Verbindung trennen? Die bisherigen Daten bleiben erhalten.">Trennen</ConfirmButton></ActionForm>}
      </div>
    </div>
  );
}

export default async function ConnectPage() {
  const { ctx } = await requireCtx();
  const manage = can(ctx.role, "integrations:manage");
  const write = can(ctx.role, "shop:write");
  const [shopify, meta, tokens] = await Promise.all([connectionStatus(ctx, "shopify"), connectionStatus(ctx, "meta_ads"), manage ? listApiTokens(ctx) : Promise.resolve([])]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "deine-adresse";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const mcpUrl = `${proto}://${host}/api/mcp`;
  return (
    <div className="space-y-6">
      <PageHeader title="Verbinden" subtitle="Einmal verbinden, dann tippst du Bestellungen und Werbeausgaben nicht mehr ab." />

      <Card title="Shopify: Bestellungen und Sendungsnummern">
        {shopify.connected ? (
          <Connected name={String(shopify.meta.shop ?? "")} conn={shopify} write={write} manage={manage} sync={syncShopifyAction} off={disconnectShopifyAction}
            text="Jeden Morgen um 7 Uhr holt Soluta neue Bestellungen, Erstattungen, Stornos und Sendungsnummern der letzten 60 Tage. Soluta liest nur und ändert nichts in deinem Shop." />
        ) : manage ? (
          <ActionForm action={connectShopifyAction} className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Öffne das Shopify Dev Dashboard mit dem Konto, dem dein Shop gehört, und lege eine App an.</li>
              <li>Gib der App das Recht read_orders. Shopify verlangt dafür auch den Zugriff auf geschützte Kundendaten (Protected customer data).</li>
              <li>Installiere die App in deinem Shop.</li>
              <li>Kopiere Client-ID und Client-Secret aus den App-Einstellungen hierher.</li>
            </ol>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Shop-Adresse" hint="dein-shop.myshopify.com"><input name="shop" required className={inputCls} /></Field>
              <Field label="Client-ID"><input name="clientId" autoComplete="off" className={inputCls} /></Field>
              <Field label="Client-Secret" hint="Wird verschlüsselt gespeichert"><input name="clientSecret" type="password" autoComplete="off" className={inputCls} /></Field>
            </div>
            <details><summary className="cursor-pointer text-sm text-brand">Ich habe noch ein altes Token (beginnt mit shpat_)</summary><div className="mt-2 max-w-md"><Field label="Admin-API-Zugriffstoken"><input name="token" type="password" autoComplete="off" className={inputCls} /></Field></div></details>
            <SubmitButton>Verbinden und sofort abgleichen</SubmitButton>
            <p className="text-xs text-muted">Gebaut nach der Shopify-Dokumentation, noch nicht an einem echten Shop getestet. Vergleiche die ersten Bestellungen mit Shopify.</p>
          </ActionForm>
        ) : <p className="text-sm text-muted">Nur Admins können Shopify verbinden.</p>}
      </Card>

      <Card title="Meta: Werbeausgaben von Facebook und Instagram">
        {meta.connected ? (
          <Connected name={String(meta.meta.name || meta.meta.account || "")} conn={meta} write={write} manage={manage} sync={syncMetaAction} off={disconnectMetaAction}
            text="Jeden Morgen um 7 Uhr holt Soluta die Ausgaben der letzten 7 Tage. Die Zuordnung läuft über den Kampagnennamen: Er muss den Produktnamen enthalten. Soluta ändert keine Anzeigen." />
        ) : manage ? (
          <ActionForm action={connectMetaAction} className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Du brauchst eine eigene Meta-App und ein Zugriffstoken mit dem Recht ads_read für dein Werbekonto.</li>
              <li>Nutze ein Token eines Systemnutzers aus den Unternehmenseinstellungen. Ein normales Nutzer-Token läuft ab, dann musst du es hier erneuern.</li>
              <li>Schreibe den Produktnamen in den Namen jeder Kampagne.</li>
            </ol>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nummer des Werbekontos" hint="Nur Ziffern"><input name="account" required inputMode="numeric" className={inputCls} /></Field>
              <Field label="Zugriffstoken" hint="Wird verschlüsselt gespeichert"><input name="token" type="password" required autoComplete="off" className={inputCls} /></Field>
            </div>
            <SubmitButton>Verbinden und sofort abgleichen</SubmitButton>
            <p className="text-xs text-muted">Gebaut nach der Meta-Dokumentation, noch nicht an einem echten Werbekonto getestet. Vergleiche die ersten Werte mit dem Werbeanzeigenmanager.</p>
          </ActionForm>
        ) : <p className="text-sm text-muted">Nur Admins können Meta verbinden.</p>}
      </Card>

      <Card title="Amboras: nicht verfügbar">
        <p className="text-sm">Amboras bietet laut Dokumentation keine API-Schlüssel für andere Programme. Der Zugang läuft nur über die Anmeldung mit deinem Passwort, und das speichern wir nicht. Zwei Wege gehen trotzdem: Bestellungen als Tabelle exportieren und im Produkt importieren. Oder Claude mit Amboras und mit Soluta verbinden und die Zahlen übertragen lassen.</p>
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
