import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { buildCtx, listWorkspacesForUser, userFromSession, SESSION_DAYS } from "@/server/accounts";
import type { Ctx } from "@/lib/ctx";

export const SESSION_COOKIE = "soluta_session";
export const WS_COOKIE = "soluta_ws";

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_DAYS * 86400 });
}
export async function setWorkspaceCookie(id: string) {
  (await cookies()).set(WS_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 86400 });
}

export const getUser = cache(async () => userFromSession((await cookies()).get(SESSION_COOKIE)?.value));

export async function requireUser() {
  const u = await getUser();
  if (!u) redirect("/login");
  return u;
}

/** Löst den aktiven Workspace auf. Der Cookie ist nur ein Hinweis: gültig ist er nur mit echter Mitgliedschaft. */
export const getSession = cache(async () => {
  const user = await getUser();
  if (!user) return null;
  const workspaces = await listWorkspacesForUser(user.id);
  if (workspaces.length === 0) return null;
  const wanted = (await cookies()).get(WS_COOKIE)?.value;
  const active = workspaces.find((w) => w.id === wanted) ?? workspaces[0];
  const ctx = (await buildCtx(user.id, active.id)) as Ctx;
  return { user, workspaces, active, ctx };
});

export async function requireCtx() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}
