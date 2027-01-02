import { eq } from "drizzle-orm";
import { requireCtx } from "@/lib/session";
import { db, schema } from "@/db";
import { listDomains, verifyRecordName, verifyRecordValue, platformHosts } from "@/server/domains";
import { getPlan } from "@/lib/plans";
import { can } from "@/lib/rbac";
import { Badge, Card, Field, inputCls, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { addDomainAction, domainHomeAction, removeDomainAction, verifyDomainAction } from "@/app/actions";

export const metadata = { title: "Eigene Domains" };
export const dynamic = "force-dynamic";

export default async function DomainsPage() {
  const { ctx } = await requireCtx();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  const [domains, pages] = await Promise.all([listDomains(ctx), db.select({ slug: schema.pages.slug, title: schema.pages.title, published: schema.pages.published }).from(schema.pages).where(eq(schema.pages.workspaceId, ctx.workspaceId))]);
  const manage = can(ctx.role, "workspace:manage");
  const target = process.env.CUSTOM_DOMAIN_TARGET || platformHosts().find((h) => h !== "localhost" && h !== "127.0.0.1") || "(Adresse deiner Soluta-Installation)";
  return (
    <div>
      <PageHeader title="Eigene Domains" subtitle="Zeige deine Landingpages unter deiner eigenen Adresse, z. B. coaching.deine-firma.de." />
      {plan.maxCustomDomains === 0 && <Notice tone="neutral">Eigene Domains gibt es ab dem Pro-Tarif. Dein Tarif: {plan.name}.</Notice>}
      {domains.length > 0 && (
        <div className="space-y-4">{domains.map((d) => (
          <Card key={d.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{d.hostname}</p>
              {d.verifiedAt ? <Badge tone="ok">Bestätigt</Badge> : <Badge tone="warn">Wartet auf DNS</Badge>}
            </div>
            {!d.verifiedAt && (
              <div className="mt-3 space-y-2 text-sm">
                <p>Lege bei deinem Domain-Anbieter diese zwei DNS-Einträge an:</p>
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full min-w-[34rem] text-left text-xs">
                    <thead className="bg-stone-50 uppercase text-muted"><tr><th className="px-3 py-2">Typ</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Wert</th></tr></thead>
                    <tbody>
                      <tr className="border-t border-line"><td className="px-3 py-2">CNAME</td><td className="px-3 py-2 font-mono">{d.hostname}</td><td className="px-3 py-2 font-mono">{target}</td></tr>
                      <tr className="border-t border-line"><td className="px-3 py-2">TXT</td><td className="px-3 py-2 font-mono">{verifyRecordName(d.hostname)}</td><td className="px-3 py-2 font-mono break-all">{verifyRecordValue(d.verificationToken)}</td></tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted">Bei einer Hauptdomain ohne Subdomain (z. B. deine-firma.de) erlaubt dein Anbieter statt CNAME oft nur A-Einträge. Nutze dann besser eine Subdomain. Der TXT-Eintrag beweist, dass die Domain dir gehört. Erst danach wird sie ausgeliefert.</p>
                {d.lastCheckError && <Notice tone="warn">{d.lastCheckError}</Notice>}
              </div>
            )}
            {d.verifiedAt && (
              <ActionForm action={domainHomeAction} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={d.id} />
                <Field label="Startseite der Domain"><select name="slug" defaultValue={d.homePageSlug ?? ""} className={inputCls} disabled={!manage}><option value="">Keine</option>{pages.filter((p) => p.published).map((p) => <option key={p.slug} value={p.slug}>{p.title}</option>)}</select></Field>
                {manage && <SubmitButton variant="secondary">Speichern</SubmitButton>}
                <a className="text-sm text-brand underline" href={`https://${d.hostname}`} target="_blank" rel="noreferrer">Öffnen</a>
              </ActionForm>
            )}
            {manage && (
              <div className="mt-3 flex gap-2">
                {!d.verifiedAt && <ActionForm action={verifyDomainAction}><input type="hidden" name="id" value={d.id} /><SubmitButton>Prüfen</SubmitButton></ActionForm>}
                <ActionForm action={removeDomainAction}><input type="hidden" name="id" value={d.id} /><SubmitButton variant="ghost">Entfernen</SubmitButton></ActionForm>
              </div>
            )}
          </Card>))}</div>
      )}
      {manage && plan.maxCustomDomains > 0 && (
        <Card title="Domain hinzufügen" className="mt-6">
          <ActionForm action={addDomainAction} className="flex flex-wrap items-end gap-2">
            <Field label="Domain"><input name="hostname" required placeholder="coaching.deine-firma.de" className={inputCls} /></Field>
            <SubmitButton>Hinzufügen</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-muted">Dein Tarif {plan.name} erlaubt {plan.maxCustomDomains} Domains. Das HTTPS-Zertifikat stellt dein Hosting aus. Siehe SETUP.md, Abschnitt Eigene Domains.</p>
        </Card>
      )}
    </div>
  );
}
