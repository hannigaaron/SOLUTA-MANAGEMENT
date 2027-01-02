"use client";
import { useState } from "react";
import type { FormInfo } from "./blocks";

export function PublicForm({ form, primary, interactive, workspaceSlug }: { form: FormInfo; primary: string; interactive: boolean; workspaceSlug: string }) {
  const [state, setState] = useState<{ status: "idle" | "sending" | "done" | "error"; message?: string }>({ status: "idle" });
  const field = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-base focus:outline-2 focus:outline-offset-1";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!interactive) return;
    setState({ status: "sending" });
    const fd = new FormData(e.currentTarget);
    const body = Object.fromEntries(fd.entries());
    try {
      const res = await fetch(`/api/public/forms/${form.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) return setState({ status: "error", message: json.error ?? "Das hat nicht geklappt. Bitte versuche es erneut." });
      if (json.redirect) { window.location.href = window.location.pathname.startsWith("/p/") ? `/p/${workspaceSlug}/${json.redirect}` : `/${json.redirect}`; return; }
      setState({ status: "done", message: json.message });
    } catch {
      setState({ status: "error", message: "Keine Verbindung. Bitte prüfe dein Internet und versuche es erneut." });
    }
  }

  if (state.status === "done") return <p role="status" className="rounded-lg bg-green-50 p-4 text-green-900">{state.message}</p>;
  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-busy={state.status === "sending"}>
      {form.fields.map((f) => (
        <label key={f.key} className="block">
          <span className="mb-1 block text-sm font-medium">{f.label}{f.required && " *"}</span>
          {f.type === "textarea" ? <textarea name={f.key} required={f.required} rows={4} className={field} /> : <input name={f.key} type={f.type} required={f.required} autoComplete={f.key === "email" ? "email" : f.key === "name" ? "name" : f.key === "phone" ? "tel" : "off"} className={field} />}
        </label>
      ))}
      {/* Honeypot: für Menschen unsichtbar, Bots füllen es aus */}
      <div aria-hidden className="absolute left-[-9999px] h-0 w-0 overflow-hidden"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      {form.requireConsent && (
        <label className="flex items-start gap-2 text-sm text-stone-600"><input type="checkbox" name="consent" required className="mt-1" /><span>{form.consentText}</span></label>
      )}
      {state.status === "error" && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{state.message}</p>}
      <button type="submit" disabled={state.status === "sending" || !interactive} className="w-full rounded-lg px-5 py-3 font-medium text-white disabled:opacity-60" style={{ background: primary }}>{state.status === "sending" ? "Wird gesendet …" : "Absenden"}</button>
      {!interactive && <p className="text-xs text-stone-500">Vorschau: Das Formular ist erst auf der veröffentlichten Seite aktiv.</p>}
    </form>
  );
}
