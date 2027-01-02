/** Kleiner CSV-Leser für Exporte aus Shop- und Werbesystemen. Erkennt Trennzeichen und Anführungszeichen. */

export function detectDelimiter(firstLine: string): string {
  const counts = [";", "\t", ","].map((d) => [d, firstLine.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!clean) return [];
  const delim = detectDelimiter(clean.split("\n")[0]);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some((x) => x !== ""));
}

/** "1.234,56", "12,5", "12.50", "€ 9,99", "EUR 10" werden zu Cent. Gibt null zurück, wenn keine Zahl erkennbar ist. */
export function parseMoneyToCents(raw: string): number | null {
  let s = raw.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (lastComma >= 0) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** "2026-12-30", "2026-12-30 14:22:10 +0100", "30.12.2026", "30/12/2026" werden zu "YYYY-MM-DD". */
export function parseDay(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return valid(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})/);
  if (m) return valid(m[3], m[2].padStart(2, "0"), m[1].padStart(2, "0"));
  return null;
}
function valid(y: string, mo: string, d: string): string | null {
  const dt = new Date(`${y}-${mo}-${d}T00:00:00Z`);
  return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() + 1 === Number(mo) && dt.getUTCDate() === Number(d) ? `${y}-${mo}-${d}` : null;
}

/** Findet die Spalte, deren Kopfzeile mit einem der Namen beginnt (ohne Groß- und Kleinschreibung). */
export function findCol(header: string[], names: string[]): number {
  const h = header.map((x) => x.toLowerCase().trim());
  for (const n of names) {
    const i = h.findIndex((x) => x === n);
    if (i >= 0) return i;
  }
  for (const n of names) {
    const i = h.findIndex((x) => x.startsWith(n));
    if (i >= 0) return i;
  }
  return -1;
}
