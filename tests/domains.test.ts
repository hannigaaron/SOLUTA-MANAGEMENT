import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { makeTenant, db, schema } from "./helpers";
import { addDomain, verifyDomain, resolveDomain, normalizeHostname, setTxtResolverForTests, verifyRecordValue, removeDomain } from "@/server/domains";

const upgrade = (orgId: string, plan = "pro") => db.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, orgId));
afterEach(() => setTxtResolverForTests(null));

describe("eigene Domains", () => {
  it("normalisiert und lehnt ungültige und Plattform-Hosts ab", () => {
    expect(normalizeHostname("https://Coaching.Beispiel.DE/pfad")).toBe("coaching.beispiel.de");
    expect(() => normalizeHostname("1.2.3.4")).toThrow();
    expect(() => normalizeHostname("kein domainname")).toThrow();
    expect(() => normalizeHostname("localhost")).toThrow();
  });

  it("Starter-Tarif darf keine Domain, Pro schon (mit Limit)", async () => {
    const t = await makeTenant();
    await expect(addDomain(t.ctx, "a.beispiel.de")).rejects.toThrow();
    await upgrade(t.ctx.organizationId);
    for (const h of ["a", "b", "c"]) await addDomain(t.ctx, `${h}-${Date.now()}.beispiel.de`);
    await expect(addDomain(t.ctx, `d-${Date.now()}.beispiel.de`)).rejects.toThrow();
  });

  it("wird erst nach korrektem TXT-Eintrag aufgelöst, und kein Zugriff auf fremde Domain", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    await upgrade(a.ctx.organizationId); await upgrade(b.ctx.organizationId);
    const host = `shop-${Date.now()}.beispiel.de`;
    const d = await addDomain(a.ctx, host);
    expect(await resolveDomain(host)).toBeNull();
    // falscher Wert
    setTxtResolverForTests(async () => [["soluta-verify=falsch"]]);
    expect((await verifyDomain(a.ctx, d.id)).verified).toBe(false);
    expect(await resolveDomain(host)).toBeNull();
    // anderer Mandant darf nicht prüfen
    setTxtResolverForTests(async () => [[verifyRecordValue(d.verificationToken)]]);
    await expect(verifyDomain(b.ctx, d.id)).rejects.toThrow();
    // richtiger Wert
    expect((await verifyDomain(a.ctx, d.id)).verified).toBe(true);
    expect((await resolveDomain(host))?.workspaceId).toBe(a.workspaceId);
    // doppelte Domain
    await expect(addDomain(b.ctx, host)).rejects.toThrow();
    await removeDomain(a.ctx, d.id);
    expect(await resolveDomain(host)).toBeNull();
  });
});
