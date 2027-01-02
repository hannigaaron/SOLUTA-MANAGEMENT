import type { AutomationStep } from "@/db/schema";
import type { TriggerType } from "./trigger";

export type AutomationTemplate = {
  key: string;
  name: string;
  description: string;
  trigger: TriggerType;
  triggerConfig?: Record<string, unknown>;
  steps: Omit<AutomationStep, "id">[];
  /** Was für den vollen Nutzen eingerichtet sein sollte (kein Muss für die Ausführung) */
  needs?: string[];
};

/** Alle Vorlagen sind mit den vorhandenen Aktionen tatsächlich ausführbar. */
export const TEMPLATES: AutomationTemplate[] = [
  {
    key: "new_lead",
    name: "Neuer Lead: erfassen, bewerten, benachrichtigen",
    description: "Bewertet jeden neuen Lead, legt eine Rückruf-Aufgabe an, benachrichtigt dich und bereitet eine Willkommens-E-Mail zur Freigabe vor.",
    trigger: "lead_created",
    needs: ["E-Mail-Versand (für das tatsächliche Senden nach Freigabe)"],
    steps: [
      { type: "categorize_lead", config: {} },
      { type: "notify", config: { title: "Neuer Lead: {{lead.name}}", body: "Quelle: {{lead.source}}" } },
      { type: "create_task", config: { title: "{{lead.name}} kontaktieren", dueInDays: 1 } },
      { type: "send_email", config: { mode: "draft", purpose: "transactional", subject: "Danke für deine Anfrage, {{lead.first_name}}", body: "Hallo {{lead.first_name}},\n\nvielen Dank für deine Anfrage bei {{workspace.name}}. Ich melde mich in Kürze persönlich bei dir.\n\nBeste Grüße\n{{workspace.name}}" } },
    ],
  },
  {
    key: "lead_followup",
    name: "Lead-Follow-up nach 2 Tagen",
    description: "Wenn ein Lead nach 2 Tagen noch in der Phase „Neuer Lead“ steht, erhält er eine Erinnerungs-Aufgabe und du eine Benachrichtigung.",
    trigger: "lead_created",
    steps: [
      { type: "wait", config: { minutes: 2880 } },
      { type: "condition", config: { field: "stage", op: "equals", value: "Neuer Lead" } },
      { type: "create_task", config: { title: "Follow-up bei {{lead.name}}: noch keine Reaktion", dueInDays: 0 } },
      { type: "notify", config: { title: "Follow-up fällig: {{lead.name}}", body: "Seit 2 Tagen keine Phase erreicht." } },
      { type: "send_email", config: { mode: "draft", purpose: "transactional", subject: "Kurze Nachfrage, {{lead.first_name}}", body: "Hallo {{lead.first_name}},\n\nich wollte kurz nachhaken, ob du noch Fragen zu deiner Anfrage hast.\n\nBeste Grüße\n{{workspace.name}}" } },
    ],
  },
  {
    key: "nurture_sequence",
    name: "E-Mail-Sequenz: 3 Mails in 8 Tagen",
    description: "Bereitet nach 1, 4 und 8 Tagen je eine E-Mail als Entwurf vor. Die Sequenz bricht ab, sobald der Lead nicht mehr in der Phase „Neuer Lead“ steht. Mails mit Werbecharakter gehen nur an Leads mit dokumentierter Einwilligung.",
    trigger: "lead_created",
    needs: ["Einwilligung des Leads (Formular mit Einwilligungstext)", "E-Mail-Versand (für das Senden nach Freigabe)"],
    steps: [
      { type: "wait", config: { minutes: 1440 } },
      { type: "condition", config: { field: "stage", op: "equals", value: "Neuer Lead" } },
      { type: "send_email", config: { mode: "draft", purpose: "marketing", subject: "{{lead.first_name}}, ein Tipp zum Start", body: "Hallo {{lead.first_name}},\n\nhier ist ein konkreter Tipp, mit dem du direkt anfangen kannst. Passe diesen Text an dein Angebot an.\n\nBeste Grüße\n{{workspace.name}}" } },
      { type: "wait", config: { minutes: 4320 } },
      { type: "condition", config: { field: "stage", op: "equals", value: "Neuer Lead" } },
      { type: "send_email", config: { mode: "draft", purpose: "marketing", subject: "So arbeiten wir, {{lead.first_name}}", body: "Hallo {{lead.first_name}},\n\nkurz erklärt, wie die Zusammenarbeit mit uns abläuft und was du davon hast. Passe diesen Text an dein Angebot an.\n\nBeste Grüße\n{{workspace.name}}" } },
      { type: "wait", config: { minutes: 5760 } },
      { type: "condition", config: { field: "stage", op: "equals", value: "Neuer Lead" } },
      { type: "send_email", config: { mode: "draft", purpose: "marketing", subject: "Sollen wir sprechen, {{lead.first_name}}?", body: "Hallo {{lead.first_name}},\n\nwenn du magst, vereinbaren wir ein kurzes Gespräch. Antworte einfach auf diese E-Mail.\n\nBeste Grüße\n{{workspace.name}}" } },
    ],
  },
  {
    key: "new_customer",
    name: "Neuer Kunde: Onboarding starten",
    description: "Sobald ein Lead in „Kunde gewonnen“ landet: Onboarding-Aufgabe, Willkommens-E-Mail als Entwurf, Benachrichtigung.",
    trigger: "lead_stage_changed",
    triggerConfig: { toStage: "Kunde gewonnen" },
    steps: [
      { type: "add_note", config: { text: "Onboarding gestartet." } },
      { type: "create_task", config: { title: "Onboarding-Gespräch mit {{lead.name}} planen", dueInDays: 2 } },
      { type: "send_email", config: { mode: "draft", purpose: "transactional", subject: "Willkommen bei {{workspace.name}}, {{lead.first_name}}", body: "Hallo {{lead.first_name}},\n\nschön, dass du dabei bist! Die nächsten Schritte schicke ich dir in Kürze.\n\nBeste Grüße\n{{workspace.name}}" } },
      { type: "notify", config: { title: "Neuer Kunde: {{lead.name}}", body: "Onboarding-Aufgabe wurde erstellt." } },
    ],
  },
  {
    key: "feedback_request",
    name: "Feedback anfordern (14 Tage nach Kaufabschluss)",
    description: "14 Tage nach „Kunde gewonnen“ wird eine Feedback-E-Mail als Entwurf vorbereitet.",
    trigger: "lead_stage_changed",
    triggerConfig: { toStage: "Kunde gewonnen" },
    steps: [
      { type: "wait", config: { minutes: 20160 } },
      { type: "send_email", config: { mode: "draft", purpose: "transactional", subject: "Wie läuft es, {{lead.first_name}}?", body: "Hallo {{lead.first_name}},\n\nich würde mich über ein kurzes Feedback zu unserer Zusammenarbeit freuen. Was läuft gut, was können wir besser machen?\n\nDanke dir!\n{{workspace.name}}" } },
    ],
  },
  {
    key: "weekly_report",
    name: "Wochenbericht jeden Montag",
    description: "Jeden Montag um 8 Uhr (Berlin) erhältst du eine Benachrichtigung mit den echten Kennzahlen der Woche.",
    trigger: "schedule",
    triggerConfig: { frequency: "weekly", weekday: 1, hour: 8 },
    steps: [{ type: "weekly_summary", config: {} }],
  },
  {
    key: "product_test_daily",
    name: "Produkt-Tests täglich prüfen",
    description: "Jeden Tag um 9 Uhr (Berlin) bewertet Soluta alle Produkte im Test und sagt dir, ob du stoppen, weiter testen oder skalieren sollst. Sie erinnert dich auch an fehlende Werbeausgaben.",
    trigger: "schedule",
    triggerConfig: { frequency: "daily", hour: 9 },
    steps: [{ type: "product_check", config: {} }],
  },
  {
    key: "shopify_sync",
    name: "Shopify-Bestellungen täglich abgleichen",
    description: "Jeden Tag um 7 Uhr (Berlin) holt Soluta neue Bestellungen, Erstattungen und Sendungsnummern aus deinem verbundenen Shopify-Shop. Nur lesen. Braucht die Verbindung unter Verbinden.",
    trigger: "schedule",
    triggerConfig: { frequency: "daily", hour: 7 },
    steps: [{ type: "shopify_sync", config: {} }],
  },
  {
    key: "meta_sync",
    name: "Meta-Werbeausgaben täglich abgleichen",
    description: "Jeden Tag um 7 Uhr (Berlin) holt Soluta die Werbeausgaben der letzten 7 Tage aus deinem Meta-Werbekonto. Nur lesen. Braucht die Verbindung unter Verbinden.",
    trigger: "schedule",
    triggerConfig: { frequency: "daily", hour: 7 },
    steps: [{ type: "meta_sync", config: {} }],
  },
  {
    key: "shop_week_report",
    name: "Shop-Wochenbericht",
    description: "Jeden Montag um 8 Uhr (Berlin) bekommst du die Zahlen der letzten 7 Tage je Produkt: Umsatz, Werbekosten, Gewinn.",
    trigger: "schedule",
    triggerConfig: { frequency: "weekly", weekday: 1, hour: 8 },
    steps: [{ type: "shop_week_report", config: {} }],
  },
  {
    key: "form_notify",
    name: "Kontaktformular: sofort benachrichtigen",
    description: "Bei jeder Formular-Einsendung bekommst du eine Benachrichtigung und der Lead die Kategorie nach Regeln.",
    trigger: "form_submitted",
    steps: [
      { type: "categorize_lead", config: {} },
      { type: "notify", config: { title: "Neue Anfrage über Formular: {{lead.name}}", body: "{{lead.email}}" } },
    ],
  },
];
