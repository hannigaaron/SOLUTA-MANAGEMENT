import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { makeTenant, db, schema } from "./helpers";

import { scheduleSlot, runDueSchedules } from "@/server/automations/schedule";
import { saveAutomation, setAutomationStatus } from "@/server/automations/engine";
import { requestPasswordReset, resetPassword, login } from "@/server/accounts";
import { setMailTransportForTests } from "@/server/mail";
import { agencyOverview } from "@/server/agency";
import { inviteMember } from "@/server/team";
import { createHash } from "node:crypto";

describe("Zeitplan, Reset, Einladung, Agentur", () => {
  it("scheduleSlot beachtet Uhrzeit und Wochentag (Berlin)", () => {
    // Montag 2026-01-05 07:30 UTC = 08:30 Berlin
    expect(scheduleSlot({ frequency: "weekly", weekday: 1, hour: 8 }, new Date("2026-01-05T07:30:00Z"))).toBe("w:2026-01-05");
    expect(scheduleSlot({ frequency: "weekly", weekday: 1, hour: 8 }, new Date("2026-01-05T06:30:00Z"))).toBeNull();
    expect(scheduleSlot({ frequency: "weekly", weekday: 2, hour: 8 }, new Date("2026-01-05T07:30:00Z"))).toBeNull();
    expect(scheduleSlot({ frequency: "daily", hour: 8 }, new Date("2026-01-06T07:30:00Z"))).toBe("d:2026-01-06");
  });

  it("fällige Zeitpläne starten genau einmal pro Fenster", async () => {
    const t = await makeTenant();
    const a = await saveAutomation(t.ctx, { name: "Bericht", triggerType: "schedule", triggerConfig: { frequency: "daily", hour: 0 }, steps: [{ type: "weekly_summary", config: {} }] });
    await setAutomationStatus(t.ctx, a.id, "active");
    const now = new Date();
    await runDueSchedules(now);
    await runDueSchedules(now);
    const runs = await db.select().from(schema.automationRuns).where(eq(schema.automationRuns.automationId, a.id));
    expect(runs.length).toBe(1);
  });

  it("Passwort-Reset: Mail, einmaliger Link, alte Sitzungen enden", async () => {
    const t = await makeTenant();
    const sent: { to: string; text: string }[] = [];
    setMailTransportForTests({ sendMail: async (m: { to: string; text: string }) => { sent.push(m); } } as never);
    try {
      await requestPasswordReset(t.email, "http://x");
      expect(sent.length).toBe(1);
      const token = sent[0].text.match(/reset\/([A-Za-z0-9_-]+)/)![1];
      await resetPassword(token, "neues-passwort-999");
      await expect(resetPassword(token, "noch-ein-passwort-1")).rejects.toThrow();
      await login(t.email, "neues-passwort-999");
      await expect(login(t.email, "passwort-12345")).rejects.toThrow();
      // unbekannte Adresse: keine Mail, kein Fehler
      await requestPasswordReset("gibtsnicht@example.com", "http://x");
      expect(sent.length).toBe(1);
    } finally { setMailTransportForTests(null); }
  });

  it("Einladung wird per Mail verschickt, wenn SMTP da ist", async () => {
    const t = await makeTenant();
    await db.update(schema.organizations).set({ plan: "pro" }).where(eq(schema.organizations.id, t.ctx.organizationId));
    const sent: { to: string }[] = [];
    setMailTransportForTests({ sendMail: async (m: { to: string }) => { sent.push(m); } } as never);
    try {
      const r = await inviteMember(t.ctx, "neu@example.com", "member");
      expect(r.mailSent).toBe(true);
      expect(sent[0].to).toBe("neu@example.com");
    } finally { setMailTransportForTests(null); }
  });

  it("Agentur-Dashboard zeigt nur eigene Kunden und nur im Agency-Tarif", async () => {
    const a = await makeTenant();
    const b = await makeTenant();
    await expect(agencyOverview(a.userId, a.ctx.organizationId)).rejects.toThrow();
    await db.update(schema.organizations).set({ plan: "agency" }).where(eq(schema.organizations.id, a.ctx.organizationId));
    const rows = await agencyOverview(a.userId, a.ctx.organizationId);
    expect(rows.length).toBe(1);
    expect(rows.find((r) => r.id === b.workspaceId)).toBeUndefined();
  });
});
