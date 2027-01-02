# Umgebungsvariablen

Geheimnisse gehören nur in Umgebungsvariablen. Nie ins Frontend, nie ins Repository.

| Variable | Pflicht | Zweck |
|---|---|---|
| DATABASE_URL | ja | Postgres-Verbindung |
| ENCRYPTION_KEY | ja | 32 Byte base64. Verschlüsselt Integrations-Zugangsdaten |
| SESSION_SECRET | ja | Geheimnis für Sitzungen |
| APP_URL | ja | öffentliche Basis-URL |
| ANTHROPIC_API_KEY | nein | schaltet KI-Funktionen frei |
| AI_MODEL | nein | Standard claude-sonnet-5-5 |
| AI_MODEL_FAST | nein | Standard claude-haiku-5-5 |
| SMTP_URL | nein | Standard-SMTP für den Versand, z. B. smtp://user:pass@host:587 |
| MAIL_FROM | nein | Absenderadresse |
| CUSTOM_DOMAIN_TARGET | nein | Zieladresse, auf die Kunden ihre CNAME zeigen lassen |
| APP_HOSTS | nein | weitere Hostnamen der Plattform, kommagetrennt |
| WORKER_IN_PROCESS | nein | true startet den Worker im Serverprozess |
| CRON_SECRET | nein | Schutz für Cron-Endpunkte |
| STRIPE_WEBHOOK_SECRET | nein | Signaturprüfung des Stripe-Webhooks |
| STRIPE_SECRET_KEY | nein | schaltet Checkout und Kundenportal frei |
| STRIPE_PRICE_STARTER, STRIPE_PRICE_PRO, STRIPE_PRICE_AGENCY | nein | Preis-IDs der Stripe-Produkte |

Shop-Edition und Anbindungen:

| Variable | Pflicht | Zweck |
|---|---|---|
| SOLUTA_EDITION | nein | shop startet die Dropshipping-Edition |
| REGISTRATION_OPEN | nein | true öffnet in der Shop-Edition die Registrierung für alle, sonst nur das erste Konto |
| SHOPIFY_API_VERSION | nein | Standard 2026-10 |
| META_API_VERSION | nein | Standard v25.0 |
| ENV_FILE | nein | nur Docker Compose: anderer Dateiname statt .env.production |

Impressum und Rechtstexte (siehe /legal/impressum, /legal/datenschutz, /legal/nutzungsbedingungen):

| Variable | Pflicht | Zweck |
|---|---|---|
| LEGAL_NAME | für öffentlichen Betrieb | Name des Anbieters |
| LEGAL_ADDRESS | für öffentlichen Betrieb | ladungsfähige Anschrift |
| LEGAL_EMAIL | für öffentlichen Betrieb | Kontakt-E-Mail |
| LEGAL_REPRESENTATIVE, LEGAL_PHONE, LEGAL_REGISTER, LEGAL_VAT_ID | nein | weitere Angaben, wenn vorhanden |

Nur für Docker Compose: DOMAIN (Hostname der Plattform), POSTGRES_PASSWORD. Vorlage: .env.production.example.

Nur für Tests: ALLOW_PRIVATE_WEBHOOKS, JOB_BACKOFF_MS, BASE_URL, SHOTS_DIR. Setze sie nie in Produktion.
