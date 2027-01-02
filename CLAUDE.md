# Soluta Management: Projektkontext für Claude

Soluta ist ein Business-Betriebssystem (SaaS) für Coaches, Berater, Agenturen und Creator. Leads, CRM, Funnels, Automationen, KI-Assistent, Agentur-Dashboard. Sprache der Oberfläche und Texte: Deutsch, Du-Form.

Der vollständige ursprüngliche Auftrag (Module, Phasen, Pläne, Sicherheit, Design) steht in docs/MASTERPROMPT.md. Lies ihn vor größeren Aufgaben. Er ist die Quelle der Wahrheit für Umfang und Qualitätsanspruch. ROADMAP.md zeigt, was davon noch fehlt.

## Harte Regeln (vom Auftraggeber vorgegeben)

- Keine Fake-Funktionen, keine erfundenen Zahlen oder Integrationen. Nicht gebaute Teile heißen in der Oberfläche "nicht verfügbar". Demo-Daten nur im gekennzeichneten Demo-Modus.
- Zugangsdaten nur über Umgebungsvariablen oder verschlüsselt in der Datenbank. Nie im Frontend, nie im Repository, nie im Chat.
- Kritische Aktionen brauchen Bestätigung (Anzeigen veröffentlichen, Budgets, Massenmails, Löschen).
- Marketing-Mails nur mit dokumentierter Einwilligung.
- Nur offizielle APIs, keine Browser-Automatisierung als Ersatz.
- Ehrlich berichten: was getestet ist, was nicht. Keine Schönfärberei.
- Textstil in Dokumenten: klare einfache Sprache, kurze Sätze, Aktiv, keine Gedankenstriche.
- Arbeite selbstständig. Frage nur bei Zugangsdaten, rechtlichen Fragen, externen Kosten, verbindlichen Geschäftsentscheidungen oder unumkehrbaren Aktionen.

## Stack und Befehle

Next.js 16 (App Router), TypeScript, Drizzle ORM, Postgres 16, Tailwind, Vitest, Playwright.
Lies vor Änderungen an Next.js-Themen die Docs in node_modules/next/dist/docs (siehe AGENTS.md). Middleware heißt hier proxy.ts.

```
npm install && npm run setup        # .env.local mit Geheimnissen
docker run -d --name soluta-db -e POSTGRES_USER=soluta -e POSTGRES_PASSWORD=soluta -e POSTGRES_DB=soluta -p 5432:5432 postgres:16
npm run db:migrate
npx tsx scripts/seed-demo.ts        # Demo-Konto: demo@soluta.example / demo-passwort-2026
npm run dev                         # http://localhost:3000
npx tsc --noEmit && npm test        # Typen und 111 Tests (brauchen Postgres, Datenbank soluta_test)
npm run build && npm run start      # dann: npm run test:e2e (Browser-E2E)
```

Neue Migration nach Schemaänderung: `npx drizzle-kit generate`.

## Architektur in Kürze

Details in ARCHITECTURE.md. Wichtigste Regeln:
- Mandantentrennung: Ctx kommt nur aus buildCtx (Mitgliedschaftsprüfung). Jede Abfrage filtert auf workspace_id. systemCtx nur für Worker und öffentliche Formulare.
- Server Actions liegen in src/app/actions.ts und dürfen dort nur async-Funktionen exportieren.
- Page-Dateien exportieren nur die Seite, keine anderen Werte.
- Jobs: Postgres-Queue in src/server/jobs.ts. Automationen: src/server/automations. KI: src/server/ai.
- Pläne und Limits zentral in src/lib/plans.ts.
- Eigene Domains: src/proxy.ts schreibt fremde Hosts auf /sites/<host> um, geprüft wird in der Datenbank (nur verifizierte Domains).

## Stand

Shop-Edition: `SOLUTA_EDITION=shop` zeigt nur Dropshipping-Bereiche (Marke "Soluta Shop"), siehe docs/SHOP-EDITION.md. Dazu: Lieferanten, Bestellabwicklung, Kundenservice, Finanzen, Creatives, Shopify-Abgleich (Client-ID und Secret aus dem Dev Dashboard, read_orders, nur Nachbau getestet), Meta-Werbeausgaben (ads_read, nur Nachbau getestet), Sammelbestellung je Lieferant, Sendungsnummern als Liste, regelbasierte Kundenantworten (src/lib/shop-reply.ts). Registrierung nur fürs erste Konto, danach Einladung, MCP-Server unter /api/mcp mit Schlüsseln (Tabelle api_tokens). Amboras hat laut Doku keine Bestell-Webhooks, daher keine Anbindung.

Gebaut und getestet (111 Tests, 16-Schritt-Browser-E2E, 15-Schritt-Browser-E2E der Shop-Edition: npm run test:e2e:shop, braucht leere Datenbank): Auth, Mandanten, Rollen, Onboarding, CRM, Funnels und Formulare, Automationen inklusive Zeitplan, KI-Assistent mit Freigaben, Agentur-Dashboard, Passwort-Reset, Einladungen, Stripe-Webhook, Checkout und Portal, eigene Domains, Demo-Modus, Produkt-Tests für Dropshipping (/shop: Wochenaufgaben, Gewinn, Break-even, Kill/Scale-Regeln, Produkt-Check, KI-Textentwürfe, Start-Anleitung, Kundenvorlagen, einfacher Menümodus, CSV-Import, tägliche und wöchentliche Automation).

NICHT mit echten Konten getestet: Anthropic API (nur Testmodell), SMTP-Versand, Stripe Checkout, echtes DNS und Zertifikate, Shopify, Meta, Docker-Stack.
NICHT gebaut: automatische Bestellung beim Lieferanten, Versand von Kundenantworten, Anzeigen schalten oder pausieren, Google Ads, Social-Veröffentlichung, OAuth-Integrationen, Kalender, eingehende Webhooks, PDF-Export, White-Label.
Reihenfolge der nächsten Schritte steht in ROADMAP.md. Was der Auftraggeber liefern muss, steht dort ebenfalls.

## Offenes Problem

Beim Auftraggeber zeigt die Anmeldung lokal "Das hat nicht geklappt. Bitte versuche es noch einmal." (allgemeiner Serverfehler, nicht falsche Zugangsdaten). In der Cloud-Umgebung ließ sich das nicht nachstellen: frische Datenbank, Migration, Seed, `npm run dev`, Login funktionierte. Erste Aufgabe lokal: `npm run dev` starten, anmelden, die mit [action] markierte Fehlerzeile im Terminal lesen und die Ursache beheben. Verdacht: Datenbank nicht erreichbar, zweites Postgres auf Port 5432 oder falsche DATABASE_URL in .env.local.

## Teamarbeit (zwei Personen, je eigenes Claude)

- Jede Person arbeitet auf eigenem Branch (zum Beispiel aaron/thema, kumpel/thema) und öffnet einen Pull Request als Entwurf. Kein direktes Pushen auf main.
- Vor jeder Aufgabe: `git fetch origin && git merge origin/main`. Vor jeder neuen Migration zuerst main holen, die Nummern kollidieren sonst. Schemaänderungen nie gleichzeitig.
- Was beide wissen müssen, steht in dieser Datei oder in docs/, nie nur im Chat. Am Ende jeder Sitzung den Abschnitt "Stand" aktualisieren.
- Zugangsdaten nie ins Repository. Echte Daten liegen in der Datenbank auf dem Server, nicht im Code.
- Steuer und Recht sind Hilfen, keine Beratung. Gewinnaufteilung und Rechtsform klären die Gründer mit einem Steuerberater.

## Arbeitsweise

- Branch: claude/great-cori-w05ncc. Pull Requests als Entwurf.
- Nach jeder Änderung: Typprüfung, Tests, bei Oberflächenänderungen Build und E2E.
- Demo-Screenshots stehen in demo-screens/.
