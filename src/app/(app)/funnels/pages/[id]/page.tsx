import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/session";
import { getPage, listForms } from "@/server/funnels";
import { PageEditor } from "@/components/page-editor";
import { Badge, PageHeader, btn, cx, Notice } from "@/components/ui";
import { publishPageAction } from "@/app/actions";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PageEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, active } = await requireCtx();
  const page = await getPage(ctx, id);
  if (!page) notFound();
  const forms = await listForms(ctx);
  const write = can(ctx.role, "funnels:write");
  const url = `${process.env.APP_URL || ""}/p/${active.slug}/${page.slug}`;
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/funnels" className="text-muted hover:text-ink">← Funnels</Link></p>
      <PageHeader title={page.title} subtitle={<span className="flex items-center gap-2"><Badge tone={page.published ? "ok" : "neutral"}>{page.published ? "Live" : "Entwurf"}</Badge>{page.published && <a href={url} target="_blank" className="text-brand underline">{url}</a>}</span>}
        actions={write ? <form action={publishPageAction}><input type="hidden" name="pageId" value={page.id} /><input type="hidden" name="publish" value={page.published ? "0" : "1"} /><button className={cx(btn.base, page.published ? btn.secondary : btn.primary)}>{page.published ? "Offline nehmen" : "Veröffentlichen"}</button></form> : null} />
      {!page.published && <div className="mb-4"><Notice tone="neutral">Diese Seite ist noch nicht öffentlich. Erst nach „Veröffentlichen“ kann sie aufgerufen werden und Anfragen entgegennehmen.</Notice></div>}
      <PageEditor pageId={page.id} title={page.title} initial={page.blocks} primary={page.theme.primary} workspaceSlug={active.slug} readOnly={!write}
        defaultFormId={forms[0]?.id ?? ""} forms={forms.map((f) => ({ id: f.id, fields: f.fields, consentText: f.consentText, requireConsent: f.requireConsent, successMessage: f.successMessage, successPageSlug: f.successPageSlug }))} />
    </div>
  );
}
