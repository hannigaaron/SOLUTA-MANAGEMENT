import { homePath } from "@/lib/edition";
import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, inputCls } from "@/components/ui";
import { getUser } from "@/lib/session";

export const metadata = { title: "Konto erstellen" };

export default async function RegisterPage() {
  if (await getUser()) redirect(homePath());
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-10">
      <p className="mb-1 text-sm font-semibold tracking-tight text-brand">Soluta</p>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Dein Business an einem Ort</h1>
      <p className="mb-6 text-sm text-muted">In wenigen Minuten eingerichtet. Du startest im Starter-Tarif.</p>
      <ActionForm action={registerAction} className="space-y-4">
        <Field label="Dein Name"><input name="name" required autoComplete="name" className={inputCls} /></Field>
        <Field label="Name deines Unternehmens"><input name="workspaceName" required className={inputCls} /></Field>
        <Field label="E-Mail"><input name="email" type="email" required autoComplete="email" className={inputCls} /></Field>
        <Field label="Passwort" hint="Mindestens 10 Zeichen."><input name="password" type="password" required minLength={10} autoComplete="new-password" className={inputCls} /></Field>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="terms" className="mt-1" required /><span>Ich akzeptiere die <Link href="/legal/nutzungsbedingungen" target="_blank" className="underline">Nutzungsbedingungen</Link> und habe die <Link href="/legal/datenschutz" target="_blank" className="underline">Datenschutzhinweise</Link> gelesen.</span></label>
        <SubmitButton className="w-full">Konto erstellen</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-sm text-muted">Schon registriert? <Link href="/login" className="font-medium text-brand underline">Anmelden</Link></p>
    </main>
  );
}
