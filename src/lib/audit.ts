import { db, schema } from "@/db";

export type Actor = { type: "user" | "ai" | "automation" | "system" | "public"; id?: string | null };

export async function audit(
  workspaceId: string | null,
  actor: Actor,
  action: string,
  entity?: string,
  entityId?: string,
  data: Record<string, unknown> = {},
) {
  await db.insert(schema.auditLogs).values({
    workspaceId,
    actorId: actor.id ?? null,
    actorType: actor.type,
    action,
    entity,
    entityId,
    data,
  });
}
