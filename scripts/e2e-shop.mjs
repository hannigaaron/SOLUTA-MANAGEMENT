// Browser-Test der Shop-Edition. Braucht einen laufenden Server mit SOLUTA_EDITION=shop und LEERER Datenbank (BASE_URL).
// Ablauf wie bei echten Anfängern: Konto, Produkt, Bestellung, Lieferant, Kundenfrage, Partner, Claude-Zugang. Danach alle Seiten auf dem Handy.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3200";
const shots = process.env.SHOTS_DIR;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let n = 0;
const ok = (t) => console.log(`✓ ${++n}. ${t}`);
const must = (c, t) => { if (!c) throw new Error(t); };
const shot = (p, name) => shots ? p.screenshot({ path: `${shots}/${name}.jpg`, type: "jpeg", quality: 80, fullPage: true }) : null;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
const register = async (p) => { await p.fill("input[name=password]", "e2e-passwort-123"); };

try {
  await page.goto(`${BASE}/register`);
  await page.fill("input[name=name]", "Erika E2E");
  await page.fill("input[name=workspaceName]", "E2E Shop");
  await page.fill("input[name=email]", "erika@example.com");
  await register(page);
  await page.check("input[name=terms]");
  await page.click("button[type=submit]");
  await page.waitForURL("**/shop");
  await page.waitForFunction(() => document.title.includes("Soluta Shop"));
  ok("Erstes Konto landet direkt auf Diese Woche");

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`${BASE}/register`);
  await visitor.getByText("Nur mit Einladung").waitFor();
  ok("Registrierung ist für Fremde geschlossen");

  await page.goto(`${BASE}/shop/lieferanten`);
  await page.fill("input[name=name]", "Lieferant A");
  await page.fill("input[name=leadTimeDays]", "10");
  await page.getByRole("button", { name: "Lieferant anlegen" }).click();
  await page.getByText("Lieferant A (0 Produkte)").waitFor();
  ok("Lieferant angelegt");

  await page.goto(`${BASE}/shop`);
  await page.fill("input[name=name]", "Testgerät");
  await page.fill("input[name=sellPrice]", "29,90");
  await page.fill("input[name=cogs]", "8");
  await page.fill("input[name=shippingCost]", "3,50");
  await page.getByRole("button", { name: "Produkt anlegen" }).click();
  await page.waitForURL(/\/shop\/[0-9a-f-]{36}/);
  const productUrl = page.url();
  ok("Produkt mit vier Angaben angelegt");

  await page.selectOption("select[name=supplierId]", { label: "Lieferant A" });
  await page.getByRole("button", { name: "Zuordnen" }).click();
  await page.getByText("Lieferant zugeordnet.").waitFor();
  const orderForm = page.locator("form").filter({ has: page.locator("input[name=externalId]") });
  for (const no of ["#1001", "#1002"]) {
    await orderForm.locator("input[name=externalId]").fill(no);
    await orderForm.locator("input[name=day]").fill(today);
    await orderForm.locator("input[name=gross]").fill("29,90");
    await orderForm.getByRole("button").click();
    await page.getByRole("cell", { name: no, exact: true }).waitFor();
  }
  ok("Zwei Bestellungen erfasst");

  await page.goto(`${BASE}/shop`);
  await page.getByRole("link", { name: "Beim Lieferanten bestellen: 2 Bestellungen" }).click();
  await page.getByText("Jetzt bestellen bei Lieferant A: 2 Bestellungen").waitFor();
  await shot(page, "17-ed-bestellungen");
  await page.getByRole("button", { name: "Text kopieren" }).first().click();
  await page.getByText("Kopiert.").waitFor();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  must(clip.includes("#1001: 1 x Testgerät") && clip.includes("2 x Testgerät"), "Sammelbestellung falsch: " + clip);
  await page.getByRole("button", { name: "alle 2 als bestellt markieren" }).click();
  await page.getByText("Jetzt bestellen bei").waitFor({ state: "detached" });
  ok("Wochenaufgabe führt zur Sammelbestellung, ein Klick erledigt beide");

  await page.goto(`${BASE}/shop/bestellungen`);
  await page.getByText("Mehrere Sendungsnummern auf einmal eintragen").click();
  await page.fill("textarea[name=lines]", "#1001 LP111DE\n#1002 LP222DE");
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.getByText("2 Sendungsnummern übernommen.").waitFor();
  ok("Zwei Sendungsnummern in einem Schritt");

  await page.goto(`${BASE}/shop/service`);
  await page.fill("input[name=subject]", "Wo ist mein Paket?");
  await page.fill("input[name=orderNo]", "1001");
  await page.getByRole("button", { name: "Anfrage speichern" }).click();
  const reply = page.getByRole("textbox", { name: "Antwort zu Wo ist mein Paket?" });
  await reply.waitFor();
  must((await reply.inputValue()).includes("LP111DE"), "Antwort ohne Sendungsnummer");
  await shot(page, "18-ed-service");
  await page.getByRole("button", { name: "Beantwortet, erledigt" }).click();
  await page.getByText("Nichts offen").waitFor();
  ok("Kundenantwort ist mit echter Sendungsnummer vorbereitet");

  await page.goto(`${BASE}/shop/finanzen`);
  const cost = page.locator("form").filter({ has: page.locator("input[name=startMonth]") });
  await cost.locator("input[name=name]").fill("Shop-System");
  await cost.locator("input[name=amount]").fill("49");
  await cost.getByRole("button").click();
  await page.getByText("monatlich ab").waitFor();
  must(/59,80\s€/.test(await page.locator("body").innerText()), "Umsatz fehlt in der Monatsrechnung");
  await shot(page, "19-ed-finanzen");
  ok("Monatsrechnung zeigt Umsatz und Kosten");

  await page.goto(`${BASE}/shop/creatives`);
  await page.fill("input[name=name]", "Video 1");
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.getByRole("button", { name: "Ändern" }).waitFor();
  await shot(page, "22-ed-creatives");
  ok("Creative gespeichert");

  await page.goto(`${BASE}/team`);
  await page.fill("input[name=email]", "partner@example.com");
  await page.locator("form").filter({ has: page.locator("input[name=email]") }).getByRole("button").click();
  await page.getByText(/\/invite\//).first().waitFor();
  const link = (await page.locator("body").innerText()).match(/\/invite\/[A-Za-z0-9_-]+/)[0];
  await visitor.goto(`${BASE}${link}`);
  await visitor.fill("input[name=name]", "Paul Partner");
  await register(visitor);
  if (await visitor.locator("input[name=terms]").count()) await visitor.check("input[name=terms]");
  await visitor.locator("form").filter({ has: visitor.locator("input[name=password]") }).getByRole("button").click();
  await visitor.waitForURL("**/shop", { timeout: 15000 });
  await visitor.getByRole("link", { name: "Testgerät", exact: true }).waitFor();
  ok("Partner tritt per Einladung bei und sieht dieselben Daten");

  await page.goto(`${BASE}/shop/verbinden`);
  await shot(page, "20-ed-verbinden");
  await page.getByRole("button", { name: "Schlüssel erzeugen" }).click();
  await page.getByText(/slt_[A-Za-z0-9_-]{20,}/).waitFor();
  const token = (await page.locator("body").innerText()).match(/slt_[A-Za-z0-9_-]+/)[0];
  const r = await fetch(`${BASE}/api/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "shop_overview", arguments: {} } }) });
  must((await r.json()).result.content[0].text.includes("Testgerät"), "Claude-Zugang liefert keine Daten");
  ok("Claude-Zugang liefert echte Shop-Daten über HTTP");

  await page.goto(`${BASE}/shop`);
  const auto = page.getByRole("button", { name: "Automatik einschalten" });
  await auto.click();
  await auto.waitFor({ state: "detached" });
  await shot(page, "16-ed-woche");
  ok("Automatik mit einem Klick eingeschaltet");

  const mobile = await browser.newContext({ viewport: { width: 375, height: 800 }, storageState: await ctx.storageState() });
  const mp = await mobile.newPage();
  mp.on("pageerror", (e) => errors.push("Handy: " + e));
  const paths = ["/shop", "/shop/bestellungen", "/shop/lieferanten", "/shop/service", "/shop/finanzen", "/shop/creatives", "/shop/start", "/shop/vorlagen", "/shop/verbinden", "/automations", "/assistant", "/team", "/settings", "/help", new URL(productUrl).pathname];
  const bad = [];
  for (const path of paths) {
    const res = await mp.goto(`${BASE}${path}`);
    const d = await mp.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      unnamed: [...document.querySelectorAll("input:not([type=hidden]),select,textarea,button")].filter((e) => !e.labels?.length && !e.getAttribute("aria-label") && !e.textContent.trim()).length,
      dash: /[—–]\s/.test(document.querySelector("main")?.innerText ?? ""),
    }));
    if (res.status() !== 200 || d.over > 1 || d.unnamed) bad.push(`${path}: Status ${res.status()}, Überbreite ${d.over}px, Felder ohne Namen ${d.unnamed}`);
    await shot(mp, `mobil${path.replace(/\//g, "-").slice(0, 24)}`);
  }
  must(bad.length === 0, "Handy-Ansicht:\n" + bad.join("\n"));
  ok(`${paths.length} Seiten auf dem Handy ohne Überbreite und mit benannten Feldern`);
  must(errors.length === 0, "Konsolenfehler:\n" + errors.join("\n"));
  ok("Keine Fehler in der Browser-Konsole");
} catch (e) {
  console.error("✗", e.message, "\nSeite:", page.url(), "\nKonsole:", errors.slice(0, 5));
  await page.screenshot({ path: `${shots ?? "."}/fehler.png`, fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); }
