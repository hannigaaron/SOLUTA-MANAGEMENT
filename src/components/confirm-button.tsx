"use client";
import { btn, cx } from "./ui";

export function ConfirmButton({ children, message, variant = "danger", className }: { children: React.ReactNode; message: string; variant?: "danger" | "secondary"; className?: string }) {
  return (
    <button type="submit" className={cx(btn.base, btn[variant], className)} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
