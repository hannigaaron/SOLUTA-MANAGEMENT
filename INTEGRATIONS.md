# Integrationen

Status ehrlich nach Stand des Codes.

| Integration | Status | Hinweis |
|---|---|---|
| Eigene Formulare und Landingpages | fertig, getestet | Leads mit Einwilligungsprotokoll |
| SMTP-E-Mail | fertig, nicht gegen einen echten Server getestet | Zugang verschlüsselt pro Workspace oder SMTP_URL |
| Anthropic (KI) | gebaut, nur mit Testmodell geprüft | braucht deinen Schlüssel |
| Stripe Webhook | fertig, Signatur und Idempotenz getestet | |
| Stripe Checkout und Kundenportal | gebaut, nicht gegen Stripe getestet | braucht STRIPE_SECRET_KEY und Preis-IDs |
| Einladungs- und Reset-Mails | gebaut, mit Test-Transport geprüft | braucht SMTP_URL und MAIL_FROM |
| Webhook-Schritt in Automationen | fertig, SSRF-Schutz getestet | |
| Meta Ads, Google Ads | nicht gebaut | braucht Developer-Zugang und App-Prüfung |
| Instagram, Facebook, LinkedIn Veröffentlichung | nicht gebaut | Texte werden kopiert und manuell markiert |
| Eingehende Webhooks (Leads) | fertig, getestet | POST /api/webhooks/leads/[workspaceId] mit Bearer-Token, Token unter Integrationen erzeugen. Zapier, Make und Kalenderdienste können damit Leads anlegen |
| Kalender-Anbindung (OAuth), Zahlungsabgleich | nicht gebaut | Kalenderdienste mit Webhook funktionieren über den eingehenden Webhook |

Regeln: Es gibt nur offizielle APIs. Keine Browser-Automatisierung anstelle von APIs. Nicht gebaute Funktionen zeigen "nicht verfügbar" und liefern keine erfundenen Daten.

Für Ads und Social brauchst du von dir: Developer-Accounts, App-Review, OAuth-Zugangsdaten.
