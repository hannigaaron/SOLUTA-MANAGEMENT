import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicPage } from "@/server/funnels";
import { BlocksView } from "@/components/blocks";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ ws: string; slug: string }> }): Promise<Metadata> {
  const { ws, slug } = await params;
  const p = await getPublicPage(ws, slug, false);
  return { title: p?.page.title ?? "Seite" , robots: { index: true } };
}

export default async function PublicPage({ params }: { params: Promise<{ ws: string; slug: string }> }) {
  const { ws, slug } = await params;
  const p = await getPublicPage(ws, slug);
  if (!p) notFound();
  return (
    <main className="bg-white text-stone-900">
      <BlocksView blocks={p.page.blocks} forms={p.forms} primary={p.page.theme.primary} interactive workspaceSlug={ws} />
      <footer className="px-6 py-8 text-center text-xs text-stone-500">{p.workspace.name}</footer>
    </main>
  );
}
