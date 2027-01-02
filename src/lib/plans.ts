import { isShopEdition } from "./edition";

export type PlanKey = "starter" | "pro" | "agency";

export type Plan = {
  key: PlanKey;
  name: string;
  priceEur: number;
  maxWorkspaces: number;
  maxSeats: number;
  /** KI-Credits pro Monat und Organisation. 1 Credit = 1.000 gewichtete Tokens. */
  aiCreditsPerMonth: number;
  maxActiveAutomations: number;
  maxFunnels: number;
  maxCustomDomains: number;
  features: { agents: boolean; ads: boolean; team: boolean; agency: boolean };
};

/** Vorschlag laut Produktvision. Zahlen sind Konfiguration, kein Gesetz: hier zentral änderbar. */
export const PLANS: Record<PlanKey, Plan> = {
  starter: {
    key: "starter", name: "Starter", priceEur: 49, maxWorkspaces: 1, maxSeats: 1, aiCreditsPerMonth: 300,
    maxActiveAutomations: 5, maxFunnels: 3, maxCustomDomains: 0, features: { agents: false, ads: false, team: false, agency: false },
  },
  pro: {
    key: "pro", name: "Pro", priceEur: 99, maxWorkspaces: 1, maxSeats: 5, aiCreditsPerMonth: 1500,
    maxActiveAutomations: 30, maxFunnels: 20, maxCustomDomains: 3, features: { agents: true, ads: true, team: true, agency: false },
  },
  agency: {
    key: "agency", name: "Agency", priceEur: 249, maxWorkspaces: 15, maxSeats: 25, aiCreditsPerMonth: 6000,
    maxActiveAutomations: 300, maxFunnels: 200, maxCustomDomains: 30, features: { agents: true, ads: true, team: true, agency: true },
  },
};

/** Eigene Instanz für euer Shop-Unternehmen: kein Tarif, kein Preis. Die KI-Grenze bleibt als Kostenschutz. */
const SHOP_PLAN: Plan = { ...PLANS.agency, name: "Soluta Shop", priceEur: 0, maxWorkspaces: 1, maxSeats: 5, features: { agents: false, ads: false, team: true, agency: false } };

export function getPlan(key: string): Plan {
  if (isShopEdition()) return SHOP_PLAN;
  return PLANS[key as PlanKey] ?? PLANS.starter;
}

/**
 * Gewichtung der Tokens. Output ist teurer als Input; Fast-Modelle sind günstiger.
 * Bewusst konservativ und einfach, damit Nutzer den Verbrauch verstehen.
 */
export function creditsFor(inputTokens: number, outputTokens: number, fast = false): number {
  const weighted = inputTokens * 1 + outputTokens * 5;
  const factor = fast ? 0.25 : 1;
  return Math.ceil((weighted * factor) / 1000);
}
