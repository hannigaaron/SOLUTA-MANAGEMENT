import { db, schema, pool } from "@/db";
import { registerAccount, buildCtx } from "@/server/accounts";
import { resetRateLimits } from "@/lib/rate-limit";

let n = 0;
export async function makeTenant(label = "Firma") {
  n += 1;
  const email = `u${Date.now()}${n}@example.com`;
  const r = await registerAccount({ name: `Tester ${n}`, email, password: "passwort-12345", workspaceName: `${label} ${Date.now()}${n}` });
  const ctx = (await buildCtx(r.userId, r.workspaceId))!;
  return { ...r, email, ctx };
}
export { db, schema, pool, resetRateLimits };
