import { sql } from "drizzle-orm";
import { db } from "@/db";
import { UserError } from "@/lib/errors";
import { getPlan } from "@/lib/plans";
import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { listWorkspacesForUser } from "@/server/accounts";

export type AgencyRow = {
  id: string; name: string; role: string;
  leads: number; newLeads30: number; wonLeads30: number; openTasks: number; overdueTasks: number;
  activeAutomations: number; failedRuns7: number; pendingApprovals: number; lastLeadAt: Date | null;
};

/**
 * Überblick über alle Workspaces der Organisation, in denen der Nutzer Inhaber oder Admin ist.
 * Es werden nur Workspaces mit echter Mitgliedschaft angezeigt. Kennzahlen kommen direkt aus der Datenbank.
 */
export async function agencyOverview(userId: string, organizationId: string): Promise<AgencyRow[]> {
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)).limit(1);
  if (!org || !getPlan(org.plan).features.agency) throw new UserError("Das Agentur-Dashboard gibt es im Agency-Tarif.");
  const mine = (await listWorkspacesForUser(userId)).filter((w) => w.organizationId === organizationId && (w.role === "owner" || w.role === "admin"));
  const rows: AgencyRow[] = [];
  for (const w of mine) {
    const r = await db.execute(sql`
      select
        (select count(*)::int from leads where workspace_id = ${w.id}) as leads,
        (select count(*)::int from leads where workspace_id = ${w.id} and created_at > now() - interval '30 days') as new_leads30,
        (select count(*)::int from leads where workspace_id = ${w.id} and customer_since > now() - interval '30 days') as won_leads30,
        (select count(*)::int from tasks where workspace_id = ${w.id} and done_at is null) as open_tasks,
        (select count(*)::int from tasks where workspace_id = ${w.id} and done_at is null and due_at < now()) as overdue_tasks,
        (select count(*)::int from automations where workspace_id = ${w.id} and status = 'active') as active_automations,
        (select count(*)::int from automation_runs where workspace_id = ${w.id} and status = 'failed' and created_at > now() - interval '7 days') as failed_runs7,
        ((select count(*)::int from outbound_messages where workspace_id = ${w.id} and status = 'draft') + (select count(*)::int from pending_actions where workspace_id = ${w.id} and status = 'pending')) as pending_approvals,
        (select max(created_at) from leads where workspace_id = ${w.id}) as last_lead_at
    `);
    const x = r.rows[0] as Record<string, number | string | null>;
    rows.push({
      id: w.id, name: w.name, role: w.role,
      leads: Number(x.leads), newLeads30: Number(x.new_leads30), wonLeads30: Number(x.won_leads30),
      openTasks: Number(x.open_tasks), overdueTasks: Number(x.overdue_tasks), activeAutomations: Number(x.active_automations),
      failedRuns7: Number(x.failed_runs7), pendingApprovals: Number(x.pending_approvals),
      lastLeadAt: x.last_lead_at ? new Date(x.last_lead_at as string) : null,
    });
  }
  return rows;
}
