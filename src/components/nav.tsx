"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cx } from "./ui";

export type NavItem = { href: string; label: string; icon: string; badge?: number };

export function Nav({ items, bottom, variant, brand = "Soluta" }: { items: NavItem[]; bottom: NavItem[]; variant: "desktop" | "mobile"; brand?: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // Nur der genaueste Menüpunkt ist aktiv, sonst leuchten "/shop" und "/shop/finanzen" zugleich
  const active = [...items, ...bottom].map((i) => i.href).filter((h) => path === h || path.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];
  const isActive = (h: string) => h === active;
  const link = (i: NavItem) => (
    <Link key={i.href} href={i.href} onClick={() => setOpen(false)} aria-current={isActive(i.href) ? "page" : undefined}
      className={cx("flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors", isActive(i.href) ? "bg-brand-soft font-medium text-brand" : "text-stone-600 hover:bg-stone-100 hover:text-ink")}>
      <span aria-hidden className="w-5 text-center text-base leading-none">{i.icon}</span>
      <span className="flex-1">{i.label}</span>
      {!!i.badge && <span className="rounded-full bg-brand px-1.5 text-xs font-medium text-white">{i.badge}</span>}
    </Link>
  );
  const list = (
    <nav className="flex flex-col gap-0.5" aria-label="Hauptnavigation">
      {items.map(link)}
      <div className="my-2 border-t border-line" />
      {bottom.map(link)}
    </nav>
  );
  if (variant === "desktop") return <div className="hidden w-60 shrink-0 border-r border-line bg-surface px-3 py-4 lg:block">{list}</div>;
  return (
    <>
      <div className="lg:hidden">
        <button onClick={() => setOpen(true)} aria-label="Menü öffnen" aria-expanded={open} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">☰ Menü</button>
        {open && (
          <div className="fixed inset-0 z-40 flex" role="dialog" aria-modal="true" aria-label="Menü">
            <div className="w-72 max-w-[85%] overflow-y-auto bg-surface p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between"><span className="font-semibold">{brand}</span><button onClick={() => setOpen(false)} aria-label="Menü schließen" className="rounded-lg px-2 py-1 text-muted hover:bg-stone-100">✕</button></div>
              {list}
            </div>
            <button className="flex-1 bg-black/30" aria-label="Menü schließen" onClick={() => setOpen(false)} />
          </div>
        )}
      </div>
    </>
  );
}
