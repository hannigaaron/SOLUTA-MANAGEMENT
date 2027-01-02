import type { Role } from "./rbac";
import type { Actor } from "./audit";

/**
 * Jede Service-Funktion bekommt einen Ctx. Der Ctx wird ausschließlich aus einer geprüften Mitgliedschaft
 * erzeugt (siehe lib/auth.ts#requireCtx). Jede Abfrage MUSS auf ctx.workspaceId filtern.
 */
export type Ctx = {
  userId: string | null;
  workspaceId: string;
  organizationId: string;
  role: Role;
  actor: Actor;
};
