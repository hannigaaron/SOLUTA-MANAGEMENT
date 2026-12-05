"use client";
import { useState } from "react";
import { helpAction } from "@/app/actions";
import { btn, cx, inputCls, Notice } from "./ui";

export function HelpChat({ enabled }: { enabled: boolean }) {
  const [q, setQ] = useState(""); const [a, setA] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  if (!enabled) return <Notice tone="neutral">Der KI-Hilfe-Assistent ist noch nicht eingerichtet (ANTHROPIC_API_KEY fehlt). Die Kurzanleitung unten beantwortet die häufigsten Fragen.</Notice>;
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(null); setA(null); const r = await helpAction(q); setBusy(false); if (r.ok) setA(r.answer); else setErr(r.error); }} className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="hq">Deine Frage</label>
      <input id="hq" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} placeholder="z. B. Warum wurde mein Workflow nicht ausgeführt?" maxLength={500} />
      <button disabled={busy || !q.trim()} className={cx(btn.base, btn.primary)}>{busy ? "Suche Antwort …" : "Fragen"}</button>
      {err && <Notice tone="danger">{err}</Notice>}
      {a && <div className="whitespace-pre-wrap rounded-lg bg-stone-50 p-4 text-sm">{a}</div>}
    </form>
  );
}
