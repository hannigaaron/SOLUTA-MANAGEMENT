export const ROLES = ["owner", "admin", "manager", "member", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Inhaber",
  admin: "Admin",
  manager: "Manager",
  member: "Mitarbeiter",
  viewer: "Nur lesen",
};

export type Permission =
  | "read"
  | "crm:write"
  | "content:write"
  | "shop:write"
  | "funnels:write"
  | "automations:write"
  | "ai:use"
  | "agents:write"
  | "approvals:decide"
  | "integrations:manage"
  | "team:manage"
  | "billing:manage"
  | "workspace:manage"
  | "data:export"
  | "workspace:delete";

const ALL: Permission[] = [
  "read", "crm:write", "content:write", "shop:write", "funnels:write", "automations:write", "ai:use", "agents:write",
  "approvals:decide", "integrations:manage", "team:manage", "billing:manage", "workspace:manage", "data:export", "workspace:delete",
];

const GRANTS: Record<Role, Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== "workspace:delete" && p !== "billing:manage"),
  manager: ["read", "crm:write", "content:write", "shop:write", "funnels:write", "automations:write", "ai:use", "agents:write", "approvals:decide"],
  member: ["read", "crm:write", "content:write", "ai:use"],
  viewer: ["read"],
};

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[role]?.includes(permission) ?? false;
}

export class ForbiddenError extends Error {
  constructor(message = "Dafür hast du keine Berechtigung.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function assertCan(role: Role, permission: Permission) {
  if (!can(role, permission)) throw new ForbiddenError();
}
