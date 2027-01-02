import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { requireCtx } from "@/lib/session";
import { db, schema } from "@/db";
import { PageHeader } from "@/components/ui";
import { Chat } from "@/components/chat";
import { conversationMessages, listConversations } from "@/server/ai/command";
import { aiConfigured } from "@/server/ai/client";
import { AgentForm } from "@/components/agent-form";
import { deleteAgentAction } from "@/app/actions";
import { ConfirmButton } from "@/components/confirm-button";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function AgentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ c?: string }> }) {
  const { id } = await params; const { c } = await searchParams;
  const { ctx } = await requireCtx();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [agent] = await db.select().from(schema.aiAgents).where(and(eq(schema.aiAgents.id, id), eq(schema.aiAgents.workspaceId, ctx.workspaceId))).limit(1);
  if (!agent) notFound();
  const convs = await listConversations(ctx, id);
  const msgs = c ? await conversationMessages(ctx, c) : [];
  const reason = !agent.enabled ? "Dieser Agent ist ausgeschaltet." : !aiConfigured() ? "Die KI ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt)." : undefined;
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/agents" className="text-muted hover:text-ink">← Agenten</Link></p>
      <PageHeader title={agent.name} subtitle={agent.role} />
      <div className="grid gap-6 xl:grid-cols-2">
        <div><Chat key={c ?? "new"} agentId={id} initial={msgs.filter((m) => m.text).map((m) => ({ role: m.role as "user" | "assistant", text: m.text }))} conversationId={c ?? null} suggestions={["Was kannst du für mich tun?"]} disabledReason={reason} />
          <ul className="mt-2 flex flex-wrap gap-2 text-sm"><li><Link href={`/agents/${id}`} className="underline">Neues Gespräch</Link></li>{convs.slice(0, 5).map((x) => <li key={x.id}><Link href={`/agents/${id}?c=${x.id}`} className="text-muted underline">{x.title}</Link></li>)}</ul></div>
        {can(ctx.role, "agents:write") && <div><h2 className="mb-2 text-sm font-semibold">Einstellungen</h2><AgentForm agent={agent} />
          <form action={deleteAgentAction} className="mt-4"><input type="hidden" name="id" value={agent.id} /><ConfirmButton message="Agent löschen?">Agent löschen</ConfirmButton></form></div>}
      </div>
    </div>
  );
}
