"use client";
import { useRef, useState, useEffect } from "react";
import { chatAction, decideActionAction } from "@/app/actions";
import { btn, cx, inputCls } from "./ui";

type Action = { tool: string; summary: string; status: "done" | "pending_approval" | "error"; pendingId?: string; error?: string };
type Msg = { role: "user" | "assistant"; text: string; actions?: Action[] };

export function Chat({ initial, conversationId: initialConv, agentId, suggestions, disabledReason }: { initial: Msg[]; conversationId: string | null; agentId?: string; suggestions: string[]; disabledReason?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [conv, setConv] = useState<string | null>(initialConv);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decided, setDecided] = useState<Record<string, string>>({});
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy]);

  async function send(t: string) {
    if (!t.trim() || busy) return;
    setError(null); setBusy(true); setText("");
    setMsgs((m) => [...m, { role: "user", text: t }]);
    const r = await chatAction({ text: t, conversationId: conv, agentId });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setConv(r.conversationId);
    setMsgs((m) => [...m, { role: "assistant", text: r.reply, actions: r.actions }]);
  }

  async function decide(pendingId: string, approve: boolean) {
    setDecided((d) => ({ ...d, [pendingId]: "…" }));
    const r = await decideActionAction({ pendingId, approve });
    setDecided((d) => ({ ...d, [pendingId]: r.ok ? (r.status === "executed" ? "Ausgeführt" : r.status === "rejected" ? "Abgelehnt" : "Fehlgeschlagen") : r.error }));
  }

  return (
    <div className="flex h-[calc(100vh-14rem)] min-h-[420px] flex-col rounded-xl border border-line bg-surface">
      <div className="flex-1 space-y-4 overflow-y-auto p-4" role="log" aria-live="polite" aria-label="Gespräch">
        {msgs.length === 0 && (
          <div className="mx-auto max-w-md pt-6 text-center">
            <p className="font-medium">Wobei kann ich dir helfen?</p>
            <p className="mt-1 text-sm text-muted">Ich lese deine echten Daten und bereite Dinge für dich vor. Alles mit Folgen bestätigst du selbst.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">{suggestions.map((s) => <button key={s} onClick={() => send(s)} disabled={!!disabledReason} className={cx(btn.base, btn.secondary, "text-left")}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cx("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm", m.role === "user" ? "bg-brand text-white" : "bg-stone-100")}>
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
              {m.actions && m.actions.length > 0 && (
                <ul className="mt-2 space-y-2 border-t border-black/10 pt-2 text-xs">
                  {m.actions.map((a, j) => (
                    <li key={j}>
                      {a.status === "done" && <span>✓ {a.summary}</span>}
                      {a.status === "error" && <span className="text-danger">✕ {a.summary}: {a.error}</span>}
                      {a.status === "pending_approval" && a.pendingId && (
                        <div className="rounded-lg border border-warn/30 bg-warn-soft p-2 text-warn">
                          <p className="font-medium">Wartet auf deine Bestätigung</p><p>{a.summary}</p>
                          {decided[a.pendingId] ? <p className="mt-1 font-medium">{decided[a.pendingId]}</p> : (
                            <div className="mt-2 flex gap-2"><button onClick={() => decide(a.pendingId!, true)} className={cx(btn.base, btn.primary, "min-h-8 px-3 py-1")}>Bestätigen</button><button onClick={() => decide(a.pendingId!, false)} className={cx(btn.base, btn.secondary, "min-h-8 px-3 py-1")}>Ablehnen</button></div>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="flex justify-start"><div className="rounded-2xl bg-stone-100 px-4 py-2.5 text-sm text-muted">Denkt nach und prüft deine Daten …</div></div>}
        <div ref={end} />
      </div>
      {error && <p role="alert" className="mx-4 mb-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {disabledReason && <p className="mx-4 mb-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{disabledReason}</p>}
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex gap-2 border-t border-line p-3">
        <label className="sr-only" htmlFor="chat-input">Nachricht</label>
        <textarea id="chat-input" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} rows={1} maxLength={4000} placeholder="Schreibe deine Aufgabe …" className={cx(inputCls, "resize-none")} disabled={!!disabledReason || busy} />
        <button type="submit" disabled={busy || !text.trim() || !!disabledReason} className={cx(btn.base, btn.primary)}>Senden</button>
      </form>
    </div>
  );
}
