# Architektur

## Stack

- Next.js 16 (App Router, Server Actions), TypeScript
- PostgreSQL 16 mit Drizzle ORM und SQL-Migrationen in drizzle/
- Tailwind CSS, Systemschriften
- Vitest für Tests, Playwright für den Browser-E2E-Test

## Ordner

- src/db: Schema und Datenbankzugriff
- src/lib: Auth, Rechte, Pläne, Verschlüsselung, Kontext
- src/server: Fachlogik (CRM, Funnels, Automationen, KI, Billing, Mail, Jobs)
- src/app/(app): angemeldete Oberfläche
- src/app/(public): öffentliche Seiten und Formulare
- src/app/actions.ts: alle Server Actions
- scripts: Migration, Worker, Setup, E2E

## Mandantentrennung

- Hierarchie: Organisation, Workspace, Mitglieder mit Rolle.
- Jede Anfrage baut den Kontext (userId, workspaceId, organizationId, role) über eine Mitgliedschaftsprüfung. Das Workspace-Cookie ist nur ein Hinweis.
- Jede Abfrage filtert auf workspace_id.
- Worker und öffentliche Formulare nutzen einen System-Kontext, der nur aus gespeicherten Datensätzen entsteht.

## Authentifizierung

- Passwort-Hash mit scrypt.
- Sitzungen in der Datenbank. Gespeichert wird nur sha256 des Tokens. Cookie ist httpOnly.

## Job-Queue

- Tabelle jobs in Postgres. Felder: dedupe_key, run_at, attempts, locked_at.
- Wiederholung mit Backoff. Gesperrte Jobs werden nach 5 Minuten freigegeben.
- PermanentError beendet Wiederholungen. Ein onFailed-Hook meldet den Fehler.
- Der Worker läuft im Serverprozess (instrumentation.ts) oder separat mit npm run worker.

## Automationen

- Auslöser: lead_created, form_submitted, lead_stage_changed, manual.
- Schritte: categorize_lead, create_task, notify, send_email, update_lead, add_note, wait, condition, webhook.
- Idempotenz: eindeutiger Schlüssel pro Automation und Ereignis, außerdem pro Schritt bei Wiederholung.
- Trockenlauf ohne Nebenwirkungen. Not-Aus pausiert alle Automationen eines Workspace.
- Webhook-Schritt blockiert private IP-Adressen (SSRF-Schutz).

## KI-Schicht

- Schnittstelle LlmClient, Implementierung für Anthropic.
- Modelle über AI_MODEL und AI_MODEL_FAST.
- Werkzeug-Register mit zod-Eingaben. Art: inform, prepare, execute.
- Kritische Werkzeuge (E-Mail senden, Automation aktivieren, Löschen) erzeugen eine pending_action. Sie läuft erst nach deiner Freigabe und wird atomar beansprucht.
- Kontingent pro Organisation und Monat. 1 Credit entspricht 1000 gewichteten Tokens (Input x1, Output x5, schnelle Modelle x0,25). Verbrauch wird protokolliert.
- Ohne Schlüssel zeigt die Oberfläche "KI nicht eingerichtet". Es gibt keine erfundenen Antworten.

## Öffentliche Formulare

- Honeypot-Feld, Rate-Limit im Speicher, Einwilligungsprotokoll, Lead-Upsert per E-Mail.
- Das Rate-Limit gilt pro Serverinstanz. Bei mehreren Instanzen braucht es einen gemeinsamen Speicher.

## E-Mail

- Entwurf, Freigabe, Versand. Marketing-Mails nur bei Einwilligung des Leads.
- Versand nur mit SMTP (Workspace-Zugang verschlüsselt oder SMTP_URL). Sonst Status "nicht gesendet".

## Billing

- Pläne und Limits in src/lib/plans.ts.
- Stripe-Webhook prüft die HMAC-Signatur und verarbeitet Ereignisse einmalig über die Tabelle webhook_events.
- Checkout und Kundenportal sind nicht gebaut.
