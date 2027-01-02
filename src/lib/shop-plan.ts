import { prevMonth } from "./shop-finance";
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

export type OpsState = { toOrder: number; overdueShipments: number; problems: number; openTickets: number; overdueTickets: number; monthlyReviewDue: boolean; autoOrders?: boolean; autoSpend?: boolean; brokenConnections?: string[] };

export function weeklyTasks(products: PlanProduct[], stepsOpen: number, today: string, ops?: OpsState): Task[] {
  const tasks: Task[] = [];
  if (ops) {
    for (const c of ops.brokenConnections ?? []) tasks.push({ key: `ops:broken:${c}`, title: `Verbindung reparieren: ${c}`, why: "Der letzte Abgleich ist fehlgeschlagen. Bis dahin fehlen neue Zahlen. Unter Verbinden steht der Grund.", minutes: 10, href: "/shop/verbinden", priority: 1 });
    if (ops.toOrder > 0) tasks.push({ key: "ops:order", title: `Beim Lieferanten bestellen: ${ops.toOrder} ${ops.toOrder === 1 ? "Bestellung" : "Bestellungen"}`, why: "Kunden haben bezahlt, die Ware ist noch nicht beim Lieferanten bestellt. Jeder Tag Verzögerung verlängert die Lieferzeit.", minutes: Math.min(60, 5 + ops.toOrder), href: "/shop/bestellungen?status=new", priority: 1 });
    if (ops.overdueShipments > 0) tasks.push({ key: "ops:overdue", title: `Überfällige Sendungen klären: ${ops.overdueShipments}`, why: "Diese Pakete sind länger unterwegs als die Lieferzeit des Lieferanten. Frage beim Lieferanten nach und schreibe dem Kunden.", minutes: 10 + 5 * ops.overdueShipments, href: "/shop/bestellungen?status=shipped", priority: 1 });
    if (ops.problems > 0) tasks.push({ key: "ops:problems", title: `Problembestellungen lösen: ${ops.problems}`, why: "Diese Bestellungen sind als Problem markiert. Löse sie oder erstatte das Geld.", minutes: 10 * ops.problems, href: "/shop/bestellungen?status=problem", priority: 1 });
    if (ops.openTickets > 0) tasks.push({ key: "ops:tickets", title: `Kundenanfragen beantworten: ${ops.openTickets}`, why: ops.overdueTickets > 0 ? `${ops.overdueTickets} davon sind überfällig. Schnelle Antworten verhindern Streit und schlechte Bewertungen.` : "Antworte innerhalb von 2 Tagen. Soluta hat die Antwort schon vorbereitet.", minutes: 5 * ops.openTickets, href: "/shop/service", priority: ops.overdueTickets > 0 ? 1 : 2 });
    if (ops.monthlyReviewDue) tasks.push({ key: "ops:month", title: "Monatsabschluss ansehen", why: "Prüfe den Gewinn des Vormonats und teile ihn zwischen euch auf.", minutes: 15, href: `/shop/finanzen?m=${prevMonth(`${today.slice(0, 7)}-01`).slice(0, 7)}`, priority: 3 });
  }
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
      if (!ops?.autoSpend && (p.lastSpendDay === null || p.lastSpendDay < yesterday)) tasks.push({ key: `spend:${p.id}`, title: `Werbeausgaben eintragen: ${p.name}`, why: p.lastSpendDay ? `Letzter Eintrag: ${p.lastSpendDay}. Ohne aktuelle Zahlen kann Soluta nichts bewerten.` : "Es ist noch keine Ausgabe erfasst.", minutes: 5, href, priority: 1 });
      if (!ops?.autoOrders && (p.lastOrderDay === null || daysBetween(p.lastOrderDay, today) > 3)) tasks.push({ key: `orders:${p.id}`, title: `Bestellungen und Erstattungen aktualisieren: ${p.name}`, why: "Importiere die Bestellungen aus deinem Shop, damit Gewinn und ROAS stimmen.", minutes: 5, href, priority: 2 });
    }
    if (p.status === "testing") {
      if (p.verdict === "stop" || p.verdict === "no_margin") tasks.push({ key: `stop:${p.id}`, title: `Anzeige pausieren: ${p.name}`, why: "Die Regeln sagen Stopp. Pausiere die Anzeige im Werbekonto und setze den Status auf Gestoppt.", minutes: 10, href, priority: 1 });
      if (p.verdict === "scale") tasks.push({ key: `scale:${p.id}`, title: `Budget vorsichtig erhöhen: ${p.name}`, why: "Die Zahlen liegen über dem Break-even. Erhöhe das Tagesbudget um höchstens 20 Prozent und warte 2 Tage.", minutes: 15, href, priority: 1 });
    }
    if (!ops && p.status === "scaling") tasks.push({ key: `care:${p.id}`, title: `Kundenanfragen und Lieferstatus prüfen: ${p.name}`, why: "Offene Anfragen und verspätete Sendungen kosten Bewertungen und Geld.", minutes: 30, href: "/shop/vorlagen", priority: 2 });
  }
  return tasks.sort((a, b) => a.priority - b.priority);
}

export const totalMinutes = (t: Task[]) => t.reduce((s, x) => s + x.minutes, 0);
