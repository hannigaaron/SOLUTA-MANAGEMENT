/** Feste Inhalte für Anfänger: Fragen vor dem Test, Start-Schritte, Antwortvorlagen. Keine Rechtsberatung. */

export type CheckQuestion = { key: string; text: string; hint: string; must?: boolean };

export const CHECK_QUESTIONS: CheckQuestion[] = [
  { key: "problem", text: "Löst das Produkt ein klares Problem oder weckt es einen klaren Wunsch?", hint: "Beispiel: Schmerzen lindern, Zeit sparen, schöner wohnen." },
  { key: "oneSentence", text: "Kannst du es in einem Satz erklären?", hint: "Wenn du länger brauchst, versteht es der Kunde in einer Anzeige nicht." },
  { key: "unique", text: "Gibt es das Produkt nicht in jedem Laden und bei jedem Discounter?", hint: "Was es überall billig gibt, kaufen Kunden dort." },
  { key: "video", text: "Kannst du das Produkt in 15 Sekunden im Video zeigen?", hint: "Anzeigen für Produkte, die man vorführen kann, funktionieren leichter." },
  { key: "light", text: "Ist das Produkt leicht, klein und nicht zerbrechlich?", hint: "Weniger Versandkosten, weniger Schäden, weniger Retouren." },
  { key: "delivery", text: "Kommt es in höchstens 14 Tagen beim Kunden an?", hint: "Lange Lieferzeiten führen zu Ärger und Erstattungen. Frage den Lieferanten nach der echten Zeit." },
  { key: "sample", text: "Hast du ein Muster bestellt und selbst geprüft?", hint: "Qualität, Verpackung und Lieferzeit siehst du nur, wenn du selbst bestellst." },
  { key: "legal", text: "Ist das Produkt frei von fremden Marken und Patenten und braucht es keine besondere Zulassung?", hint: "Vorsicht bei Kosmetik, Lebensmitteln, Nahrungsergänzung, Spielzeug, Elektro und Markenlogos.", must: true },
];

export type CheckAnswers = Record<string, "ja" | "nein">;

export type CheckResult = {
  answered: number;
  total: number;
  score: number; // Anteil Ja an allen Fragen inklusive der zwei Zahlen-Prüfungen
  verdict: "testen" | "ueberdenken" | "nicht_testen" | "offen";
  text: string;
  reasons: string[];
};

/** Zahlen-Prüfung kommt aus den Kosten: mindestens 3-facher Aufschlag auf den Einkauf und mindestens 10 Euro Gewinn. */
export function productCheck(answers: CheckAnswers, numbers: { sellNetCents: number; cogsCents: number; unitContributionCents: number }): CheckResult {
  const total = CHECK_QUESTIONS.length + 2;
  const answered = CHECK_QUESTIONS.filter((q) => answers[q.key]).length;
  const reasons: string[] = [];
  let yes = 0;
  for (const q of CHECK_QUESTIONS) {
    if (answers[q.key] === "ja") yes++;
    else if (answers[q.key] === "nein") reasons.push(q.must ? `Muss-Punkt verletzt: ${q.text}` : q.text);
  }
  const multiple = numbers.cogsCents > 0 ? numbers.sellNetCents / numbers.cogsCents : 0;
  const marginOk = multiple >= 3;
  const contribOk = numbers.unitContributionCents >= 1000;
  if (marginOk) yes++; else reasons.push(`Der Verkaufspreis (netto) ist nur das ${multiple.toFixed(1).replace(".", ",")}-Fache des Einkaufspreises. Sinnvoll ist mindestens das 3-Fache.`);
  if (contribOk) yes++; else reasons.push("Es bleiben weniger als 10 € Gewinn pro Bestellung vor Werbung. Das ist zu wenig Spielraum für Werbekosten.");
  const score = yes / total;
  if (answers.legal === "nein") return { answered, total, score, verdict: "nicht_testen", text: "Nicht testen. Rechtliche Risiken kosten mehr als jeder Gewinn.", reasons };
  if (numbers.unitContributionCents <= 0) return { answered, total, score, verdict: "nicht_testen", text: "Nicht testen. Pro Bestellung bleibt nichts übrig.", reasons };
  if (answered < CHECK_QUESTIONS.length) return { answered, total, score, verdict: "offen", text: `Beantworte noch ${CHECK_QUESTIONS.length - answered} Fragen.`, reasons };
  if (score >= 0.8) return { answered, total, score, verdict: "testen", text: "Das Produkt besteht den Check. Starte den Test mit festem Budget.", reasons };
  return { answered, total, score, verdict: "ueberdenken", text: "Das Produkt hat Schwächen. Teste nur, wenn du sie beheben kannst, sonst nimm das nächste Produkt.", reasons };
}

export type Step = { key: string; title: string; minutes: number; body: string[] };

export const START_STEPS: Step[] = [
  { key: "company", title: "Unternehmen klären", minutes: 60, body: [
    "Dropshipping ist ein Gewerbe. Melde es beim Gewerbeamt deiner Stadt an.",
    "Ihr seid zu zweit. Klärt schriftlich die Rechtsform und wie ihr Gewinn und Verlust teilt. Lass das mit einem Steuerberater prüfen, bevor ihr Geld verdient.",
    "Frage den Steuerberater auch, ob die Kleinunternehmerregelung für euch passt und wie die Umsatzsteuer beim Versand aus Ländern außerhalb der EU läuft.",
  ] },
  { key: "shop", title: "Shop, Zahlung und Domain einrichten", minutes: 180, body: [
    "Nutze ein fertiges Shop-System, zum Beispiel Shopify. Baue keinen eigenen Shop.",
    "Richte mindestens eine Zahlungsart ein, die Kunden kennen: Karte, PayPal, Klarna.",
    "Kaufe eine Domain mit dem Namen deines Shops.",
    "Der Shop schickt Bestellbestätigungen und Versandmails selbst. Soluta ersetzt das nicht.",
  ] },
  { key: "legal", title: "Rechtliches im Shop", minutes: 90, body: [
    "Pflicht im Shop: Impressum, Datenschutzerklärung, Widerrufsbelehrung, Versandkosten und Lieferzeit sichtbar, Preise mit Umsatzsteuer, ein klarer Kaufen-Button.",
    "Nutze für die Texte einen Rechtstexte-Dienst oder einen Anwalt. Kopiere sie nicht von anderen Shops.",
    "Prüfe, ob dein Shop-System die neue EU-Widerrufsfunktion unterstützt. Sie gilt nach meinem Kenntnisstand seit Juni 2026. Das kann ich nicht sicher bestätigen, prüfe es bei deinem Rechtstexte-Anbieter.",
    "Zeige auf jeder Produktseite den Hersteller oder einen Verantwortlichen in der EU und Kontaktdaten, wenn dein Lieferant außerhalb der EU sitzt (Produktsicherheitsverordnung GPSR).",
    "Verpackungen müssen vor dem Verkauf im Register LUCID gemeldet sein. Elektrogeräte brauchen zusätzlich eine Registrierung bei der Stiftung EAR.",
    "Sage nie, dass ein Produkt heilt oder Krankheiten behandelt. Erfinde keine Bewertungen und keine künstliche Verknappung.",
  ] },
  { key: "supplier", title: "Lieferant wählen und Muster bestellen", minutes: 120, body: [
    "Schreibe zwei bis drei Lieferanten an. Frage nach Lieferzeit in die EU, Tracking, Retourenregeln und einer Rechnung.",
    "Bestelle ein Muster an dich selbst. Teste Qualität, Verpackung und Lieferzeit.",
    "Trage Einkaufspreis und Versandkosten in Soluta ein. Der Rechner zeigt dir, ob das Produkt Gewinn bringt.",
  ] },
  { key: "ads", title: "Werbekonto und Tracking", minutes: 120, body: [
    "Lege ein Meta Werbekonto an und verbinde es mit dem Shop.",
    "Tracking im Shop braucht in Deutschland die Einwilligung der Besucher. Nutze ein Cookie-Banner, das dein Shop-System oder dein Rechtstexte-Anbieter liefert.",
    "Plane ein festes Testbudget. Mehr als das Testbudget verlierst du nicht, das stellt Soluta als Tageslimit dar.",
  ] },
  { key: "launch", title: "Ersten Test starten", minutes: 120, body: [
    "Erstelle 3 bis 5 kurze Videos oder Bilder und die Anzeigentexte. Die KI in Soluta schreibt dir Textentwürfe, prüfe sie immer selbst.",
    "Stelle das Produkt in Soluta auf Im Test. Trage jeden Tag die Ausgaben ein oder importiere sie.",
    "Ändere in den ersten Tagen nichts an der Anzeige. Warte, bis das Testbudget verbraucht ist, und folge dann der Empfehlung.",
  ] },
];

export type Template = { key: string; title: string; when: string; text: string };

export const SERVICE_TEMPLATES: Template[] = [
  { key: "where", title: "Wo ist meine Bestellung?", when: "Kunde fragt nach dem Stand.", text: "Hallo [Vorname],\n\nvielen Dank für deine Nachricht. Deine Bestellung [Bestellnummer] wurde am [Datum] versendet. Deine Sendungsnummer ist [Tracking]. Du kannst den Weg hier verfolgen: [Link].\n\nDie Lieferung dauert in der Regel [Lieferzeit]. Wenn sich bis [Datum] nichts tut, melde dich bitte noch einmal. Dann klären wir es mit dem Versanddienst.\n\nViele Grüße\n[Dein Name]" },
  { key: "late", title: "Lieferung verspätet sich", when: "Die Lieferzeit ist überschritten.", text: "Hallo [Vorname],\n\ndeine Bestellung [Bestellnummer] ist später als angekündigt. Das tut uns leid. Wir haben beim Versanddienst nachgefragt und melden uns bis [Datum] mit einer Antwort.\n\nWenn du nicht mehr warten möchtest, erstatten wir dir den Kaufpreis. Antworte uns einfach kurz auf diese Nachricht.\n\nViele Grüße\n[Dein Name]" },
  { key: "return", title: "Kunde möchte zurückschicken", when: "Widerruf innerhalb von 14 Tagen.", text: "Hallo [Vorname],\n\nkein Problem. Du kannst die Ware innerhalb von 14 Tagen nach Erhalt zurücksenden. Bitte schicke sie an diese Adresse: [Retourenadresse]. Lege deine Bestellnummer [Bestellnummer] bei.\n\nSobald die Ware bei uns angekommen ist, erstatten wir dir den Kaufpreis auf deine Zahlungsart. Das passiert innerhalb von 14 Tagen.\n\nViele Grüße\n[Dein Name]" },
  { key: "defect", title: "Produkt kommt defekt an", when: "Kunde meldet einen Schaden.", text: "Hallo [Vorname],\n\ndas tut uns leid. Bitte schicke uns zwei Fotos vom Produkt und von der Verpackung an diese E-Mail-Adresse. Danach senden wir dir sofort einen Ersatz oder erstatten den Kaufpreis, so wie du es möchtest.\n\nViele Grüße\n[Dein Name]" },
  { key: "refunded", title: "Erstattung bestätigen", when: "Du hast Geld zurückgebucht.", text: "Hallo [Vorname],\n\nwir haben dir [Betrag] € für die Bestellung [Bestellnummer] erstattet. Je nach Bank dauert es bis zu 5 Werktage, bis du das Geld siehst.\n\nViele Grüße\n[Dein Name]" },
  { key: "stock", title: "Produkt ist nicht lieferbar", when: "Der Lieferant hat das Produkt nicht mehr.", text: "Hallo [Vorname],\n\nleider können wir die Bestellung [Bestellnummer] nicht liefern, weil das Produkt nicht mehr verfügbar ist. Wir haben dir den vollen Betrag erstattet. Es tut uns leid für die Umstände.\n\nViele Grüße\n[Dein Name]" },
];
