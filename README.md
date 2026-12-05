# Soluta Management

Business-Betriebssystem für Coaches, Berater, Agenturen und Creator. Eine Plattform für Leads, CRM, Funnels, Automationen, KI-Assistent und Auswertung.

## Status

Phase 1 und der erste vollständige Geschäftsprozess sind gebaut und getestet:
Landingpage, Formular, Lead, CRM, Automation, Follow-up-Entwurf, Dashboard.

Details zu Umfang und Lücken stehen in ROADMAP.md. Wichtig vorab:

- Die KI-Funktionen sind nur mit einem skriptgesteuerten Testmodell getestet. Gegen die echte Anthropic API lief nichts. Das musst du mit deinem Schlüssel einmal prüfen.
- Anzeigen (Meta, Google), Social-Veröffentlichung, OAuth-Integrationen, Stripe Checkout, Agentur-Dashboard, Zeitplan-Trigger, eigene Domains, Einladungs-E-Mails und PDF-Export sind nicht gebaut. Die Oberfläche kennzeichnet sie als "nicht verfügbar".

## Funktionen

- Registrierung, Anmeldung, Onboarding, mehrere Workspaces pro Organisation
- Rollen und Rechte (Owner, Admin, Member, Viewer)
- CRM mit Pipeline, Aufgaben, Notizen, Aktivitäten, Einwilligungsstatus
- Funnel-Builder mit Landingpage, Formular und Dankesseite, öffentliche Veröffentlichung
- Automation Center mit Vorlagen, Trockenlauf, Protokoll, Wiederholung, Not-Aus
- KI-Assistent mit Werkzeugen. Kritische Aktionen brauchen deine Freigabe.
- Marketing-Texte als Entwürfe, Produkt-Entwürfe, Agenten mit Anweisungen
- E-Mail-Postausgang mit Freigabe. Versand nur mit SMTP.
- Dashboard und Analytics nur aus echten Daten
- Pläne Starter 49, Pro 99, Agency 249 Euro mit KI-Kontingent
- Stripe-Webhook mit Signaturprüfung und Idempotenz

## Schnellstart

```bash
npm install
npm run setup        # erzeugt .env.local mit Geheimnissen
docker run -d --name soluta-db -e POSTGRES_USER=soluta -e POSTGRES_PASSWORD=soluta -e POSTGRES_DB=soluta -p 5432:5432 postgres:16
npm run db:migrate
npm run dev
```

Öffne http://localhost:3000. Mehr in SETUP.md.

## Dokumente

- ARCHITECTURE.md: Aufbau und Entscheidungen
- SETUP.md: Installation und Betrieb
- ENVIRONMENT.md: alle Umgebungsvariablen
- INTEGRATIONS.md: Status jeder Integration
- TESTING.md: Tests und was sie abdecken
- ROADMAP.md: was fehlt, in welcher Reihenfolge
