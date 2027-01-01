# Tests

```bash
npx tsc --noEmit        # Typen
npm test                # 65 Tests (Vitest, echte Postgres-Datenbank soluta_test, wird bei jedem Lauf neu aufgebaut)
npm run build           # Produktions-Build
npm run build && npm run start   # dann in zweitem Terminal:
npm run test:e2e        # Browser-E2E mit Playwright
```

## Abdeckung

- Unit und Integration (46): Registrierung, Mandantentrennung, Rechte, Planlimits, CRM, Funnels und Veröffentlichung, Queue und Wiederholung, Automationen inklusive Idempotenz, Trockenlauf, Not-Aus, Freigaben, E-Mail-Einwilligung, KI-Werkzeugschleife, Kontingent, Stripe-Webhook, Zeitplan-Trigger, Passwort-Reset, Einladungs-Mail, Agentur-Dashboard.
- E2E (16 Schritte, echter Browser): Registrierung, Onboarding, Funnel erstellen und veröffentlichen, Trockenlauf, Automation aktivieren, Besucher sendet Formular, Lead im CRM, Automation bewertet Lead und legt Aufgabe an, Protokoll, Freigabe ohne SMTP, Dashboard, KI-Hinweis, Seitenaufrufe, Zugriffsschutz.

## Grenzen

- KI-Tests nutzen ein skriptgesteuertes Modell. Die echte Anthropic API wurde von Hand geprüft (Contentplan, Assistent mit Werkzeugen, erzwungener Tool-Call), aber nicht automatisiert.
- SMTP-Versand wurde nicht gegen einen echten Server getestet.
- Keine Lasttests. Keine Prüfung durch Dritte (Pentest).
- Mobile Ansicht der öffentlichen Seite nur per Screenshot gesichtet.
