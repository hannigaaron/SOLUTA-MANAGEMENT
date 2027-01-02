# Soluta Shop: die Dropshipping-Edition

Soluta Shop ist dieselbe Software mit einem Schalter. Mit `SOLUTA_EDITION=shop` zeigt sie nur die Bereiche für euer Dropshipping-Unternehmen, heißt "Soluta Shop" und startet auf der Seite "Diese Woche". Sie bekommt eine eigene Datenbank und eine eigene Adresse. Eure Shop-Daten und das normale Soluta bleiben getrennt.

## Bereiche

- Diese Woche: Aufgaben mit Zeitschätzung (Ziel: 3 bis 4 Stunden pro Woche), Automatik-Schalter, Produktliste.
- Produkte: Produkt-Check, Vorab-Rechnung, Break-even, Empfehlung (stoppen, testen, skalieren), KI-Textentwürfe.
- Bestellungen: Status von neu bis zugestellt, Sendungsnummer, Kosten beim Lieferanten, überfällige Sendungen.
- Lieferanten: Kontakt, Lieferzeit, Zuordnung zum Produkt.
- Kundenservice: Anfragen mit Frist, Antwortvorlagen.
- Finanzen: Monatsrechnung mit Umsatzsteuer-Anteil, laufenden Kosten und Aufteilung zwischen den Gründern.
- Creatives: Videos, Bilder und Texte je Produkt mit Status.
- Start-Anleitung: Gewerbe, Shop, Recht, Lieferant, Werbung, Start.
- Verbinden: Shopify (Bestellungen lesen), Meta (Werbeausgaben lesen) und Claude (MCP-Zugang).
- Automatik und KI-Assistent.

## Was Soluta euch abnimmt

- Bestellungen, Erstattungen, Stornos und Sendungsnummern aus Shopify, jeden Morgen.
- Werbeausgaben aus Meta, jeden Morgen.
- Fertiger Bestelltext je Lieferant. Ein Klick markiert alle als bestellt.
- Sendungsnummern als Liste statt einzeln.
- Vorbereitete Kundenantwort mit echtem Status und Sendungsnummer, ohne KI.
- Tägliche Bewertung der Produkte, Wochenbericht, Monatsrechnung mit Aufteilung.

Von Hand bleibt: beim Lieferanten bestellen, Kundenantwort prüfen und senden, Anzeigen schalten und stoppen.

## Auf einem Server starten

Ein Server pro Soluta. Zwei Stacks auf demselben Server gehen so nicht, weil beide die Ports 80 und 443 brauchen.

```bash
cp .env.production.example .env.production
```

Trage in `.env.production` ein: `SOLUTA_EDITION=shop`, `DOMAIN`, `APP_URL`, `POSTGRES_PASSWORD`, `ENCRYPTION_KEY`, `SESSION_SECRET`, `CRON_SECRET`, `WORKER_IN_PROCESS=true`. Die Befehle für die Geheimnisse stehen oben in der Datei. Sichere `ENCRYPTION_KEY` getrennt. Ohne ihn sind die gespeicherten Zugänge verloren.

```bash
docker compose --env-file .env.production up -d --build
```

Öffne danach sofort die Adresse und lege das erste Konto an. Ab dann ist die Registrierung geschlossen. Deinen Partner lädst du unter Team ein.

Nicht getestet: der Docker-Stack auf einem echten Server.

Lokal zum Ausprobieren:

```bash
SOLUTA_EDITION=shop npm run dev
```

## Shopify verbinden

Seit dem 01.01.2026 lassen sich im Shopify-Admin keine neuen Apps mit dauerhaftem Token (`shpat_`) mehr anlegen. Der Weg führt über das Dev Dashboard.

1. Dev Dashboard mit dem Konto öffnen, dem der Shop gehört. App anlegen. App und Shop müssen zur selben Organisation gehören.
2. Recht `read_orders` geben, dazu Zugriff auf geschützte Kundendaten (Protected customer data).
3. App im Shop installieren.
4. Client-ID und Client-Secret in Soluta unter Verbinden eintragen. Soluta holt sich damit jeweils ein Token für 24 Stunden.

Zuordnung: Der Produktname in Soluta muss dem Titel im Shop entsprechen. Sonst trägst du SKU oder Titel als Shopify-Kennung ein. Der Shop muss in Euro rechnen. Shopify gibt ohne Sonderrecht nur die letzten 60 Tage heraus. Ältere Bestellungen importierst du als CSV.

## Meta verbinden

1. Eigene Meta-App und Token mit dem Recht `ads_read` für das Werbekonto, am besten von einem Systemnutzer.
2. Nummer des Werbekontos und Token unter Verbinden eintragen.
3. Der Kampagnenname muss den Produktnamen enthalten, sonst Kampagnennamen im Produkt eintragen.

Von Hand eingetragene Tage überschreibt der Abgleich nicht. Das Werbekonto muss in Euro rechnen.

Status für beide: gebaut nach der Dokumentation, getestet nur gegen nachgebaute Antworten. Vergleiche die ersten Zahlen mit dem Original.

## Claude verbinden (MCP)

Unter Verbinden erzeugst du einen Schlüssel. Claude Code:

```bash
claude mcp add --transport http soluta-shop https://shop.deine-domain.de/api/mcp --header "Authorization: Bearer DEIN_SCHLÜSSEL"
```

Die Adresse muss aus dem Internet erreichbar sein. Claude kann dann Überblick, Produktberichte und Monatsabschluss lesen und Werbeausgaben, Bestellungen, Abwicklungsstatus, Kundenanfragen und Produktstatus eintragen. Löschen, Zahlungen, Lieferantenbestellungen und das Pausieren von Anzeigen sind nicht möglich. Der Zugriff gilt nur für das Unternehmen, für das der Schlüssel erzeugt wurde, mit den Rechten des Nutzers. Schlüssel lassen sich widerrufen.

Nicht getestet: die Anbindung an claude.ai als Connector (braucht OAuth, ist nicht gebaut) und ein Lauf mit echtem Claude. Getestet ist das Protokoll (initialize, tools/list, tools/call) mit eigenen Anfragen.

## Amboras

Amboras dokumentiert eine API (`core.amboras.com` und `api.amboras.com`, Bestellungen und CSV-Export) und einen eigenen MCP-Zugang, aber keine Webhooks für Bestellungen und keine API-Schlüssel (Anmeldung per Login). Darum gibt es keine direkte Anbindung in Soluta. Wege: Bestellungen als CSV exportieren und importieren, oder Claude mit beiden MCP-Servern verbinden und Zahlen übertragen lassen. Quelle: docs.amboras.com und amboras.com/mcp, gelesen am 01.01.2027. Das kann sich ändern.

## Was fehlt

Werbeausgaben aus Google und TikTok per API, Bestellung beim Lieferanten auslösen, automatische Kundenmails, Versandtracking direkt beim Paketdienst, Buchhaltungs-Export. Steuer und Recht sind Hilfen, keine Beratung.
