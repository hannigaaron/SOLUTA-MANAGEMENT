import { UserError } from "@/lib/errors";
import { ForbiddenError } from "@/lib/rbac";

export type ActionState = { error?: string; ok?: string; data?: Record<string, unknown> } | null;

/** Fängt erwartbare Fehler ab und macht daraus verständliche Meldungen. Redirects (Next-intern) laufen durch. */
export function safe<A extends unknown[]>(fn: (...args: A) => Promise<ActionState | void>) {
  return async (...args: A): Promise<ActionState> => {
    try {
      return (await fn(...args)) ?? { ok: "Gespeichert." };
    } catch (e) {
      if (e instanceof UserError) return { error: e.hint ? `${e.message} ${e.hint}` : e.message };
      if (e instanceof ForbiddenError) return { error: e.message };
      if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_")) throw e;
      console.error("[action]", e);
      return { error: "Das hat nicht geklappt. Bitte versuche es noch einmal." };
    }
  };
}

export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}
