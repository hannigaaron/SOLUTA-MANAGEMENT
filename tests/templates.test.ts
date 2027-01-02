import { describe, it, expect } from "vitest";
import { TEMPLATES } from "@/server/automations/templates";
import { validateSteps } from "@/server/automations/engine";

describe("Automations-Vorlagen", () => {
  it("haben eindeutige Schlüssel und bestehen die Schritt-Validierung", () => {
    const keys = TEMPLATES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of TEMPLATES) expect(() => validateSteps(t.steps), t.key).not.toThrow();
  });
  it("E-Mail-Sequenz: drei Mails als Entwurf, jede Mail wartet und prüft vorher die Phase", () => {
    const t = TEMPLATES.find((x) => x.key === "nurture_sequence")!;
    const mails = t.steps.filter((s) => s.type === "send_email");
    expect(mails).toHaveLength(3);
    for (const m of mails) {
      expect(m.config.mode).toBe("draft");
      expect(m.config.purpose).toBe("marketing");
    }
    t.steps.forEach((s, i) => {
      if (s.type === "send_email") {
        expect(t.steps[i - 1].type).toBe("condition");
        expect(t.steps[i - 2].type).toBe("wait");
      }
    });
    const totalMinutes = t.steps.filter((s) => s.type === "wait").reduce((a, s) => a + Number(s.config.minutes), 0);
    expect(totalMinutes).toBe(8 * 1440);
  });
});
