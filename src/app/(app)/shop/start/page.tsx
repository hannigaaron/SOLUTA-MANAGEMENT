import Link from "next/link";
import { requireCtx } from "@/lib/session";
import { doneSteps } from "@/server/shop";
import { START_STEPS } from "@/lib/shop-content";
import { can } from "@/lib/rbac";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { shopStepAction } from "@/app/actions";

export const metadata = { title: "Start-Anleitung" };
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const { ctx } = await requireCtx();
  const done = new Set(await doneSteps(ctx));
  const canEdit = can(ctx.role, "workspace:manage");
  const total = START_STEPS.reduce((s, x) => s + x.minutes, 0);
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/shop" className="text-muted hover:underline">← Zurück zur Woche</Link></p>
      <PageHeader title="Start-Anleitung" subtitle={`${done.size} von ${START_STEPS.length} Schritten erledigt. Einmalig etwa ${Math.round(total / 60)} Stunden Aufwand, verteilt auf mehrere Wochen.`} />
      <Notice tone="neutral">Das ist eine Starthilfe, keine Rechts- oder Steuerberatung. Lass Firma, Steuern und Rechtstexte von einem Steuerberater oder Anwalt prüfen.</Notice>
      <ol className="mt-5 space-y-4">
        {START_STEPS.map((st, i) => (
          <li key={st.key}>
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand/10 text-sm font-semibold text-brand">{i + 1}</span>
                <h2 className="flex-1 text-base font-semibold">{st.title}</h2>
                <span className="text-xs text-muted">ca. {st.minutes} Min</span>
                {done.has(st.key) && <Badge tone="ok">Erledigt</Badge>}
              </div>
              <ul className="mt-3 list-disc space-y-1.5 pl-9 text-sm">{st.body.map((b) => <li key={b}>{b}</li>)}</ul>
              {canEdit && (
                <ActionForm action={shopStepAction} className="mt-3 pl-9">
                  <input type="hidden" name="key" value={st.key} />
                  <input type="hidden" name="done" value={done.has(st.key) ? "0" : "1"} />
                  <SubmitButton variant={done.has(st.key) ? "ghost" : "secondary"}>{done.has(st.key) ? "Als offen markieren" : "Als erledigt markieren"}</SubmitButton>
                </ActionForm>
              )}
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}
