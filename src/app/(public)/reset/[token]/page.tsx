import { resetPasswordAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, inputCls } from "@/components/ui";

export const metadata = { title: "Neues Passwort" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-10">
      <p className="mb-1 text-sm font-semibold tracking-tight text-brand">Soluta</p>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Neues Passwort festlegen</h1>
      <ActionForm action={resetPasswordAction} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        <Field label="Neues Passwort" hint="Mindestens 10 Zeichen."><input name="password" type="password" required minLength={10} autoComplete="new-password" className={inputCls} /></Field>
        <Field label="Wiederholen"><input name="password2" type="password" required minLength={10} autoComplete="new-password" className={inputCls} /></Field>
        <SubmitButton className="w-full">Passwort speichern</SubmitButton>
      </ActionForm>
    </main>
  );
}
