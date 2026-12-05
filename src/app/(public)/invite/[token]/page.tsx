import Link from "next/link";
import { acceptInviteAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, inputCls, Notice } from "@/components/ui";
import { getSession } from "@/lib/session";
import { invitationInfo } from "@/server/team";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await invitationInfo(token);
  const s = await getSession();
  if (!inv) return <main className="mx-auto max-w-sm px-4 py-20"><Notice tone="danger">Diese Einladung ist ungültig oder abgelaufen. Bitte frage nach einer neuen.</Notice></main>;
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, inv.email.toLowerCase())).limit(1);
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-10">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Einladung zu {inv.workspaceName}</h1>
      <p className="mb-6 text-sm text-muted">Eingeladen: {inv.email}</p>
      {s ? (
        <ActionForm action={acceptInviteAction} className="space-y-4"><input type="hidden" name="token" value={token} /><SubmitButton className="w-full">Einladung annehmen</SubmitButton></ActionForm>
      ) : existing ? (
        <Link href={`/login?next=/invite/${token}`} className="font-medium text-brand underline">Melde dich an, um die Einladung anzunehmen</Link>
      ) : (
        <ActionForm action={acceptInviteAction} className="space-y-4">
          <input type="hidden" name="token" value={token} />
          <Field label="Dein Name"><input name="name" required className={inputCls} /></Field>
          <Field label="Passwort" hint="Mindestens 10 Zeichen."><input name="password" type="password" minLength={10} required className={inputCls} /></Field>
          <SubmitButton className="w-full">Konto erstellen und beitreten</SubmitButton>
        </ActionForm>
      )}
    </main>
  );
}
