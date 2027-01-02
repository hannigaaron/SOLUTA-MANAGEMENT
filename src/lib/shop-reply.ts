import { daysBetween } from "./shop-plan";

/**
 * Wählt zu einer Kundenanfrage die passende Antwort und füllt sie mit den echten Bestelldaten.
 * Feste Regeln, keine KI. Was Soluta nicht weiß, bleibt in eckigen Klammern stehen.
 */
export type ReplyOrder = { externalId: string; fulfillment: string; trackingNo: string | null; shippedOn: string | null; refundCents: number; grossCents: number; leadTimeDays: number | null };
export type Reply = { topic: string; text: string };

const de = (d: string) => d.split("-").reverse().join(".");
const euro = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const RULES: [string, RegExp][] = [
  ["defekt", /defekt|kaputt|besch(ä|ae)dig|funktioniert nicht|geht nicht|zerbrochen|falsche[sr]? (artikel|produkt|ware)/i],
  ["erstattung", /erstattung|geld zur(ü|ue)ck|r(ü|ue)ckerstatt|refund/i],
  ["retoure", /zur(ü|ue)ck(schick|send|geb)|retoure|widerruf|umtausch|return/i],
  ["lieferung", /wo (ist|bleibt)|paket|liefer|versand|sendung|tracking|angekommen|unterwegs|verz(ö|oe)ger/i],
];

export function suggestReply(question: string, o: ReplyOrder | null, shopName: string, today: string): Reply {
  const topic = RULES.find(([, r]) => r.test(question))?.[0] ?? "allgemein";
  const nr = o ? o.externalId.split("/")[0] : "[Bestellnummer]";
  const wrap = (body: string): Reply => ({ topic, text: `Hallo [Vorname],\n\n${body}\n\nViele Grüße\n${shopName}` });
  if (topic === "defekt") return wrap("das tut uns leid. Bitte schicke uns zwei Fotos vom Produkt und von der Verpackung. Danach senden wir dir einen Ersatz oder erstatten den Kaufpreis, so wie du es möchtest.");
  if (topic === "erstattung") return o && o.refundCents > 0
    ? wrap(`wir haben dir ${euro(o.refundCents)} € für die Bestellung ${nr} erstattet. Je nach Bank dauert es einige Werktage, bis du das Geld siehst.`)
    : wrap(`danke für deine Nachricht zur Bestellung ${nr}. Wir prüfen die Erstattung und melden uns bis [Datum] bei dir.`);
  if (topic === "retoure") return wrap(`du kannst die Ware innerhalb von 14 Tagen nach Erhalt zurücksenden. Bitte schicke sie an diese Adresse: [Retourenadresse]. Lege deine Bestellnummer ${nr} bei.\n\nDanach erstatten wir dir den Kaufpreis auf deine Zahlungsart.`);
  if (topic === "lieferung" && o) {
    const track = o.trackingNo ? ` Deine Sendungsnummer ist ${o.trackingNo}.` : "";
    if (o.fulfillment === "delivered") return wrap(`laut Versanddienst ist deine Bestellung ${nr} bereits zugestellt.${track} Bitte schau bei Nachbarn und an deinem Ablageort nach. Wenn das Paket dort nicht ist, antworte uns kurz. Dann klären wir es.`);
    if (o.fulfillment === "shipped" && o.shippedOn) {
      const late = daysBetween(o.shippedOn, today) > (o.leadTimeDays ?? 14);
      if (late) return wrap(`deine Bestellung ${nr} ist später dran als geplant. Das tut uns leid. Sie ist seit dem ${de(o.shippedOn)} unterwegs.${track} Wir fragen beim Versanddienst nach und melden uns bis [Datum] bei dir.`);
      return wrap(`deine Bestellung ${nr} ist seit dem ${de(o.shippedOn)} unterwegs.${track}${o.leadTimeDays ? ` Die Lieferung dauert in der Regel bis zu ${o.leadTimeDays} Tage.` : ""}`);
    }
    if (o.fulfillment === "problem") return wrap(`bei deiner Bestellung ${nr} gibt es eine Verzögerung. Das tut uns leid. Wir klären das und melden uns bis [Datum] bei dir.`);
    return wrap(`deine Bestellung ${nr} ist bei uns eingegangen und wird gerade vorbereitet. Sobald sie unterwegs ist, bekommst du die Sendungsnummer.`);
  }
  if (topic === "lieferung") return wrap("danke für deine Nachricht. Bitte schicke uns deine Bestellnummer. Dann sagen wir dir sofort, wo dein Paket ist.");
  return wrap("danke für deine Nachricht. [Deine Antwort]");
}
