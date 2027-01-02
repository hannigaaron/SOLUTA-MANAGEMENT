"use client";
import { useActionState, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { btn, cx, Notice } from "./ui";
import type { ActionState } from "@/lib/action";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Formular mit Server Action, Ladezustand und verständlicher Fehler-/Erfolgsmeldung. */
export function ActionForm({ action, children, className, resetOnSuccess }: { action: Action; children: ReactNode; className?: string; resetOnSuccess?: boolean }) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  if (state?.ok && resetOnSuccess && ref.current) ref.current.reset();
  return (
    <form ref={ref} action={formAction} className={className} aria-busy={pending}>
      {children}
      <div aria-live="polite" className="mt-3 empty:hidden">
        {state?.error && <Notice tone="danger">{state.error}</Notice>}
        {state?.ok && !state.error && <Notice tone="ok">{state.ok}</Notice>}
      </div>
    </form>
  );
}

export function SubmitButton({ children, variant = "primary", className }: { children: ReactNode; variant?: "primary" | "secondary" | "danger" | "ghost"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={cx(btn.base, btn[variant], className)}>
      {pending ? "Einen Moment …" : children}
    </button>
  );
}
