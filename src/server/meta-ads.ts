import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { berlinDay } from "@/lib/shop-plan";
import { getCredentials, saveCredentials, disconnect, markStatus } from "@/server/integrations/store";

/**
 * Werbeausgaben aus Meta (Facebook und Instagram) über die offizielle Insights API. Nur lesen, Recht ads_read.
 * Soluta startet, pausiert und ändert keine Anzeigen.
 * Quelle: developers.facebook.com, Insights API, gelesen am 02.01.2027. Nur gegen nachgebaute Antworten getestet.
 */
const VERSION = process.env.META_API_VERSION || "v25.0";
export type MetaFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
type Cred = { account: string; token: string };

async function get<T>(path: string, params: Record<string, string>, token: string, fetcher: MetaFetch): Promise<T> {
  let res;
  try { res = await fetcher(`https://graph.facebook.com/${VERSION}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } }); }
  catch { throw new UserError("Meta ist nicht erreichbar.", "Versuche es später noch einmal."); }
  const body = (await res.json().catch(() => ({}))) as T & { error?: { code?: number } };
  if (res.ok && !body.error) return body;
  const code = body.error?.code;
  if (code === 190) throw new UserError("Das Meta-Token ist ungültig oder abgelaufen.", "Erzeuge ein neues Token und verbinde Meta noch einmal.");
  if (code === 10 || code === 200 || code === 100) throw new UserError("Meta erlaubt den Zugriff auf dieses Werbekonto nicht.", "Prüfe die Nummer des Werbekontos und das Recht ads_read.");
  if (code === 4 || code === 17 || code === 80000) throw new UserError("Meta ist gerade ausgelastet.", "Versuche es in einer Stunde noch einmal.");
  throw new UserError(`Meta antwortet mit Fehler ${code ?? res.status}.`);
}

export async function connectMeta(ctx: Ctx, accountRaw: string, tokenRaw: string, fetcher: MetaFetch = fetch as unknown as MetaFetch) {
  assertCan(ctx.role, "integrations:manage");
  const account = accountRaw.trim().replace(/^act_/, "");
  if (!/^\d{5,25}$/.test(account)) throw new UserError("Die Nummer des Werbekontos besteht nur aus Ziffern.", "Du findest sie im Werbeanzeigenmanager oben links in der Kontoauswahl.");
  const token = tokenRaw.trim();
  if (token.length < 20 || token.length > 1000 || /\s/.test(token)) throw new UserError("Das Meta-Token sieht nicht richtig aus.", "Kopiere es noch einmal ohne Leerzeichen.");
  const acc = await get<{ name?: string; currency?: string }>(`act_${account}`, { fields: "name,currency" }, token, fetcher);
  if (acc.currency !== "EUR") throw new UserError(`Dein Werbekonto rechnet in ${acc.currency ?? "einer unbekannten Währung"}.`, "Soluta rechnet nur in Euro. Nutze ein Werbekonto in EUR.");
  await saveCredentials(ctx, "meta_ads", { account, token }, { account, name: acc.name ?? "" });
}

export async function disconnectMeta(ctx: Ctx) { await disconnect(ctx, "meta_ads"); }

type Row = { campaign_name: string; date_start: string; spend: string; clicks?: string };
export type SpendSync = { days: number; unmatched: string[]; keptManual: number };

/** Holt Ausgaben je Kampagne und Tag und ordnet sie über den Kampagnennamen einem Produkt zu. Handeinträge bleiben. */
export async function syncMetaSpend(ctx: Ctx, opts: { days?: number; fetcher?: MetaFetch } = {}): Promise<SpendSync> {
  assertCan(ctx.role, "shop:write");
  const cred = await getCredentials<Cred>(ctx.workspaceId, "meta_ads");
  if (!cred) throw new UserError("Meta ist noch nicht verbunden.", "Verbinde dein Werbekonto unter Verbinden.");
  const fetcher = opts.fetcher ?? (fetch as unknown as MetaFetch);
  const days = Math.min(Math.max(Math.round(opts.days ?? 7), 1), 90);
  const products = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.workspaceId, ctx.workspaceId));
  // Längster Treffer gewinnt, damit "Lampe Mini" nicht bei "Lampe" landet
  const refs = products.map((p) => ({ id: p.id, ref: (p.metaRef || p.name).trim().toLowerCase() })).filter((r) => r.ref).sort((a, b) => b.ref.length - a.ref.length);
  const sums = new Map<string, { productId: string; day: string; cents: number; clicks: number }>();
  const unmatched = new Set<string>();
  try {
    let after = "";
    for (let page = 0; ; page++) {
      if (page >= 100) throw new UserError("Zu viele Kampagnen für einen Abgleich.", "Wähle einen kürzeren Zeitraum.");
      const r = await get<{ data: Row[]; paging?: { next?: string; cursors?: { after?: string } } }>(`act_${cred.account}/insights`, {
        level: "campaign", fields: "campaign_name,spend,clicks", time_increment: "1", limit: "200",
        time_range: JSON.stringify({ since: berlinDay(-days), until: berlinDay() }), ...(after ? { after } : {}),
      }, cred.token, fetcher);
      for (const row of r.data) {
        const cents = Math.round(parseFloat(row.spend) * 100) || 0;
        const hit = refs.find((x) => row.campaign_name.toLowerCase().includes(x.ref));
        if (!hit) { if (cents > 0) unmatched.add(row.campaign_name); continue; }
        const k = `${hit.id}|${row.date_start}`;
        const s = sums.get(k) ?? { productId: hit.id, day: row.date_start, cents: 0, clicks: 0 };
        s.cents += cents; s.clicks += Number(row.clicks ?? 0) || 0; sums.set(k, s);
      }
      if (!r.paging?.next || !r.paging.cursors?.after) break;
      after = r.paging.cursors.after;
    }
  } catch (e) {
    await markStatus(ctx.workspaceId, "meta_ads", "error", e instanceof UserError ? `${e.message}${e.hint ? ` ${e.hint}` : ""}` : "Unerwarteter Fehler beim Abgleich.");
    throw e;
  }
  let keptManual = 0;
  for (const s of sums.values()) {
    const r = await db.insert(schema.shopAdSpend).values({ workspaceId: ctx.workspaceId, productId: s.productId, day: s.day, spendCents: s.cents, clicks: s.clicks, source: "meta" })
      .onConflictDoUpdate({ target: [schema.shopAdSpend.productId, schema.shopAdSpend.day], set: { spendCents: s.cents, clicks: s.clicks, source: "meta" }, setWhere: and(ne(schema.shopAdSpend.source, "manual")) }).returning({ id: schema.shopAdSpend.id });
    if (!r[0]) keptManual++;
  }
  await markStatus(ctx.workspaceId, "meta_ads", "connected");
  return { days: sums.size - keptManual, unmatched: [...unmatched].slice(0, 10), keptManual };
}
