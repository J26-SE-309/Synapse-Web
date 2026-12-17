"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { describeError } from "@/shared/api/gateway";
import { useResetPassword } from "@/shared/auth/api";
import { SynapseMark } from "@/shared/illustrations";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { Spinner } from "@/shared/ui/spinner";

// The gateway's limits (gateway/app/api/v1/accounts.py, NewPassword).
const schema = z
  .object({
    password: z.string().min(8, "Use at least 8 characters.").max(200),
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, { path: ["confirm"], message: "The passwords don't match." });

/** The token of the emailed link, from after '#' (that part never reaches a server, so it stays out of logs). */
export function tokenFromLink(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return token && token.length >= 20 ? token : null;
}

function subscribeToHash(changed: () => void): () => void {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

/**
 * Choosing a new password from the emailed reset link (/reset-password#token=...). Shown instead of the platform,
 * signed in or not; on success the account is signed in and every older session of it ends.
 */
export function ResetPasswordScreen() {
  const router = useRouter();
  const reset = useResetPassword();
  // undefined on the server (it never sees the '#' part), then the link's token, or null without one
  const token = useSyncExternalStore(subscribeToHash, () => tokenFromLink(window.location.hash), () => undefined);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { password: "", confirm: "" },
    mode: "onTouched",
  });
  const { errors, isSubmitting } = form.formState;

  async function submit(values: z.infer<typeof schema>) {
    if (!token) return;
    try {
      await reset.mutateAsync({ token, password: values.password });
      router.replace("/"); // replaces this history entry: the used token leaves the address bar and the history
    } catch {
      // shown below
    }
  }

  function askAgain() {
    router.replace("/");
  }

  return (
    <main className="app-canvas flex min-h-svh items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <SynapseMark className="mx-auto size-10" />
          <CardTitle>
            <h1 className="text-xl">Choose a new password</h1>
          </CardTitle>
          <CardDescription>Your other sessions are signed out once it&apos;s changed.</CardDescription>
        </CardHeader>
        <CardContent>
          {token === null ? (
            <div className="space-y-5">
              <Alert variant="destructive">
                <AlertDescription>
                  This link is incomplete. Open it again from the email, or ask for a new one.
                </AlertDescription>
              </Alert>
              <Button className="w-full" variant="outline" onClick={askAgain}>
                Back to sign in
              </Button>
            </div>
          ) : (
            <form noValidate onSubmit={form.handleSubmit(submit)} className="space-y-5">
              <FieldGroup>
                <Field data-invalid={!!errors.password}>
                  <FieldLabel htmlFor="reset-password">New password</FieldLabel>
                  <Input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    aria-invalid={!!errors.password}
                    {...form.register("password")}
                  />
                  <FieldDescription>At least 8 characters.</FieldDescription>
                  <FieldError errors={[errors.password]} />
                </Field>
                <Field data-invalid={!!errors.confirm}>
                  <FieldLabel htmlFor="reset-confirm">New password again</FieldLabel>
                  <Input
                    id="reset-confirm"
                    type="password"
                    autoComplete="new-password"
                    aria-invalid={!!errors.confirm}
                    {...form.register("confirm")}
                  />
                  <FieldError errors={[errors.confirm]} />
                </Field>
              </FieldGroup>
              {reset.isError ? (
                <Alert variant="destructive">
                  <AlertDescription>{describeError(reset.error)}</AlertDescription>
                </Alert>
              ) : null}
              <Button type="submit" className="w-full" disabled={isSubmitting || token === undefined}>
                {isSubmitting ? <Spinner aria-hidden /> : null}
                Set the new password
              </Button>
              {reset.isError ? (
                <Button type="button" variant="link" className="h-auto w-full p-0" onClick={askAgain}>
                  Ask for a new link
                </Button>
              ) : null}
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
