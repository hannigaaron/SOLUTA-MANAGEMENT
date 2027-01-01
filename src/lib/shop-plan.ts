import type { VerdictKey } from "./shop-math";
import type { CheckResult } from "./shop-content";

/** Aus dem aktuellen Stand werden die wenigen Aufgaben dieser Woche abgeleitet. Reine Funktion, gut testbar. */

export type PlanProduct = {
  id: string;
  name: string;
  status: "idea" | "testing" | "scaling" | "stopped";
  verdict: VerdictKey;
  check: CheckResult["verdict"];
  lastSpendDay: string | null;
  lastOrderDay: string | null;
  spendCents: number;
  testBudgetCents: number;
};

export type Task = { key: string; title: string; why: string; minutes: number; href: string; priority: 1 | 2 | 3 };

export const WEEK_BUDGET_MINUTES = 240;

export function berlinDay(offsetDays = 0, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date(now.getTime() + offsetDays * 86400_000));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);
}

export function weeklyTasks(products: PlanProduct[], stepsOpen: number, today: string): Task[] {
  const tasks: Task[] = [];
  const live = products.filter((p) => p.status !== "stopped");
  if (stepsOpen > 0 && live.every((p) => p.status !== "testing" && p.status !== "scaling")) {
    tasks.push({ key: "steps", title: "Start-Anleitung weitermachen", why: `Noch ${stepsOpen} von 6 Schritten offen. Ohne Firma, Rechtstexte und Shop solltest du keine Werbung schalten.`, minutes: 60, href: "/shop/start", priority: 2 });
  }
  if (products.length === 0) {
    tasks.push({ key: "first", title: "Erstes Produkt anlegen", why: "Mit Preis und Einkaufspreis siehst du sofort, ob sich ein Test lohnt.", minutes: 15, href: "/shop#neu", priority: 1 });
  }
  for (const p of products) {
    const href = `/shop/${p.id}`;
    if (p.status === "idea") {
      if (p.check === "offen") tasks.push({ key: `check:${p.id}`, title: `Produkt-Check ausfüllen: ${p.name}`, why: "Acht einfache Ja-Nein-Fragen sagen dir, ob das Produkt einen Test wert ist.", minutes: 10, href, priority: 1 });
      else if (p.check === "testen") tasks.push({ key: `start:${p.id}`, title: `Test starten: ${p.name}`, why: "Der Check ist bestanden. Erstelle Anzeige und Texte, schalte sie und setze den Status auf Im Test.", minutes: 90, href, priority: 1 });
      else tasks.push({ key: `decide:${p.id}`, title: `Entscheiden: ${p.name}`, why: p.check === "nicht_testen" ? "Der Check rät vom Test ab. Lösche das Produkt oder ändere die Zahlen." : "Der Check zeigt Schwächen. Behebe sie oder nimm ein anderes Produkt.", minutes: 10, href, priority: 2 });
    }
    if (p.status === "testing" || p.status === "scaling") {
      const yesterday = berlinDay(-1, new Date(`${today}T12:00:00Z`));
      if (p.lastSpendDay === null || p.lastSpendDay < yesterday) tasks.push({ key: `spend:${p.id}`, title: `Werbeausgaben eintragen: ${p.name}`, why: p.lastSpendDay ? `Letzter Eintrag: ${p.lastSpendDay}. Ohne aktuelle Zahlen kann Soluta nichts bewerten.` : "Es ist noch keine Ausgabe erfasst.", minutes: 5, href, priority: 1 });
      if (p.lastOrderDay === null || daysBetween(p.lastOrderDay, today) > 3) tasks.push({ key: `orders:${p.id}`, title: `Bestellungen und Erstattungen aktualisieren: ${p.name}`, why: "Importiere die Bestellungen aus deinem Shop, damit Gewinn und ROAS stimmen.", minutes: 5, href, priority: 2 });
    }
    if (p.status === "testing") {
      if (p.verdict === "stop" || p.verdict === "no_margin") tasks.push({ key: `stop:${p.id}`, title: `Anzeige pausieren: ${p.name}`, why: "Die Regeln sagen Stopp. Pausiere die Anzeige im Werbekonto und setze den Status auf Gestoppt.", minutes: 10, href, priority: 1 });
      if (p.verdict === "scale") tasks.push({ key: `scale:${p.id}`, title: `Budget vorsichtig erhöhen: ${p.name}`, why: "Die Zahlen liegen über dem Break-even. Erhöhe das Tagesbudget um höchstens 20 Prozent und warte 2 Tage.", minutes: 15, href, priority: 1 });
    }
    if (p.status === "scaling") tasks.push({ key: `care:${p.id}`, title: `Kundenanfragen und Lieferstatus prüfen: ${p.name}`, why: "Offene Anfragen und verspätete Sendungen kosten Bewertungen und Geld.", minutes: 30, href: "/shop/vorlagen", priority: 2 });
  }
  return tasks.sort((a, b) => a.priority - b.priority);
}

export const totalMinutes = (t: Task[]) => t.reduce((s, x) => s + x.minutes, 0);
