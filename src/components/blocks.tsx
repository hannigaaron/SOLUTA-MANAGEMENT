import type { Block, FormField } from "@/db/schema";
import { PublicForm } from "./public-form";

export type FormInfo = { id: string; fields: FormField[]; consentText: string; requireConsent: boolean; successMessage: string; successPageSlug: string | null };

/** Rendert Seitenblöcke. Wird für Vorschau und öffentliche Seite genutzt. interactive=false: Formular nur als Vorschau. */
export function BlocksView({ blocks, forms, primary, interactive, workspaceSlug }: { blocks: Block[]; forms: FormInfo[]; primary: string; interactive: boolean; workspaceSlug: string }) {
  return (
    <div style={{ ["--p" as string]: primary }}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "hero":
            return (
              <section key={i} className="px-6 py-16 text-center" style={{ background: `color-mix(in srgb, ${primary} 8%, white)` }}>
                <h1 className="mx-auto max-w-3xl text-3xl font-bold tracking-tight sm:text-4xl">{b.headline}</h1>
                {b.subline && <p className="mx-auto mt-4 max-w-2xl text-lg text-stone-600">{b.subline}</p>}
                {b.ctaLabel && <a href={b.ctaTarget || "#anfrage"} className="mt-8 inline-block rounded-lg px-6 py-3 font-medium text-white" style={{ background: primary }}>{b.ctaLabel}</a>}
              </section>
            );
          case "text":
            return <section key={i} className="mx-auto max-w-2xl px-6 py-10">{b.title && <h2 className="mb-3 text-2xl font-semibold">{b.title}</h2>}<p className="whitespace-pre-line text-stone-700">{b.body}</p></section>;
          case "bullets":
            return (
              <section key={i} className="mx-auto max-w-2xl px-6 py-10">
                {b.title && <h2 className="mb-4 text-2xl font-semibold">{b.title}</h2>}
                <ul className="space-y-3">{b.items.map((it, j) => <li key={j} className="flex gap-3"><span aria-hidden className="mt-0.5 font-bold" style={{ color: primary }}>✓</span><span>{it}</span></li>)}</ul>
              </section>
            );
          case "faq":
            return (
              <section key={i} className="mx-auto max-w-2xl px-6 py-10">
                <h2 className="mb-4 text-2xl font-semibold">Häufige Fragen</h2>
                <div className="space-y-4">{b.items.map((it, j) => <div key={j}><p className="font-medium">{it.q}</p><p className="mt-1 text-stone-600">{it.a}</p></div>)}</div>
              </section>
            );
          case "cta":
            return <section key={i} className="px-6 py-12 text-center" style={{ background: `color-mix(in srgb, ${primary} 8%, white)` }}><h2 className="text-2xl font-semibold">{b.headline}</h2><a href={b.ctaTarget} className="mt-5 inline-block rounded-lg px-6 py-3 font-medium text-white" style={{ background: primary }}>{b.ctaLabel}</a></section>;
          case "form": {
            const f = forms.find((x) => x.id === b.formId);
            return (
              <section key={i} id="anfrage" className="mx-auto max-w-lg px-6 py-12">
                {b.title && <h2 className="mb-4 text-2xl font-semibold">{b.title}</h2>}
                {f ? <PublicForm form={f} primary={primary} interactive={interactive} workspaceSlug={workspaceSlug} /> : <p className="text-sm text-stone-500">Formular nicht gefunden.</p>}
              </section>
            );
          }
        }
      })}
    </div>
  );
}
