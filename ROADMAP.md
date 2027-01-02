# Roadmap

## Gebaut

Shop-Edition (docs/SHOP-EDITION.md): Lieferanten, Bestellabwicklung, Kundenservice, Finanzen mit Gründer-Aufteilung, Creatives, Shopify-Bestellabgleich und Meta-Werbeausgaben (beide nur gegen Nachbau getestet), Sammelbestellung je Lieferant, vorbereitete Kundenantworten, MCP-Zugang für Claude mit Schlüsseln, Schalter SOLUTA_EDITION=shop.

Agentur-Dashboard, Zeitplan-Trigger, Passwort-Reset, Einladungs-Mails, Stripe Checkout (ungetestet gegen Stripe), Fundament, erster Geschäftsprozess, CRM, Funnels, Automationen, KI-Assistent mit Freigaben, Produkte und Agenten als Entwürfe, Dashboard, Teams und Rollen, Planlimits, Stripe-Webhook.

Zusätzlich gebaut: KI gegen die echte API geprüft (Contentplan, Assistent), Fallback für Modelle ohne erzwungenen Tool-Call, gemeinsames Rate-Limit in Postgres, eingehender Lead-Webhook, Rechtsseiten als Vorlagen, Docker-Compose-Setup mit Caddy und Health-Endpunkt.

## Nicht gebaut, in dieser Reihenfolge empfohlen

1. Stripe Checkout und Reset/Einladungen gegen echte Konten prüfen (braucht deine Zugänge)
2. Docker-Compose-Setup auf einem echten Server starten, Zertifikate für Kundendomains prüfen (braucht Server und Domain)
3. Rechtstexte anwaltlich prüfen lassen und LEGAL_* Variablen setzen
4. Kalender-Anbindung per OAuth
5. Meta Ads und Google Ads über offizielle APIs, mit Freigabe für Budgets und Veröffentlichung
6. Social-Veröffentlichung über offizielle APIs
7. White-Label
8. PDF-Export, E-Mail-Sequenzen, A/B-Tests für Landingpages

## Was du liefern musst

- ANTHROPIC_API_KEY
- SMTP-Zugang und Absenderdomain mit SPF und DKIM
- Stripe-Konto, Produkte und Webhook-Secret
- Hosting und Domain, HTTPS
- Rechtliches: Impressum, Datenschutzerklärung, AV-Vertrag, Einwilligungstexte, Prüfung durch Anwalt
- Developer-Zugänge für Meta und Google, falls Ads gewünscht sind


## Dropshipping (Produkt-Tests)

Gebaut: Produkt-Rechner, Test-Regeln, manuelle Eingabe und CSV-Import, tägliche Bewertung per Automation.

Als Nächstes: Shopify und Meta mit echten Konten prüfen, Anzeigen nach Freigabe pausieren, Rechtstexte für den Shop (Impressum, Widerruf, Datenschutz), Bestellstatus-Mails an Kunden.

Gebaut für Anfänger: Seite Diese Woche mit Aufgaben und Zeitschätzung, Produkt-Check, Start-Anleitung, Kundenvorlagen, Wochenbericht, einfacher Menümodus. Die KI-Texte sind nur mit einem Testmodell geprüft, nicht mit echtem API-Schlüssel.
