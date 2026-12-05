import { requireCtx } from "@/lib/session";
import { listInvitations, listMembers } from "@/server/team";
import { Badge, Card, Field, inputCls, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { changeRoleAction, createWorkspaceAction, inviteAction, removeMemberAction } from "@/app/actions";
import { ROLES, ROLE_LABEL, can } from "@/lib/rbac";
import { getPlan } from "@/lib/plans";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { listWorkspacesForUser } from "@/server/accounts";

export const metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const { ctx, user, active } = await requireCtx();
  const [members, invites, wsList] = await Promise.all([listMembers(ctx), listInvitations(ctx), listWorkspacesForUser(user.id)]);
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  const manage = can(ctx.role, "team:manage");
  return (
    <div>
      <PageHeader title="Team" subtitle={`${active.name}: Mitarbeiter, Rollen und Zugriff.`} />
      <Card className="p-0"><ul className="divide-y divide-line">{members.map((m) => (
        <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0"><p className="text-sm font-medium">{m.name}{m.userId === user.id && <span className="ml-2 text-xs text-muted">(du)</span>}</p><p className="truncate text-xs text-muted">{m.email}</p></div>
          {manage && m.role !== "owner" ? (
            <div className="flex items-center gap-2">
              <ActionForm action={changeRoleAction} className="flex gap-2"><input type="hidden" name="userId" value={m.userId} /><select name="role" defaultValue={m.role} aria-label={`Rolle von ${m.name}`} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm">{ROLES.filter((r) => r !== "owner").map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select><SubmitButton variant="secondary">OK</SubmitButton></ActionForm>
              <ActionForm action={removeMemberAction}><input type="hidden" name="userId" value={m.userId} /><SubmitButton variant="ghost">Entfernen</SubmitButton></ActionForm>
            </div>
          ) : <Badge tone="brand">{ROLE_LABEL[m.role as keyof typeof ROLE_LABEL]}</Badge>}
        </li>))}</ul></Card>
      {invites.length > 0 && <p className="mt-3 text-sm text-muted">{invites.length} offene Einladung(en): {invites.map((i) => i.email).join(", ")}</p>}
      {manage && (
        <Card title="Mitarbeiter einladen" className="mt-6">
          {!plan.features.team ? <Notice tone="neutral">Teamfunktionen sind ab dem Pro-Tarif verfügbar. Dein Tarif: {plan.name}.</Notice> : (
            <ActionForm action={inviteAction} className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
              <Field label="E-Mail"><input name="email" type="email" required className={inputCls} /></Field>
              <Field label="Rolle"><select name="role" defaultValue="member" className={inputCls}>{ROLES.filter((r) => r !== "owner" && (r !== "admin" || ctx.role === "owner")).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
              <SubmitButton>Einladen</SubmitButton>
            </ActionForm>
          )}
          <p className="mt-2 text-xs text-muted">Du erhältst einen Einladungslink zum Weitergeben. Ein automatischer Versand der Einladungsmail ist noch nicht eingebaut.</p>
        </Card>
      )}
      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Unternehmen und Kunden-Workspaces</h2>
        <Card className="p-0"><ul className="divide-y divide-line">{wsList.map((w) => <li key={w.id} className="flex justify-between px-4 py-2.5 text-sm"><span>{w.name}</span><Badge>{ROLE_LABEL[w.role as keyof typeof ROLE_LABEL]}</Badge></li>)}</ul></Card>
        {ctx.role === "owner" && (plan.maxWorkspaces > 1 ? (
          <ActionForm action={createWorkspaceAction} className="mt-3 flex gap-2"><input name="name" placeholder="Name des neuen Unternehmens" aria-label="Name des neuen Unternehmens" required className={inputCls} /><SubmitButton variant="secondary">Anlegen</SubmitButton></ActionForm>
        ) : <p className="mt-3 text-sm text-muted">Mehrere Unternehmen (Agentur-Modus) gibt es im Agency-Tarif. Dein Tarif {plan.name} erlaubt {plan.maxWorkspaces}.</p>)}
        <p className="mt-2 text-xs text-muted">Jedes Unternehmen hat getrennte Daten, CRM, Automationen und Integrationen. Ein agenturweites Dashboard über alle Kunden ist noch nicht gebaut.</p>
      </section>
    </div>
  );
}
