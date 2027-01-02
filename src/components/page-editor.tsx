"use client";
import { useState } from "react";
import type { Block } from "@/db/schema";
import { ActionForm, SubmitButton } from "./action-form";
import { savePageAction } from "@/app/actions";
import { BlocksView, type FormInfo } from "./blocks";
import { btn, cx, inputCls } from "./ui";

const LABEL: Record<Block["type"], string> = { hero: "Titelbereich", text: "Text", bullets: "Aufzählung", form: "Formular", cta: "Call-to-Action", faq: "Fragen & Antworten" };

export function PageEditor({ pageId, title, initial, primary, forms, defaultFormId, workspaceSlug, readOnly }: { pageId: string; title: string; initial: Block[]; primary: string; forms: FormInfo[]; defaultFormId: string; workspaceSlug: string; readOnly: boolean }) {
  const [blocks, setBlocks] = useState<Block[]>(initial);
  const [color, setColor] = useState(primary);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const set = (i: number, b: Block) => setBlocks((x) => x.map((o, j) => (j === i ? b : o)));
  const move = (i: number, d: -1 | 1) => setBlocks((x) => { const y = [...x]; const j = i + d; if (j < 0 || j >= y.length) return x; [y[i], y[j]] = [y[j], y[i]]; return y; });
  const add = (t: Block["type"]) => {
    const n: Record<Block["type"], Block> = {
      hero: { type: "hero", headline: "Neue Überschrift", subline: "", ctaLabel: "Jetzt anfragen", ctaTarget: "#anfrage" },
      text: { type: "text", title: "Titel", body: "Dein Text" },
      bullets: { type: "bullets", title: "Vorteile", items: ["Vorteil 1", "Vorteil 2", "Vorteil 3"] },
      form: { type: "form", formId: defaultFormId, title: "Anfrage" },
      cta: { type: "cta", headline: "Bereit?", ctaLabel: "Jetzt starten", ctaTarget: "#anfrage" },
      faq: { type: "faq", items: [{ q: "Frage?", a: "Antwort." }] },
    };
    setBlocks((x) => [...x, n[t]]);
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <ActionForm action={savePageAction} className="space-y-4">
        <input type="hidden" name="pageId" value={pageId} />
        <input type="hidden" name="blocks" value={JSON.stringify(blocks)} />
        <label className="block"><span className="mb-1 block text-sm font-medium">Seitentitel</span><input name="title" defaultValue={title} className={inputCls} disabled={readOnly} /></label>
        <label className="block"><span className="mb-1 block text-sm font-medium">Hauptfarbe</span><input name="primary" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-20 rounded border border-line" disabled={readOnly} /></label>
        <ol className="space-y-3">
          {blocks.map((b, i) => (
            <li key={i} className="rounded-xl border border-line bg-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-semibold">{LABEL[b.type]}</p>
                {!readOnly && <div className="flex gap-1">
                  <button type="button" onClick={() => move(i, -1)} aria-label="Nach oben" className="rounded px-2 py-1 text-sm hover:bg-stone-100">↑</button>
                  <button type="button" onClick={() => move(i, 1)} aria-label="Nach unten" className="rounded px-2 py-1 text-sm hover:bg-stone-100">↓</button>
                  <button type="button" onClick={() => setBlocks((x) => x.filter((_, j) => j !== i))} aria-label="Block entfernen" className="rounded px-2 py-1 text-sm text-danger hover:bg-danger-soft">Entfernen</button>
                </div>}
              </div>
              <div className="space-y-2">
                {b.type === "hero" && <>
                  <In label="Überschrift" v={b.headline} on={(v) => set(i, { ...b, headline: v })} /><In label="Unterzeile" v={b.subline ?? ""} on={(v) => set(i, { ...b, subline: v })} />
                  <In label="Button-Text" v={b.ctaLabel ?? ""} on={(v) => set(i, { ...b, ctaLabel: v })} />
                </>}
                {b.type === "text" && <><In label="Titel" v={b.title ?? ""} on={(v) => set(i, { ...b, title: v })} /><In label="Text" v={b.body} area on={(v) => set(i, { ...b, body: v })} /></>}
                {b.type === "bullets" && <><In label="Titel" v={b.title ?? ""} on={(v) => set(i, { ...b, title: v })} /><In label="Punkte (eine pro Zeile)" v={b.items.join("\n")} area on={(v) => set(i, { ...b, items: v.split("\n").filter((s) => s.trim()) })} /></>}
                {b.type === "cta" && <><In label="Überschrift" v={b.headline} on={(v) => set(i, { ...b, headline: v })} /><In label="Button-Text" v={b.ctaLabel} on={(v) => set(i, { ...b, ctaLabel: v })} /><In label="Ziel (z. B. #anfrage)" v={b.ctaTarget} on={(v) => set(i, { ...b, ctaTarget: v })} /></>}
                {b.type === "faq" && <In label="Fragen (Format: Frage? | Antwort, eine pro Zeile)" v={b.items.map((f) => `${f.q} | ${f.a}`).join("\n")} area on={(v) => set(i, { ...b, items: v.split("\n").filter((s) => s.includes("|")).map((s) => ({ q: s.split("|")[0].trim(), a: s.split("|").slice(1).join("|").trim() })) })} />}
                {b.type === "form" && <><In label="Titel" v={b.title ?? ""} on={(v) => set(i, { ...b, title: v })} />
                  <label className="block text-sm"><span className="mb-1 block font-medium">Formular</span><select value={b.formId} onChange={(e) => set(i, { ...b, formId: e.target.value })} className={inputCls}>{forms.map((f) => <option key={f.id} value={f.id}>{f.fields.map((x) => x.label).join(", ").slice(0, 50)}</option>)}</select></label></>}
              </div>
            </li>
          ))}
        </ol>
        {!readOnly && <div className="flex flex-wrap gap-2" role="group" aria-label="Block hinzufügen">{(Object.keys(LABEL) as Block["type"][]).map((t) => <button key={t} type="button" onClick={() => add(t)} className={cx(btn.base, btn.secondary)}>+ {LABEL[t]}</button>)}</div>}
        {!readOnly && <SubmitButton>Seite speichern</SubmitButton>}
      </ActionForm>
      <div>
        <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold">Vorschau</p>
          <div className="flex gap-1" role="group" aria-label="Vorschau-Größe">{(["desktop", "mobile"] as const).map((d) => <button key={d} type="button" onClick={() => setDevice(d)} aria-pressed={device === d} className={cx("rounded-lg px-3 py-1 text-sm", device === d ? "bg-ink text-white" : "hover:bg-stone-100")}>{d === "desktop" ? "Desktop" : "Mobil"}</button>)}</div></div>
        <div className="overflow-hidden rounded-xl border border-line bg-white"><div className={cx("mx-auto bg-white text-stone-900 transition-all", device === "mobile" ? "max-w-[390px] border-x border-line" : "")}><BlocksView blocks={blocks} forms={forms} primary={color} interactive={false} workspaceSlug={workspaceSlug} /></div></div>
      </div>
    </div>
  );
}

function In({ label, v, on, area }: { label: string; v: string; on: (v: string) => void; area?: boolean }) {
  return <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{area ? <textarea value={v} onChange={(e) => on(e.target.value)} rows={4} className={inputCls} /> : <input value={v} onChange={(e) => on(e.target.value)} className={inputCls} />}</label>;
}
