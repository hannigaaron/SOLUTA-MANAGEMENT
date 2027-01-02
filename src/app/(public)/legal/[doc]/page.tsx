import Link from "next/link";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

const DOCS = {
  impressum: "Impressum",
  datenschutz: "Datenschutzhinweise",
  nutzungsbedingungen: "Nutzungsbedingungen",
} as const;
type Doc = keyof typeof DOCS;

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  return { title: DOCS[doc as Doc] ?? "Rechtliches" };
}

function operator() {
  const e = process.env;
  return {
    name: e.LEGAL_NAME,
    representative: e.LEGAL_REPRESENTATIVE,
    address: e.LEGAL_ADDRESS,
    email: e.LEGAL_EMAIL,
    phone: e.LEGAL_PHONE,
    register: e.LEGAL_REGISTER,
    vat: e.LEGAL_VAT_ID,
  };
}

function Missing() {
  return <span className="rounded bg-amber-100 px-1 text-amber-900">[noch nicht eingetragen]</span>;
}

function Draft() {
  return (
    <p className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      Vorlage. Dieser Text ist ein Entwurf und keine Rechtsberatung. Lass ihn vor der Veröffentlichung von einer Anwältin oder einem Anwalt prüfen und passe ihn an dein Angebot an.
    </p>
  );
}

function Impressum() {
  const o = operator();
  const rows: [string, string | undefined][] = [
    ["Anbieter", o.name],
    ["Vertreten durch", o.representative],
    ["Anschrift", o.address],
    ["E-Mail", o.email],
    ["Telefon", o.phone],
    ["Registereintrag", o.register],
    ["Umsatzsteuer-ID", o.vat],
  ];
  const incomplete = !o.name || !o.address || !o.email;
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Impressum</h1>
      <p className="mb-4 text-sm text-muted">Angaben nach § 5 DDG.</p>
      {incomplete && (
        <p className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Die Betreiberangaben fehlen. Setze die Umgebungsvariablen LEGAL_NAME, LEGAL_ADDRESS und LEGAL_EMAIL (siehe ENVIRONMENT.md). Ohne vollständiges Impressum darfst du die Plattform nicht öffentlich betreiben.
        </p>
      )}
      <dl className="space-y-3 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 sm:grid-cols-[11rem_1fr]">
            <dt className="font-medium">{k}</dt>
            <dd className="whitespace-pre-line text-muted">{v || (k === "Anbieter" || k === "Anschrift" || k === "E-Mail" ? <Missing /> : "–")}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Datenschutz() {
  const o = operator();
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Datenschutzhinweise</h1>
      <Draft />
      <div className="space-y-6 text-sm leading-relaxed">
        <section>
          <h2 className="mb-1 text-base font-semibold">1. Verantwortlicher</h2>
          <p className="text-muted">
            {o.name || <Missing />}, {o.address || <Missing />}. Kontakt: {o.email || <Missing />}
          </p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">2. Welche Daten wir verarbeiten</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>Konto: Name, E-Mail-Adresse, Passwort (nur als Hash gespeichert), Mitgliedschaften und Rollen.</li>
            <li>Sitzung: Ein technisch notwendiges Cookie hält dich angemeldet. Es enthält nur einen zufälligen Wert.</li>
            <li>Inhalte, die du in der Plattform anlegst: Kontakte und Leads, Notizen, Aufgaben, Seiten, Formulare, E-Mail-Entwürfe, Contentpläne.</li>
            <li>Protokolle: Aktionen im Workspace (Audit-Log), Einwilligungsnachweise, Verbrauch der KI-Funktionen.</li>
            <li>Server-Logdaten: IP-Adresse und Zeitpunkt von Anfragen, zur Sicherheit und zum Schutz vor Missbrauch (Rate-Limit).</li>
          </ul>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">3. Zwecke und Rechtsgrundlagen</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>Bereitstellung der Plattform und Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li>Sicherheit, Missbrauchsabwehr und Fehleranalyse (Art. 6 Abs. 1 lit. f DSGVO).</li>
            <li>Gesetzliche Aufbewahrungspflichten, zum Beispiel für Rechnungen (Art. 6 Abs. 1 lit. c DSGVO).</li>
            <li>Marketing-E-Mails nur mit dokumentierter Einwilligung (Art. 6 Abs. 1 lit. a DSGVO). Du kannst sie jederzeit widerrufen.</li>
          </ul>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">4. Empfänger und Dienstleister</h2>
          <p className="mb-2 text-muted">Wir setzen folgende Dienstleister ein. Streiche, was du nicht nutzt, und ergänze Hosting und Mailanbieter mit Namen und Sitz.</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>Hosting und Datenbank: <Missing /></li>
            <li>E-Mail-Versand (SMTP): <Missing /></li>
            <li>KI-Funktionen: Anthropic, PBC (USA). Texte, die du an die KI-Funktionen sendest, werden zur Beantwortung dort verarbeitet. Es ist ein Auftragsverarbeitungsvertrag mit Standardvertragsklauseln abzuschließen.</li>
            <li>Zahlungsabwicklung: Stripe (nur wenn du kostenpflichtige Tarife buchst).</li>
          </ul>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">5. Speicherdauer</h2>
          <p className="text-muted">Wir speichern Daten, solange dein Konto besteht. Nach Löschung des Workspace entfernen wir die Inhalte, soweit keine gesetzliche Aufbewahrungspflicht besteht. Sitzungen laufen automatisch ab.</p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">6. Deine Rechte</h2>
          <p className="text-muted">Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch. Einwilligungen kannst du jederzeit widerrufen. Du kannst dich bei der zuständigen Datenschutzaufsichtsbehörde beschweren. Einen Export deiner Daten findest du in den Einstellungen.</p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">7. Wenn du selbst Daten deiner Kunden verarbeitest</h2>
          <p className="text-muted">Gibst du Kontakte, Leads oder Formulardaten in die Plattform ein, bist du dafür verantwortlich und wir sind dein Auftragsverarbeiter. Dafür brauchst du einen Vertrag zur Auftragsverarbeitung mit uns und eigene Datenschutzhinweise auf deinen Seiten und Formularen.</p>
        </section>
      </div>
    </>
  );
}

function Nutzung() {
  const o = operator();
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Nutzungsbedingungen</h1>
      <Draft />
      <div className="space-y-6 text-sm leading-relaxed">
        <section>
          <h2 className="mb-1 text-base font-semibold">1. Geltungsbereich</h2>
          <p className="text-muted">Diese Bedingungen gelten für die Nutzung der Plattform von {o.name || <Missing />} durch Unternehmen und Selbstständige.</p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">2. Konto und Zugang</h2>
          <p className="text-muted">Du bist für die Sicherheit deiner Zugangsdaten verantwortlich. Gib sie nicht weiter. Lege für Mitarbeitende eigene Zugänge an.</p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">3. Deine Inhalte und deine Verantwortung</h2>
          <p className="text-muted">Du bleibst Inhaber deiner Daten. Du stellst sicher, dass du Kontakte rechtmäßig erfasst, nur mit Einwilligung bewirbst und deine Seiten ein eigenes Impressum und eigene Datenschutzhinweise haben. Von der KI erzeugte Texte sind Entwürfe. Du prüfst sie vor der Veröffentlichung.</p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">4. Verbotene Nutzung</h2>
          <p className="text-muted">Nicht erlaubt sind Spam, rechtswidrige Inhalte, Angriffe auf die Plattform und das Umgehen von Limits oder Rechten.</p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">5. Tarife, Preise, Kündigung</h2>
          <p className="text-muted">Es gelten die zum Buchungszeitpunkt angezeigten Tarife und Limits. Laufzeit, Zahlungsbedingungen und Kündigungsfristen: <Missing /></p>
        </section>
        <section>
          <h2 className="mb-1 text-base font-semibold">6. Verfügbarkeit und Haftung</h2>
          <p className="text-muted">Verfügbarkeit, Haftungsbeschränkung und Gewährleistung: <Missing /></p>
        </section>
      </div>
    </>
  );
}

export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  if (!(doc in DOCS)) notFound();
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="mb-6 text-sm font-semibold tracking-tight text-brand">
        <Link href="/login">Soluta</Link>
      </p>
      {doc === "impressum" && <Impressum />}
      {doc === "datenschutz" && <Datenschutz />}
      {doc === "nutzungsbedingungen" && <Nutzung />}
      <nav className="mt-10 flex gap-4 border-t border-line pt-4 text-sm text-muted">
        {(Object.keys(DOCS) as Doc[]).map((d) => (
          <Link key={d} href={`/legal/${d}`} className="underline">{DOCS[d]}</Link>
        ))}
      </nav>
    </main>
  );
}
