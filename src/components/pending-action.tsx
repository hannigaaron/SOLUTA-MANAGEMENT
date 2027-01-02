"use client";
import { useState } from "react";
import { decideActionAction } from "@/app/actions";
import { btn, cx, Notice } from "./ui";

export function PendingActionCard({ id, summary, tool, canDecide }: { id: string; summary: string; tool: string; canDecide: boolean }) {
  const [state, setState] = useState<string | null>(null);
  async function decide(approve: boolean) {
    setState("…");
    const r = await decideActionAction({ pendingId: id, approve });
    setState(r.ok ? (r.status === "executed" ? "Ausgeführt" : r.status === "rejected" ? "Abgelehnt" : "Fehlgeschlagen. Details im Audit-Protokoll.") : r.error);
  }
  return (
    <div className="rounded-xl border border-warn/30 bg-warn-soft p-4">
      <p className="text-sm font-medium text-warn">{summary}</p><p className="text-xs text-warn/80">Werkzeug: {tool}</p>
      {state ? <div className="mt-2"><Notice tone="neutral">{state}</Notice></div> : canDecide ? <div className="mt-3 flex gap-2"><button onClick={() => decide(true)} className={cx(btn.base, btn.primary)}>Bestätigen</button><button onClick={() => decide(false)} className={cx(btn.base, btn.secondary)}>Ablehnen</button></div> : <p className="mt-2 text-xs">Dir fehlt die Berechtigung zum Entscheiden.</p>}
    </div>
  );
}
