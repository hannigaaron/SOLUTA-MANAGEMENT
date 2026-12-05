# Setup

## Voraussetzungen

- Node.js 20 oder neuer
- PostgreSQL 16

## Lokal

```bash
npm install
npm run setup
```

npm run setup legt .env.local an und erzeugt ENCRYPTION_KEY und SESSION_SECRET.

Datenbank starten (Beispiel mit Docker):

```bash
docker run -d --name soluta-db -e POSTGRES_USER=soluta -e POSTGRES_PASSWORD=soluta -e POSTGRES_DB=soluta -p 5432:5432 postgres:16
npm run db:migrate
npm run dev
```

## Produktion

```bash
npm run build
npm run db:migrate
npm run start
```

- Setze alle Variablen aus ENVIRONMENT.md in der Hosting-Umgebung.
- Der Worker läuft standardmäßig im Serverprozess. Bei mehreren Instanzen setze WORKER_IN_PROCESS=false und starte npm run worker als eigenen Prozess.
- Nutze HTTPS. Setze APP_URL auf die öffentliche Adresse.
- Sichere die Datenbank. ENCRYPTION_KEY darf nie verloren gehen, sonst sind gespeicherte Integrations-Zugangsdaten unlesbar.

## Erster Start

1. Registriere dich. Das Onboarding legt Workspace, Pipeline und eine erste Automation als Entwurf an.
2. Trage in Einstellungen oder per Variable einen SMTP-Zugang ein, wenn E-Mails versendet werden sollen.
3. Setze ANTHROPIC_API_KEY, um KI-Funktionen zu nutzen.
