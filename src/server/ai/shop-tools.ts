import { z } from "zod";
import type { ToolDef } from "./tools";
import type { Ctx } from "@/lib/ctx";
import { UserError } from "@/lib/errors";

/**
 * Shop-Werkzeuge für den Soluta-Assistenten und für den MCP-Zugang (Claude von außen).
 * Alles hier ändert nur Daten in Soluta. Nichts davon pausiert Anzeigen, bestellt Ware oder zahlt Geld aus.
 * Darum ist keines kritisch. Löschen gibt es bewusst nicht.
 */
function tool<T extends z.ZodType>(def: ToolDef<T>): ToolDef {
  return def as unknown as ToolDef;
}

const eurToStr = (n: number) => n.toFixed(2).replace(".", ",");
const euros = z.number().min(0).max(1_000_000);

async function productByName(ctx: Ctx, name: string) {
  const { listProductReports } = await import("@/server/shop");
  const all = await listProductReports(ctx);
  const q = name.trim().toLowerCase();
  const exact = all.filter((r) => r.product.name.toLowerCase() === q);
  const hits = exact.length ? exact : all.filter((r) => r.product.name.toLowerCase().includes(q));
  if (hits.length === 0) throw new UserError(`Ein Produkt mit dem Namen "${name}" gibt es nicht.`, `Vorhanden: ${all.map((r) => r.product.name).join(", ") || "keine"}`);
  if (hits.length > 1) throw new UserError(`"${name}" passt auf mehrere Produkte: ${hits.map((r) => r.product.name).join(", ")}.`, "Nenne den genauen Namen.");
  return hits[0];
}

const cents = (c: number) => Math.round(c) / 100;

export const SHOP_TOOLS: ToolDef[] = [
  tool({
    name: "shop_overview", kind: "inform", permission: "read", critical: false,
    description: "Überblick über den Dropshipping-Shop: die Aufgaben dieser Woche, alle Produkte mit Status, Ausgaben, Bestellungen, Gewinn und Empfehlung, sowie offene Bestellungen und Kundenanfragen. Echte Daten aus Soluta.",
    input: z.object({}),
    summarize: () => "Shop-Überblick abrufen",
    run: async (ctx) => {
      const { shopOverview } = await import("@/server/shop");
      const o = await shopOverview(ctx);
      return {
        aufgaben: o.tasks.map((t) => ({ titel: t.title, grund: t.why, minuten: t.minutes })),
        betrieb: { beimLieferantenZuBestellen: o.ops.toOrder, ueberfaelligeSendungen: o.ops.overdueShipments, problemBestellungen: o.ops.problems, offeneAnfragen: o.ops.openTickets },
        produkte: o.reports.map((r) => ({ name: r.product.name, status: r.product.status, empfehlung: r.verdict.label, grund: r.verdict.reason, ausgabenEuro: cents(r.totals.spendCents), bestellungen: r.totals.orders, umsatzBruttoEuro: cents(r.totals.grossCents), gewinnNachWerbungEuro: cents(r.totals.profitCents), roas: r.totals.roas, breakEvenRoas: r.breakEvenRoas })),
      };
    },
  }),
  tool({
    name: "shop_product_report", kind: "inform", permission: "read", critical: false,
    description: "Detailzahlen zu einem Produkt: Gewinn pro Bestellung, Break-even, ROAS, Testbudget, Empfehlung nach den Regeln und Ergebnis des Produkt-Checks.",
    input: z.object({ productName: z.string() }),
    summarize: (i) => `Produktbericht: ${i.productName}`,
    run: async (ctx, i) => {
      const r = await productByName(ctx, i.productName);
      return { name: r.product.name, status: r.product.status, gewinnProBestellungVorWerbungEuro: cents(r.unitContributionCents), maxWerbekostenProBestellungEuro: cents(r.breakEvenCpaCents), breakEvenRoas: r.breakEvenRoas, tageslimitEuro: cents(r.dailyCapCents), testbudgetEuro: cents(r.product.testBudgetCents), summen: { ausgabenEuro: cents(r.totals.spendCents), bestellungen: r.totals.orders, umsatzBruttoEuro: cents(r.totals.grossCents), erstattungenEuro: cents(r.totals.refundCents), gewinnNachWerbungEuro: cents(r.totals.profitCents), roas: r.totals.roas, cpaEuro: r.totals.cpaCents === null ? null : cents(r.totals.cpaCents) }, empfehlung: { text: r.verdict.label, grund: r.verdict.reason }, produktCheck: { ergebnis: r.check.verdict, text: r.check.text, schwaechen: r.check.reasons } };
    },
  }),
  tool({
    name: "shop_month_report", kind: "inform", permission: "read", critical: false,
    description: "Monatsabschluss: Umsatz, Erstattungen, Umsatzsteuer-Anteil, Waren, Gebühren, Werbung, laufende Kosten, Gewinn und Aufteilung zwischen den Gründern. Monat im Format JJJJ-MM, Standard ist der aktuelle Monat.",
    input: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
    summarize: (i) => `Monatsabschluss ${i.month ?? "aktueller Monat"}`,
    run: async (ctx, i) => {
      const { monthReport } = await import("@/server/shop-ops");
      const { berlinDay } = await import("@/lib/shop-plan");
      const { pnl, partners } = await monthReport(ctx, i.month ?? berlinDay().slice(0, 7));
      return { monat: pnl.month.slice(0, 7), bestellungen: pnl.orders, umsatzBruttoEuro: cents(pnl.grossCents), erstattungenEuro: cents(pnl.refundCents), enthalteneUmsatzsteuerEuro: cents(pnl.vatCents), warenUndVersandEuro: cents(pnl.goodsCents), zahlungsgebuehrenEuro: cents(pnl.feesCents), werbungEuro: cents(pnl.spendCents), laufendeKostenEuro: cents(pnl.fixedCents), gewinnNachAllenKostenEuro: cents(pnl.profitCents), aufteilung: [{ name: partners.founderA, euro: cents(pnl.partnerACents) }, { name: partners.founderB, euro: cents(pnl.partnerBCents) }], hinweis: "Rechnung aus den Eingaben, keine Buchhaltung und keine Steuerberatung." };
    },
  }),
  tool({
    name: "shop_sync_shopify", kind: "execute", permission: "shop:write", critical: false,
    description: "Holt neue Bestellungen aus dem verbundenen Shopify-Shop (nur lesen) und ordnet sie Produkten zu. Braucht die Verbindung unter Verbinden.",
    input: z.object({ days: z.number().int().min(1).max(60).default(7) }),
    summarize: (i) => `Shopify-Bestellungen der letzten ${i.days} Tage abgleichen`,
    run: async (ctx, i) => { const { syncShopifyOrders } = await import("@/server/shopify"); return syncShopifyOrders(ctx, { days: i.days }); },
  }),
  tool({
    name: "shop_sync_meta", kind: "execute", permission: "shop:write", critical: false,
    description: "Holt die Werbeausgaben aus dem verbundenen Meta-Werbekonto (nur lesen) und ordnet sie Produkten zu.",
    input: z.object({ days: z.number().int().min(1).max(90).default(7) }),
    summarize: (i) => `Meta-Werbeausgaben der letzten ${i.days} Tage abgleichen`,
    run: async (ctx, i) => { const { syncMetaSpend } = await import("@/server/meta-ads"); return syncMetaSpend(ctx, { days: i.days }); },
  }),
  tool({
    name: "shop_open_tickets", kind: "inform", permission: "read", critical: false,
    description: "Offene Kundenanfragen mit Bestellnummer, Frist und einem Antwortvorschlag aus den echten Bestelldaten. Platzhalter in eckigen Klammern muss der Nutzer ergänzen. Es wird nichts versendet.",
    input: z.object({}),
    summarize: () => "Offene Kundenanfragen abrufen",
    run: async (ctx) => { const { listTickets } = await import("@/server/shop-ops"); return (await listTickets(ctx)).filter((t) => t.status === "open").map((t) => ({ betreff: t.subject, notiz: t.note, bestellung: t.orderNo, frist: t.dueOn, ueberfaellig: t.overdue, antwortvorschlag: t.reply.text })); },
  }),
  tool({
    name: "shop_add_ad_spend", kind: "execute", permission: "shop:write", critical: false,
    description: "Trägt die Werbeausgaben eines Produkts für einen Tag ein. Ein zweiter Eintrag für denselben Tag ersetzt den ersten. Nutze nur echte Zahlen aus dem Werbekonto, nie geschätzte.",
    input: z.object({ productName: z.string(), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amountEuro: euros, clicks: z.number().int().min(0).optional() }),
    summarize: (i) => `Werbeausgabe ${eurToStr(i.amountEuro)} € für ${i.productName} am ${i.day} eintragen`,
    run: async (ctx, i) => {
      const { addSpend } = await import("@/server/shop");
      const r = await productByName(ctx, i.productName);
      await addSpend(ctx, r.product.id, i.day, eurToStr(i.amountEuro), i.clicks === undefined ? "" : String(i.clicks));
      return { ok: true, produkt: r.product.name, tag: i.day, betragEuro: i.amountEuro };
    },
  }),
  tool({
    name: "shop_add_order", kind: "execute", permission: "shop:write", critical: false,
    description: "Trägt eine Bestellung zu einem Produkt ein. Die Bestellnummer muss eindeutig sein, eine bekannte Nummer wird abgelehnt.",
    input: z.object({ productName: z.string(), orderNumber: z.string().min(1).max(60), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), quantity: z.number().int().min(1).max(1000).default(1), grossEuro: euros, refundEuro: euros.optional() }),
    summarize: (i) => `Bestellung ${i.orderNumber} (${eurToStr(i.grossEuro)} €) für ${i.productName} eintragen`,
    run: async (ctx, i) => {
      const { addOrder } = await import("@/server/shop");
      const r = await productByName(ctx, i.productName);
      await addOrder(ctx, r.product.id, { externalId: i.orderNumber, day: i.day, quantity: String(i.quantity), gross: eurToStr(i.grossEuro), refund: i.refundEuro === undefined ? "" : eurToStr(i.refundEuro) });
      return { ok: true, produkt: r.product.name, bestellung: i.orderNumber };
    },
  }),
  tool({
    name: "shop_update_fulfillment", kind: "execute", permission: "shop:write", critical: false,
    description: "Ändert den Abwicklungsstatus einer Bestellung (new, ordered, shipped, delivered, problem), optional mit Sendungsnummer und tatsächlichen Kosten beim Lieferanten. Das bestellt nichts beim Lieferanten, es hält nur den Stand in Soluta fest.",
    input: z.object({ orderNumber: z.string(), status: z.enum(["new", "ordered", "shipped", "delivered", "problem"]), trackingNo: z.string().max(100).optional(), supplierCostEuro: euros.optional() }),
    summarize: (i) => `Bestellung ${i.orderNumber} auf "${i.status}" setzen`,
    run: async (ctx, i) => {
      const { listFulfillment, updateFulfillment } = await import("@/server/shop-ops");
      const all = await listFulfillment(ctx);
      const o = all.find((x) => x.externalId === i.orderNumber);
      if (!o) throw new UserError(`Die Bestellnummer ${i.orderNumber} kenne ich nicht.`);
      await updateFulfillment(ctx, o.id, { status: i.status, trackingNo: i.trackingNo, supplierCost: i.supplierCostEuro === undefined ? undefined : eurToStr(i.supplierCostEuro) });
      return { ok: true, bestellung: i.orderNumber, status: i.status };
    },
  }),
  tool({
    name: "shop_add_ticket", kind: "execute", permission: "shop:write", critical: false,
    description: "Legt eine Kundenanfrage als Eintrag mit Frist an (Standard: 2 Tage). Sie beantwortet die Anfrage nicht und sendet keine Nachricht an den Kunden.",
    input: z.object({ subject: z.string().min(3).max(300), orderNumber: z.string().optional(), note: z.string().max(3000).optional() }),
    summarize: (i) => `Kundenanfrage anlegen: ${i.subject}`,
    run: async (ctx, i) => {
      const { addTicket } = await import("@/server/shop-ops");
      await addTicket(ctx, { subject: i.subject, orderNo: i.orderNumber, note: i.note });
      return { ok: true };
    },
  }),
  tool({
    name: "shop_set_product_status", kind: "execute", permission: "shop:write", critical: false,
    description: "Setzt den Status eines Produkts in Soluta (idea, testing, scaling, stopped). Das pausiert keine Anzeigen im Werbekonto. Sage dem Nutzer, dass er die Anzeige selbst pausieren muss.",
    input: z.object({ productName: z.string(), status: z.enum(["idea", "testing", "scaling", "stopped"]) }),
    summarize: (i) => `Produkt ${i.productName} auf "${i.status}" setzen`,
    run: async (ctx, i) => {
      const { setProductStatus } = await import("@/server/shop");
      const r = await productByName(ctx, i.productName);
      await setProductStatus(ctx, r.product.id, i.status);
      return { ok: true, produkt: r.product.name, status: i.status };
    },
  }),
];
