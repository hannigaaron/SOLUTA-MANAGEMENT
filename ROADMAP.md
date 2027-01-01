# Roadmap

## Gebaut

Agentur-Dashboard, Zeitplan-Trigger, Passwort-Reset, Einladungs-Mails, Stripe Checkout (ungetestet gegen Stripe), Fundament, erster Geschäftsprozess, CRM, Funnels, Automationen, KI-Assistent mit Freigaben, Produkte und Agenten als Entwürfe, Dashboard, Teams und Rollen, Planlimits, Stripe-Webhook.

## Nicht gebaut, in dieser Reihenfolge empfohlen

1. KI gegen die echte API prüfen, Prompts nachschärfen (braucht deinen Schlüssel)
2. Stripe Checkout und Reset/Einladungen gegen echte Konten prüfen
3. Automatische Zertifikate für Kundendomains im Hosting einrichten (Caddy, siehe SETUP.md)
5. Eingehende Webhooks und Kalender-Anbindung
6. Meta Ads und Google Ads über offizielle APIs, mit Freigabe für Budgets und Veröffentlichung
7. Social-Veröffentlichung über offizielle APIs
8. White-Label
9. PDF-Export, E-Mail-Sequenzen, A/B-Tests für Landingpages
10. Gemeinsamer Rate-Limit-Speicher für mehrere Instanzen

## Was du liefern musst

- ANTHROPIC_API_KEY
- SMTP-Zugang und Absenderdomain mit SPF und DKIM
- Stripe-Konto, Produkte und Webhook-Secret
- Hosting und Domain, HTTPS
- Rechtliches: Impressum, Datenschutzerklärung, AV-Vertrag, Einwilligungstexte, Prüfung durch Anwalt
- Developer-Zugänge für Meta und Google, falls Ads gewünscht sind


## Dropshipping (Produkt-Tests)

Gebaut: Produkt-Rechner, Test-Regeln, manuelle Eingabe und CSV-Import, tägliche Bewertung per Automation.

Als Nächstes: Shopify-Anbindung (Bestellungen per Admin API), Meta Marketing API (Ausgaben lesen, Anzeigen nur nach Freigabe pausieren), Rechtstexte für den Shop (Impressum, Widerruf, Datenschutz), Bestellstatus-Mails an Kunden.
