// End-to-End-Test gegen einen laufenden Server (BASE_URL). Läuft im echten Browser.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE_URL || "http://localhost:3100";
const shots = process.env.SHOTS_DIR;
const stamp = Date.now();
const email = `e2e${stamp}@example.com`;
let step = 0;
const ok = (m) => console.log(`✓ ${++step}. ${m}`);
const fail = (m) => { console.error(`✗ ${m}`); process.exitCode = 1; throw new Error(m); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }); };

try {
  // 1 Registrierung
  await page.goto(`${BASE}/register`);
  await page.fill('input[name=name]', "Erika E2E");
  await page.fill('input[name=workspaceName]', `E2E Studio ${stamp}`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', "e2e-passwort-123");
  await page.check('input[name=terms]');
  await page.click('button[type=submit]');
  await page.waitForURL("**/onboarding**");
  ok("Registrierung und Weiterleitung ins Onboarding");

  // 2 Onboarding
  await page.fill('textarea[name=offer]', "Online-Coaching für Unternehmer");
  await page.fill('textarea[name=audience]', "Unternehmer ab 35");
  await page.click('button[type=submit]');
  await page.waitForURL("**step=2**");
  await shot("onboarding-2");
  await page.getByRole("link", { name: "Weiter" }).click();
  await page.waitForURL("**step=3**");
  await page.getByRole("button", { name: "Als Entwurf anlegen" }).first().click();
  await page.waitForURL("**created=**");
  ok("Onboarding: erste Automatisierung als Entwurf angelegt");
  await page.getByRole("button", { name: "Zum Dashboard" }).click();
  await page.waitForURL("**/dashboard");
  await shot("dashboard-empty");
  ok("Dashboard erreichbar nach Onboarding");

  // 3 Funnel
  await page.goto(`${BASE}/funnels`);
  await page.fill('input[name=name]', "Erstgespräch");
  await page.fill('input[name=offer]', "Kostenloses Erstgespräch für mehr Energie");
  await page.fill('input[name=audience]', "Unternehmer");
  await page.fill('textarea[name=benefits]', "Persönliche Analyse\nKlarer Plan\nKeine Verpflichtung");
  await page.getByRole("button", { name: "Funnel anlegen" }).click();
  await page.waitForURL("**/funnels/pages/**");
  await shot("page-editor");
  ok("Funnel mit Landingpage und Formular erstellt");
  const landingUrl = page.url();
  await page.getByRole("button", { name: "Veröffentlichen" }).click();
  await page.getByText("Live", { exact: true }).first().waitFor();
  ok("Landingpage veröffentlicht");

  // 4 Automatisierung aktivieren
  await page.goto(`${BASE}/automations`);
  await page.getByRole("link", { name: /Neuer Lead/ }).first().click();
  await page.getByRole("button", { name: "Aktivieren" }).click();
  await page.getByText("Aktiv", { exact: true }).first().waitFor();
  ok("Automatisierung aktiviert");

  // 5 Anonymer Besucher füllt das Formular aus
  const slugMatch = await page.evaluate(async (u) => u, landingUrl);
  await page.goto(`${BASE}/funnels`);
  const publicHref = await page.locator("span.truncate", { hasText: "/p/" }).first().innerText();
  const path = publicHref.split(" · ")[0].replace(/^https?:\/\/[^/]+/, "");
  const visitor = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const vp = await visitor.newPage();
  await vp.goto(`${BASE}${path}`);
  await vp.waitForSelector('input[name=email]');
  await vp.screenshot({ path: shots ? `${shots}/public-mobile.png` : undefined, fullPage: true }).catch(() => {});
  await vp.fill('input[name=name]', "Max Interessent");
  await vp.fill('input[name=email]', `max${stamp}@example.com`);
  await vp.fill('input[name=phone]', "0170 1234567");
  await vp.fill('textarea[name=message]', "Ich möchte in den nächsten Monaten fitter werden und suche Unterstützung.");
  await vp.click('button[type=submit]'); // ohne Einwilligung: Browser-Validierung blockt
  await vp.check('input[name=consent]');
  await vp.click('button[type=submit]');
  await vp.waitForURL("**-danke**", { timeout: 15000 });
  await vp.getByText("Danke für deine Anfrage").waitFor();
  ok("Besucher sendet Formular ab und sieht die Dankesseite");
  await visitor.close();

  // 6 Lead im CRM, Automation lief (Worker im Server-Prozess)
  await page.goto(`${BASE}/crm`);
  await page.getByRole("link", { name: "Max Interessent" }).first().waitFor();
  ok("Lead erscheint im CRM");
  await page.getByRole("link", { name: "Max Interessent" }).first().click();
  await page.waitForURL(/\/crm\/[^/?]+$/);
  let done = false;
  for (let i = 0; i < 20 && !done; i++) {
    await page.reload();
    done = (await page.getByText(/Bewertet: heiß/).count()) > 0;
    if (!done) await page.waitForTimeout(1500);
  }
  if (!done) { await shot("lead-debug"); fail("Automatisierung hat den Lead nicht bewertet (Worker?)"); }
  await shot("lead-detail");
  ok("Automatisierung lief: Lead bewertet, Aufgabe und Entwurf angelegt");

  await page.getByText("Max Interessent kontaktieren", { exact: true }).waitFor();
  await page.getByText("Marketing-Einwilligung", { exact: true }).waitFor();

  // Trockenlauf braucht mindestens einen Lead, darum erst jetzt
  await page.goto(`${BASE}/automations`);
  await page.getByRole("link", { name: /Neuer Lead/ }).first().click();
  await page.getByRole("button", { name: "Testen (Trockenlauf)" }).click();
  await page.waitForURL("**/automations/runs/**");
  ok("Trockenlauf gestartet");

  // 7 Protokoll
  await page.goto(`${BASE}/automations`);
  await page.getByText("Erfolgreich").first().waitFor();
  await page.getByText("Erfolgreich").first().click();
  await page.getByText("Ablaufprotokoll").waitFor();
  await shot("run-log");
  ok("Ablaufprotokoll zeigt den erfolgreichen Lauf");

  // 8 Freigaben
  await page.goto(`${BASE}/inbox`);
  await page.getByText("Kein E-Mail-Versand eingerichtet").first().waitFor();
  await page.getByRole("button", { name: "Freigeben und senden" }).click();
  await page.getByText(/nicht gesendet/).first().waitFor();
  await shot("inbox");
  ok("Freigabe ohne SMTP: ehrliche Meldung, nichts wird vorgetäuscht");

  // 9 Dashboard zeigt echte Zahlen
  await page.goto(`${BASE}/dashboard`);
  await page.getByText("Neue Leads", { exact: true }).waitFor();
  await shot("dashboard");
  const leadsStat = await page.locator("text=Neue Leads").locator("xpath=following-sibling::p[1]").innerText();
  if (leadsStat.trim() !== "1") fail(`Dashboard zeigt ${leadsStat} Leads statt 1`);
  ok("Dashboard zeigt echte Kennzahlen (1 Lead)");

  // 10 Assistent ohne KI-Schlüssel: ehrlicher Hinweis
  await page.goto(`${BASE}/assistant`);
  await page.getByText(/ANTHROPIC_API_KEY fehlt|Kontingent/).first().waitFor();
  await shot("assistant");
  ok("KI-Assistent zeigt ehrlich, dass die KI nicht eingerichtet ist");

  // 11 Seiten laden ohne Fehler
  for (const p of ["/crm", "/marketing", "/products", "/analytics", "/team", "/integrations", "/settings", "/help"]) {
    const r = await page.goto(`${BASE}${p}`);
    if (!r || r.status() >= 400) fail(`${p} lieferte ${r?.status()}`);
  }
  ok("Alle Hauptseiten laden");

  // 12 Abmelden und Zugriffsschutz
  await page.goto(`${BASE}/settings`);
  await page.getByRole("button", { name: /Anna|Erika/ }).first().click().catch(() => {});
  await ctx.clearCookies();
  await page.goto(`${BASE}/crm`);
  await page.waitForURL("**/login");
  ok("Ohne Sitzung wird auf die Anmeldung umgeleitet");
} catch (e) {
  await shot("fehler");
  console.error(e);
  process.exitCode = 1;
} finally {
  const relevant = consoleErrors.filter((t) => !/Failed to load resource.*(400|429)/.test(t));
  if (relevant.length) { console.error("Konsolenfehler:", relevant); process.exitCode = 1; }
  await browser.close();
}
