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

## Produktion mit Docker Compose (empfohlen)

Du brauchst einen Server mit Docker, eine Domain, deren A-Eintrag auf den Server zeigt, und die Ports 80 und 443.

```bash
cp .env.production.example .env.production
# Werte eintragen, Geheimnisse mit openssl erzeugen (Hinweise stehen in der Datei)
docker compose --env-file .env.production up -d --build
```

Das startet Postgres, die App (führt die Migrationen beim Start aus) und Caddy mit automatischem HTTPS. Die Compose-Konfiguration ist nicht gegen einen echten Server getestet. Prüfe nach dem Start `https://deine-domain/api/health`, dort muss `{"ok":true}` stehen.

Sicherung: Sichere das Volume `dbdata` und bewahre ENCRYPTION_KEY getrennt davon auf.

## Produktion ohne Docker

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

## Eigene Domains

Ablauf für Kunden: Domain unter Domains eintragen, CNAME und TXT-Eintrag beim Domain-Anbieter anlegen, Prüfen klicken. Erst mit bestätigtem TXT-Eintrag wird die Domain ausgeliefert.

Du als Betreiber brauchst:

1. Eine feste Zieladresse (z. B. cname.deine-plattform.de), die auf deinen Server zeigt. Setze sie als CUSTOM_DOMAIN_TARGET.
2. HTTPS für beliebige Kundendomains. Mit Caddy geht das automatisch:

```
{
  on_demand_tls {
    ask http://localhost:3000/api/domains/check
  }
}
https:// {
  tls { on_demand }
  reverse_proxy localhost:3000
}
```

Der Endpunkt /api/domains/check antwortet nur für bestätigte Domains mit 200. Dadurch stellt Caddy nur für diese Zertifikate aus.
3. APP_URL auf deine Plattform-Adresse setzen. Anfragen an andere Hostnamen gelten als Kundendomain.

Nicht getestet: echtes DNS und echte Zertifikate. Die Verifizierung ist mit einem simulierten DNS-Resolver getestet.
