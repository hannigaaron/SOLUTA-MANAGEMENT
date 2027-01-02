"use client";
import { useState } from "react";
import { btn, cx } from "./ui";

/** Textfeld zum Anpassen mit Kopierknopf. Kopiert den aktuellen Inhalt, auch nach Änderungen. */
export function CopyText({ text, label, rows = 6 }: { text: string; label: string; rows?: number }) {
  const [value, setValue] = useState(text);
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  const open = value.match(/\[[^\]]+\]/g) ?? [];
  return (
    <div>
      <textarea value={value} onChange={(e) => { setValue(e.target.value); setState("idle"); }} rows={rows} aria-label={label} className="w-full rounded-lg border border-line bg-stone-50 p-3 text-sm" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={async () => { try { await navigator.clipboard.writeText(value); setState("ok"); } catch { setState("fail"); } }}>Text kopieren</button>
        <span aria-live="polite" className="text-xs text-muted">{state === "ok" ? "Kopiert." : state === "fail" ? "Kopieren ging nicht. Markiere den Text und kopiere ihn von Hand." : open.length ? `Noch ergänzen: ${[...new Set(open)].join(", ")}` : ""}</span>
      </div>
    </div>
  );
}
