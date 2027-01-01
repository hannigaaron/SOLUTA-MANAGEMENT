import type { Metadata, Viewport } from "next";
import "./globals.css";

export function generateMetadata(): Metadata {
  const brand = process.env.SOLUTA_EDITION === "shop" ? "Soluta Shop" : "Soluta";
  return { title: { default: brand, template: `%s · ${brand}` }, description: "Das Business-Betriebssystem für Selbstständige, Coaches und Agenturen." };
}
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body className="min-h-screen bg-canvas text-ink antialiased">{children}</body>
    </html>
  );
}
