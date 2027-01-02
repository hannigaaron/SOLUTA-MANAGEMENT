import { homePath, brandName } from "@/lib/edition";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, inputCls } from "@/components/ui";
import { registrationOpen } from "@/server/accounts";
import { getUser } from "@/lib/session";

export const metadata = { title: "Anmelden" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  if (await getUser()) redirect(homePath());
  const { next, reset } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-10">
      <p className="mb-1 text-sm font-semibold tracking-tight text-brand">{brandName()}</p>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Willkommen zurück</h1>
      {reset && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Passwort geändert. Du kannst dich jetzt anmelden.</p>}
      <ActionForm action={loginAction} className="space-y-4">
        <input type="hidden" name="next" value={next ?? ""} />
        <Field label="E-Mail"><input name="email" type="email" required autoComplete="email" className={inputCls} /></Field>
        <Field label="Passwort"><input name="password" type="password" required autoComplete="current-password" className={inputCls} /></Field>
        <SubmitButton className="w-full">Anmelden</SubmitButton>
      </ActionForm>
      <p className="mt-4 text-sm"><Link href="/forgot" className="text-brand underline">Passwort vergessen?</Link></p>
      {(await registrationOpen()) && <p className="mt-4 text-sm text-muted">Noch kein Konto? <Link href="/register" className="font-medium text-brand underline">Jetzt starten</Link></p>}
      <p className="mt-8 flex gap-4 text-xs text-muted"><Link href="/legal/impressum" className="underline">Impressum</Link><Link href="/legal/datenschutz" className="underline">Datenschutz</Link></p>
    </main>
  );
}
