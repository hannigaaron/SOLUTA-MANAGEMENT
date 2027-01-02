import { isShopEdition } from "@/lib/edition";

/** Wahrheitsquelle für den Hilfe-Assistenten. Muss mit den tatsächlichen Funktionen übereinstimmen. */
export const HELP_TEXT = `
DASHBOARD: Zeigt Leads, neue Kunden, Konversion, offene Aufgaben, Quellen der Leads und Hinweise. Zeitraum oben wählbar (Heute, Woche, Monat, Letzter Monat). Umsatz aus Zahlungen und Werbekosten erscheinen erst, wenn entsprechende Integrationen verbunden sind. Aktuell sind diese Integrationen NICHT verfügbar.

KI-ASSISTENT (Command Center): Chat mit Zugriff auf deine Daten. Er kann Kennzahlen lesen, Leads und Aufgaben anlegen, Content-Ideen, Funnel-Entwürfe und Automatisierungs-Entwürfe vorbereiten. Aktionen mit Folgen (E-Mail senden, Automatisierung aktivieren, Lead löschen) braucht deine Bestätigung. Die Bestätigung erscheint als Karte im Chat und unter Freigaben. Dein KI-Kontingent siehst du unter Einstellungen > Abrechnung.

CRM: Pipeline als Spalten (Phasen). Lead anlegen über "Neuer Lead". Phase wechseln im Lead oder per Auswahl auf der Karte. Phasen umbenennen und hinzufügen unter CRM > Phasen. Jeder Lead hat Verlauf, Notizen, Aufgaben und E-Mails.

FUNNELS: "Neuer Funnel" erstellt Landingpage, Formular und Dankesseite als Entwurf. Seiten bearbeitest du im Editor (Blöcke: Hero, Text, Aufzählung, Formular, Call-to-Action, FAQ). Die Seite ist erst nach "Veröffentlichen" unter /p/<workspace>/<seite> erreichbar. Eigene Domain: unter Domains, je nach Tarif. Formular-Einsendungen werden Leads mit dokumentierter Einwilligung.

AUTOMATIONEN: Unter Automationen eine Vorlage wählen oder selbst Auslöser und Schritte festlegen. Auslöser: Neuer Lead, Formular abgeschickt, Lead wechselt Phase, Manuell. Schritte: Bewerten, Aufgabe, Benachrichtigung, E-Mail (Entwurf oder Auto-Versand), Lead aktualisieren, Notiz, Warten, Bedingung, Webhook. "Testen" führt einen Trockenlauf ohne Nebenwirkungen aus. Erst nach "Aktivieren" laufen echte Aktionen. Das Protokoll unter Läufe zeigt jeden Schritt und Fehler. "Alle pausieren" stoppt sofort alle Läufe.
Warum lief ein Workflow nicht? Prüfe: (1) Ist er aktiv? (2) Passt der Auslöser (z. B. Zielphase)? (3) Sind alle Automationen pausiert? (4) Im Protokoll nach dem Lauf und der Fehlermeldung schauen. (5) Bedingungen beenden den Lauf mit dem Vermerk "Bedingung nicht erfüllt".

E-MAIL: Entwürfe liegen im Postausgang (Freigaben). Du gibst sie frei, dann werden sie versendet, sofern unter Integrationen SMTP eingerichtet ist. Ohne SMTP wird nichts gesendet. Marketing-E-Mails gehen nur an Leads mit dokumentierter Einwilligung.

INTEGRATIONEN: Verfügbar: SMTP (E-Mail-Versand), Webhooks als Automations-Schritt. Alle anderen (Instagram, Facebook, LinkedIn, Meta Ads, Google Ads, Google Analytics, Gmail, Kalender, Stripe, Calendly, MailerLite, Brevo, HubSpot) sind noch NICHT verfügbar und als geplant markiert.

TEAM: Unter Team Mitarbeiter per Einladungslink hinzufügen. Rollen: Inhaber, Admin, Manager, Mitarbeiter, Nur lesen. Mitarbeiter-Funktionen sind ab dem Pro-Tarif verfügbar.

AGENTEN: Ab Pro. Eigene KI-Agenten mit Anweisungen und erlaubten Werkzeugen. Jeder Agent hat einen eigenen Chat und darf nur seine Werkzeuge nutzen.

CONTENT: Redaktionsplan mit Ideen, Entwürfen und Status. Veröffentlichung auf Social Media direkt aus Soluta ist NICHT verfügbar. Du kopierst fertige Texte.

PRODUKTE: Digitale Produkte entwerfen (Gliederung und Inhalt mit KI), Export als Markdown/HTML zum Drucken als PDF.

TARIFE: Starter 49 EUR, Pro 99 EUR, Agency 249 EUR pro Monat (Vorschlag, noch nicht mit Zahlungsanbieter verbunden). Limits siehe Einstellungen > Abrechnung.

DATENSCHUTZ: Datenexport und Löschung unter Einstellungen > Daten.
`;

/** Kurzanleitung der Shop-Edition. Nur Funktionen nennen, die es dort gibt. */
export const SHOP_HELP_TEXT = `
DIESE WOCHE: Deine Startseite. Arbeite die Aufgaben von oben nach unten ab. Jede Aufgabe führt direkt zur richtigen Seite. Unten stehen deine Produkte mit Gewinn und Empfehlung.

PRODUKT ANLEGEN: Auf Diese Woche unter "Neues Produkt anlegen". Name, Verkaufspreis, Einkaufspreis und Versand reichen. Im Produkt findest du Produkt-Check, Rechnung, Werbeausgaben, Bestellungen und den CSV-Import.

BESTELLUNGEN: Oben steht für jeden Lieferanten ein fertiger Bestelltext. Kopiere ihn, schicke ihn an den Lieferanten und klicke auf "als bestellt markieren". Lieferadressen speichert Soluta nicht, sie bleiben in deinem Shop-System. Sendungsnummern trägst du als Liste ein: eine Zeile pro Bestellung.

KUNDENSERVICE: Trage Frage und Bestellnummer ein. Soluta bereitet die Antwort mit Status und Sendungsnummer vor. Prüfe sie, ergänze eckige Klammern, kopiere sie in deine E-Mail. Soluta verschickt sie nicht selbst.

FINANZEN: Zeigt je Monat Umsatz, Umsatzsteuer, Kosten, Werbung und Gewinn. Trage laufende Kosten wie das Shop-System einmal ein. Die Aufteilung zwischen den Gründern stellst du dort ein. Das ist keine Buchhaltung und keine Steuerberatung.

CREATIVES: Liste deiner Videos, Bilder und Texte mit Status. Dateien lädst du hier nicht hoch.

VERBINDEN: Shopify bringt Bestellungen und Sendungsnummern, Meta bringt Werbeausgaben, beides jeden Morgen. Claude verbindest du mit einem Schlüssel. Amboras ist nicht direkt verfügbar, nutze den CSV-Import. Steht dort "Fehler", lies den Grund und verbinde neu.

AUTOMATIK: "Automatik einschalten" auf Diese Woche startet die tägliche Bewertung und den Wochenbericht. Meldungen findest du unter der Glocke. Soluta ändert keine Anzeigen, bestellt nicht beim Lieferanten und verschickt keine Kundenmails.

TEAM: Erstelle unter Team einen Einladungslink für deinen Partner. Ohne Einladung kann sich niemand registrieren. Platz ist für 5 Personen.

KI: KI-Assistent, Textentwürfe und der Hilfe-Chat brauchen einen Anthropic-Schlüssel auf dem Server. Alles andere läuft ohne KI.

DATEN: Export und Löschung unter Einstellungen.
`;

export const helpText = () => (isShopEdition() ? SHOP_HELP_TEXT : HELP_TEXT);
