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
- Verbinden: Shopify (Bestellungen lesen) und Claude (MCP-Zugang).
- Automatik und KI-Assistent.

## Starten (zweiter Stack neben dem normalen Soluta)

```bash
cp .env.production.example .env.shop
# In .env.shop: eigene Geheimnisse, DOMAIN=shop.deine-domain.de, SOLUTA_EDITION=shop
docker compose -p soluta-shop --env-file .env.shop up -d --build
```

Lokal zum Ausprobieren:

```bash
SOLUTA_EDITION=shop npm run dev
```

Beim ersten Start legst du unter Registrieren das Konto an. Die Bereiche Leads, CRM und Funnels sind in dieser Edition nicht in der Navigation.

## Shopify verbinden

1. Shopify: Einstellungen, Apps und Vertriebskanäle, App-Entwicklung, App erstellen.
2. Admin-API-Zugriffsbereich `read_orders` wählen. Für Bestellungen älter als 60 Tage zusätzlich `read_all_orders`.
3. App installieren, Admin-API-Zugriffstoken kopieren.
4. In Soluta unter Verbinden Shop-Adresse (`name.myshopify.com`) und Token eintragen.
5. Im Produkt die Shopify-Kennung (SKU oder genauer Titel) eintragen.

Status: gebaut nach der Shopify-Dokumentation, getestet nur gegen eine nachgebaute Antwort. Vergleiche die ersten Bestellungen mit Shopify.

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

Werbeausgaben aus Meta oder Google per API, Bestellung beim Lieferanten auslösen, automatische Kundenmails, Versandtracking per API, Buchhaltungs-Export. Steuer und Recht sind Hilfen, keine Beratung.
