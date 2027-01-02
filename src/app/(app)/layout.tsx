import Link from "next/link";
import { eq, and, isNull, sql } from "drizzle-orm";
import { requireCtx } from "@/lib/session";
import { Nav, type NavItem } from "@/components/nav";
import { logoutAction, switchWorkspaceAction, markNotificationsReadAction } from "@/app/actions";
import { db, schema } from "@/db";
import { getPlan } from "@/lib/plans";
import { isShopEdition, brandName, homePath } from "@/lib/edition";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, workspaces, active, ctx } = await requireCtx();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, ctx.organizationId)).limit(1);
  const plan = getPlan(org.plan);
  const [{ n: pending }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.outboundMessages).where(and(eq(schema.outboundMessages.workspaceId, ctx.workspaceId), eq(schema.outboundMessages.status, "draft")));
  const [{ n: pendingActions }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.pendingActions).where(and(eq(schema.pendingActions.workspaceId, ctx.workspaceId), eq(schema.pendingActions.status, "pending")));
  const [{ n: unread }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.notifications).where(and(eq(schema.notifications.workspaceId, ctx.workspaceId), eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));

  const simple = isShopEdition() || String((active.profile as Record<string, unknown> | null)?.shopMode ?? "") === "1";
  const fullItems: NavItem[] = [
    { href: "/dashboard", label: "Dashboard", icon: "◧" },
    { href: "/assistant", label: "KI-Assistent", icon: "✦" },
    { href: "/marketing", label: "Marketing", icon: "✎" },
    { href: "/shop", label: "Produkt-Tests", icon: "◈" },
    { href: "/funnels", label: "Funnels", icon: "⏷" },
    { href: "/crm", label: "CRM", icon: "☰" },
    { href: "/automations", label: "Automationen", icon: "⚙" },
    ...(plan.features.agents ? [{ href: "/agents", label: "KI-Agenten", icon: "◉" }] : []),
    { href: "/products", label: "Produkte", icon: "▤" },
    { href: "/analytics", label: "Analytics", icon: "▥" },
    { href: "/inbox", label: "Freigaben", icon: "✓", badge: pending + pendingActions },
  ];
  const simpleItems: NavItem[] = [
    { href: "/shop", label: "Diese Woche", icon: "◈" },
    { href: "/shop/bestellungen", label: "Bestellungen", icon: "▣" },
    { href: "/shop/lieferanten", label: "Lieferanten", icon: "⛟" },
    { href: "/shop/service", label: "Kundenservice", icon: "✉" },
    { href: "/shop/finanzen", label: "Finanzen", icon: "€" },
    { href: "/shop/creatives", label: "Creatives", icon: "▶" },
    { href: "/shop/start", label: "Start-Anleitung", icon: "✓" },
    { href: "/shop/verbinden", label: "Verbinden", icon: "⇄" },
    { href: "/automations", label: "Automatik", icon: "⚙" },
    { href: "/assistant", label: "KI-Assistent", icon: "✦" },
  ];
  const fullBottom: NavItem[] = [
    ...(plan.features.agency ? [{ href: "/agency", label: "Agentur", icon: "▦" }] : []),
    { href: "/team", label: workspaces.length > 1 || plan.features.agency ? "Team & Agentur" : "Team", icon: "☺" },
    { href: "/domains", label: "Domains", icon: "◎" },
    { href: "/integrations", label: "Integrationen", icon: "⇄" },
    { href: "/settings", label: "Einstellungen", icon: "⚑" },
    { href: "/help", label: "Hilfe", icon: "?" },
  ];

  const items = simple ? simpleItems : fullItems;
  const bottom: NavItem[] = simple ? [{ href: "/team", label: "Team", icon: "☺" }, { href: "/settings", label: "Einstellungen", icon: "⚑" }, { href: "/help", label: "Hilfe", icon: "?" }] : fullBottom;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur">
        <Nav items={items} bottom={bottom} variant="mobile" brand={brandName()} />
        <Link href={simple ? "/shop" : "/dashboard"} className="hidden font-semibold tracking-tight text-brand lg:block">{brandName()}</Link>
        <div className="flex-1" />
        {workspaces.length > 1 && (
          <form action={switchWorkspaceAction} className="flex items-center gap-1">
            <label className="sr-only" htmlFor="ws">Unternehmen wechseln</label>
            <select id="ws" name="workspaceId" defaultValue={active.id} className="max-w-[10rem] rounded-lg border border-line bg-surface px-2 py-1.5 text-sm">
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <button className="rounded-lg border border-line px-2.5 py-1.5 text-sm hover:bg-stone-50">Wechseln</button>
          </form>
        )}
        {workspaces.length === 1 && <span className="hidden text-sm text-muted sm:block">{active.name}</span>}
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg px-2 py-1.5 text-sm hover:bg-stone-100" aria-label="Benachrichtigungen">
            🔔{unread > 0 && <span className="rounded-full bg-brand px-1.5 text-xs text-white">{unread}</span>}
          </summary>
          <Notifications />
        </details>
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-lg px-2 py-1.5 text-sm hover:bg-stone-100">{user.name.split(" ")[0]} ▾</summary>
          <div className="absolute right-0 mt-1 w-56 rounded-xl border border-line bg-surface p-2 shadow-lg">
            <p className="truncate px-2 py-1 text-xs text-muted">{user.email}</p>
            <Link href="/settings" className="block rounded-lg px-2 py-1.5 text-sm hover:bg-stone-100">Einstellungen</Link>
            <form action={logoutAction}><button className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-100">Abmelden</button></form>
          </div>
        </details>
      </header>
      {Boolean((active.profile as { demo?: boolean } | null)?.demo) && <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900">DEMO-MODUS: Alle Personen und Daten in diesem Unternehmen sind erfunden.</div>}
      <div className="flex flex-1">
        <Nav items={items} bottom={bottom} variant="desktop" />
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8"><div className="mx-auto max-w-6xl">{children}</div></main>
      </div>
    </div>
  );
}

async function Notifications() {
  const { ctx } = await requireCtx();
  const rows = await db.select().from(schema.notifications).where(and(eq(schema.notifications.workspaceId, ctx.workspaceId), eq(schema.notifications.userId, ctx.userId!))).orderBy(sql`created_at desc`).limit(8);
  return (
    <div className="absolute right-0 mt-1 w-80 max-w-[90vw] rounded-xl border border-line bg-surface p-2 shadow-lg">
      {rows.length === 0 && <p className="px-2 py-3 text-sm text-muted">Keine Benachrichtigungen.</p>}
      {rows.map((n) => (
        <Link key={n.id} href={n.href ?? "/dashboard"} className="block rounded-lg px-2 py-2 hover:bg-stone-50">
          <p className={n.readAt ? "text-sm" : "text-sm font-medium"}>{n.title}</p>
          {n.body && <p className="line-clamp-2 text-xs text-muted">{n.body}</p>}
        </Link>
      ))}
      {rows.length > 0 && <form action={markNotificationsReadAction}><button className="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-xs text-muted hover:bg-stone-100">Alle als gelesen markieren</button></form>}
    </div>
  );
}

