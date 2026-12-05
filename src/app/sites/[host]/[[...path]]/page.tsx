import { notFound } from "next/navigation";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { resolveDomain } from "@/server/domains";
import { getPublicPage } from "@/server/funnels";
import { BlocksView } from "@/components/blocks";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ host: string; path?: string[] }> };

async function load(p: P, countView: boolean) {
  const { host, path } = await p.params;
  const h = decodeURIComponent(host).toLowerCase();
  // Nur erreichbar, wenn die Anfrage wirklich über diese Domain kam. Verhindert Abruf über die Plattform-URL.
  const real = ((await headers()).get("host") ?? "").split(":")[0].toLowerCase();
  if (real !== h) return null;
  const d = await resolveDomain(h);
  if (!d) return null;
  const slug = path?.[0] ?? d.homePageSlug;
  if (!slug || (path && path.length > 1)) return null;
  const page = await getPublicPage(d.workspaceSlug, slug, countView);
  return page ? { page, ws: d.workspaceSlug } : null;
}

export async function generateMetadata(p: P): Promise<Metadata> {
  const r = await load(p, false);
  return { title: r?.page.page.title ?? "Seite" };
}

export default async function SitePage(p: P) {
  const r = await load(p, true);
  if (!r) notFound();
  return (
    <main className="bg-white text-stone-900">
      <BlocksView blocks={r.page.page.blocks} forms={r.page.forms} primary={r.page.page.theme.primary} interactive workspaceSlug={r.ws} />
      <footer className="px-6 py-8 text-center text-xs text-stone-500">{r.page.workspace.name}</footer>
    </main>
  );
}
