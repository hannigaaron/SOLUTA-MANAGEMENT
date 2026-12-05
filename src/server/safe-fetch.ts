import dns from "node:dns/promises";
import net from "node:net";

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const l = ip.toLowerCase();
  return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.");
}

/** Ausgehende Webhooks: nur http(s), keine privaten/internen Adressen (SSRF-Schutz), Zeitlimit, begrenzte Antwortgröße. */
export async function safeFetch(urlStr: string, init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}) {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    throw new Error("Ungültige URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Nur http und https sind erlaubt.");
  if (process.env.ALLOW_PRIVATE_WEBHOOKS !== "true") {
    const addrs = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true });
    if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) throw new Error("Interne oder private Adressen sind für Webhooks nicht erlaubt.");
  }
  const res = await fetch(url, {
    method: init.method ?? "POST",
    headers: { "content-type": "application/json", "user-agent": "Soluta-Webhook/1.0", ...init.headers },
    body: init.body,
    redirect: "manual",
    signal: AbortSignal.timeout(init.timeoutMs ?? 10_000),
  });
  const text = (await res.text()).slice(0, 2000);
  return { status: res.status, ok: res.ok, text };
}
