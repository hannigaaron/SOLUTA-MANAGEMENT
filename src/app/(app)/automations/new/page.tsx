import { redirect } from "next/navigation";
import { requireCtx } from "@/lib/session";
import { AutomationBuilder } from "@/components/automation-builder";
import { ACTION_META } from "@/server/automations/meta";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/rbac";

export const metadata = { title: "Neue Automatisierung" };

export default async function NewAutomation() {
  const { ctx } = await requireCtx();
  if (!can(ctx.role, "automations:write")) redirect("/automations");
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Neue Automatisierung" subtitle="Lege Auslöser und Schritte fest. Gespeichert wird zunächst als Entwurf." />
      <AutomationBuilder name="" description="" triggerType="lead_created" toStage="" initialSteps={[{ id: "s1", type: "notify", config: { title: "Neuer Lead: {{lead.name}}" } }]} actions={ACTION_META} readOnly={false} />
    </div>
  );
}
