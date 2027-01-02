import Link from "next/link";
import { forgotPasswordAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, inputCls } from "@/components/ui";

export const metadata = { title: "Passwort vergessen" };

export default function ForgotPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-10">
      <p className="mb-1 text-sm font-semibold tracking-tight text-brand">Soluta</p>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Passwort zurücksetzen</h1>
      <p className="mb-6 text-sm text-muted">Du erhältst einen Link per E-Mail. Er ist 60 Minuten gültig.</p>
      <ActionForm action={forgotPasswordAction} className="space-y-4">
        <Field label="E-Mail"><input name="email" type="email" required autoComplete="email" className={inputCls} /></Field>
        <SubmitButton className="w-full">Link anfordern</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-sm text-muted"><Link href="/login" className="font-medium text-brand underline">Zurück zur Anmeldung</Link></p>
    </main>
  );
}
