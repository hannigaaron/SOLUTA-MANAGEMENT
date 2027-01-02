import { promises as dns } from "node:dns";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Ctx } from "@/lib/ctx";
import { assertCan } from "@/lib/rbac";
import { UserError } from "@/lib/errors";
import { newToken } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { getPlan } from "@/lib/plans";

const HOST_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

type TxtResolver = (name: string) => Promise<string[][]>;
let resolver: TxtResolver = (n) => dns.resolveTxt(n);
/** Nur für Tests. */
export function setTxtResolverForTests(r: TxtResolver | null) {
  resolver = r ?? ((n) => dns.resolveTxt(n));
}

/** Hostnamen der Plattform selbst. Diese dürfen nie als Kundendomain registriert werden. */
export function platformHosts(): string[] {
  const hosts = new Set<string>(["localhost", "127.0.0.1"]);
  try { hosts.add(new URL(process.env.APP_URL || "http://localhost:3000").hostname); } catch { /* ignorieren */ }
  for (const h of (process.env.APP_HOSTS ?? "").split(",")) if (h.trim()) hosts.add(h.trim().toLowerCase());
  return [...hosts];
}

export function normalizeHostname(raw: string): string {
  const h = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  if (!HOST_RE.test(h)) throw new UserError("Das ist kein gültiger Domainname.", "Beispiel: coaching.deine-firma.de (ohne https:// und ohne Pfad).");
  if (platformHosts().includes(h)) throw new UserError("Diese Domain gehört der Plattform und kann nicht verbunden werden.");
  return h;
}

export const verifyRecordName = (host: string) => `_soluta-verify.${host}`;
export const verifyRecordValue = (token: string) => `soluta-verify=${token}`;

export async function listDomains(ctx: Ctx) {
  return db.select().from(schema.customDomains).where(eq(schema.customDomains.workspaceId, ctx.workspaceId)).orderBy(schema.customDomains.createdAt);
}

export async function addDomain(ctx: Ctx, raw: string) {
  assertCan(ctx.role, "workspace:manage");
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  if (plan.maxCustomDomains === 0) throw new UserError(`Eigene Domains gibt es ab dem Pro-Tarif (aktuell: ${plan.name}).`);
  const host = normalizeHostname(raw);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.customDomains).innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.customDomains.workspaceId)).where(eq(schema.workspaces.organizationId, ctx.organizationId));
  if (n >= plan.maxCustomDomains) throw new UserError(`Dein Tarif ${plan.name} erlaubt ${plan.maxCustomDomains} eigene Domains.`);
  const [existing] = await db.select().from(schema.customDomains).where(eq(schema.customDomains.hostname, host)).limit(1);
  if (existing) throw new UserError("Diese Domain ist bereits verbunden.");
  const [row] = await db.insert(schema.customDomains).values({ workspaceId: ctx.workspaceId, hostname: host, verificationToken: newToken(16) }).returning();
  await audit(ctx.workspaceId, ctx.actor, "domain.added", "domain", host);
  return row;
}

/** Prüft den TXT-Eintrag. Erst danach wird die Domain ausgeliefert (Schutz gegen fremde Domains). */
export async function verifyDomain(ctx: Ctx, id: string) {
  assertCan(ctx.role, "workspace:manage");
  const [d] = await db.select().from(schema.customDomains).where(and(eq(schema.customDomains.id, id), eq(schema.customDomains.workspaceId, ctx.workspaceId))).limit(1);
  if (!d) throw new UserError("Domain nicht gefunden.");
  let records: string[][] = [];
  let err: string | null = null;
  try {
    records = await resolver(verifyRecordName(d.hostname));
  } catch (e) {
    const code = (e as { code?: string }).code;
    err = code === "ENOTFOUND" || code === "ENODATA" ? "Der TXT-Eintrag wurde noch nicht gefunden. DNS-Änderungen können bis zu einigen Stunden dauern." : `DNS-Abfrage fehlgeschlagen (${code ?? "unbekannt"}).`;
  }
  const want = verifyRecordValue(d.verificationToken);
  const ok = records.some((r) => r.join("") === want);
  if (!ok && !err) err = "Es gibt einen TXT-Eintrag, aber der Wert stimmt nicht.";
  await db.update(schema.customDomains).set({ verifiedAt: ok ? new Date() : null, lastCheckError: ok ? null : err }).where(eq(schema.customDomains.id, d.id));
  if (ok) await audit(ctx.workspaceId, ctx.actor, "domain.verified", "domain", d.hostname);
  return { verified: ok, error: ok ? null : err };
}

export async function setHomePage(ctx: Ctx, id: string, slug: string) {
  assertCan(ctx.role, "workspace:manage");
  const clean = slug.trim();
  if (clean) {
    const [p] = await db.select({ id: schema.pages.id }).from(schema.pages).where(and(eq(schema.pages.workspaceId, ctx.workspaceId), eq(schema.pages.slug, clean))).limit(1);
    if (!p) throw new UserError("Diese Seite gibt es in deinem Unternehmen nicht.");
  }
  await db.update(schema.customDomains).set({ homePageSlug: clean || null }).where(and(eq(schema.customDomains.id, id), eq(schema.customDomains.workspaceId, ctx.workspaceId)));
}

export async function removeDomain(ctx: Ctx, id: string) {
  assertCan(ctx.role, "workspace:manage");
  await db.delete(schema.customDomains).where(and(eq(schema.customDomains.id, id), eq(schema.customDomains.workspaceId, ctx.workspaceId)));
  await audit(ctx.workspaceId, ctx.actor, "domain.removed", "domain", id);
}

/** Nur verifizierte Domains werden aufgelöst. */
export async function resolveDomain(host: string) {
  const [row] = await db
    .select({ hostname: schema.customDomains.hostname, homePageSlug: schema.customDomains.homePageSlug, workspaceId: schema.workspaces.id, workspaceSlug: schema.workspaces.slug })
    .from(schema.customDomains)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.customDomains.workspaceId))
    .where(and(eq(schema.customDomains.hostname, host.toLowerCase()), sql`${schema.customDomains.verifiedAt} is not null`))
    .limit(1);
  return row ?? null;
}
