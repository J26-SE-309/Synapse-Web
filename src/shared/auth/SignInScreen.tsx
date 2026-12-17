"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { describeError } from "@/shared/api/gateway";
import { useForgotPassword, useRegister, useSignIn } from "@/shared/auth/api";
import { SynapseMark } from "@/shared/illustrations";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { Spinner } from "@/shared/ui/spinner";

// The gateway's limits (gateway/app/api/v1/accounts.py).
const email = z.string().trim().max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter an email address, such as name@example.org.");
const registerSchema = z.object({
  email,
  name: z.string().trim().min(1, "Enter your name.").max(80),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});
const signInSchema = registerSchema.extend({ name: z.string(), password: z.string().min(1, "Enter your password.").max(200) });

type Values = z.infer<typeof registerSchema>;
type Mode = "sign-in" | "create" | "forgot";

function AccountForm({ creating, onForgot }: { creating: boolean; onForgot: () => void }) {
  const signIn = useSignIn();
  const register = useRegister();
  const action = creating ? register : signIn;
  const form = useForm<Values>({
    resolver: zodResolver(creating ? registerSchema : signInSchema),
    defaultValues: { email: "", name: "", password: "" },
    mode: "onTouched",
  });
  const { errors, isSubmitting } = form.formState;

  async function submit(values: Values) {
    try {
      if (creating) await register.mutateAsync(values);
      else await signIn.mutateAsync({ email: values.email, password: values.password });
    } catch {
      // shown below
    }
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(submit)} className="space-y-5">
      <FieldGroup>
        {creating ? (
          <Field data-invalid={!!errors.name}>
            <FieldLabel htmlFor="account-name">Name</FieldLabel>
            <Input id="account-name" autoComplete="name" aria-invalid={!!errors.name} {...form.register("name")} />
            <FieldError errors={[errors.name]} />
          </Field>
        ) : null}
        <Field data-invalid={!!errors.email}>
          <FieldLabel htmlFor="account-email">Email</FieldLabel>
          <Input id="account-email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
          <FieldError errors={[errors.email]} />
        </Field>
        <Field data-invalid={!!errors.password}>
          <div className="flex items-baseline justify-between gap-2">
            <FieldLabel htmlFor="account-password">Password</FieldLabel>
            {creating ? null : (
              <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={onForgot}>
                Forgot password?
              </Button>
            )}
          </div>
          <Input
            id="account-password"
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            aria-invalid={!!errors.password}
            {...form.register("password")}
          />
          {creating ? <FieldDescription>At least 8 characters.</FieldDescription> : null}
          <FieldError errors={[errors.password]} />
        </Field>
      </FieldGroup>
      {action.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{describeError(action.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Spinner aria-hidden /> : null}
        {creating ? "Create account" : "Sign in"}
      </Button>
    </form>
  );
}

const forgotSchema = z.object({ email });

/** Asking for a reset link: the same answer whether or not the account exists (the gateway says so too). */
function ForgotForm() {
  const forgot = useForgotPassword();
  const form = useForm<{ email: string }>({ resolver: zodResolver(forgotSchema), defaultValues: { email: "" }, mode: "onTouched" });
  const { errors, isSubmitting } = form.formState;

  if (forgot.isSuccess) {
    return (
      <Alert role="status">
        <AlertTitle>Check your email</AlertTitle>
        <AlertDescription>
          {forgot.data.detail} It works once, for a short time. Nothing there? Check your spam folder, or ask again in a minute.
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(async (values) => {
        try {
          await forgot.mutateAsync(values);
        } catch {
          // shown below
        }
      })}
      className="space-y-5"
    >
      <Field data-invalid={!!errors.email}>
        <FieldLabel htmlFor="forgot-email">Email</FieldLabel>
        <Input id="forgot-email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
        <FieldDescription>We&apos;ll email you a link to choose a new password.</FieldDescription>
        <FieldError errors={[errors.email]} />
      </Field>
      {forgot.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{describeError(forgot.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Spinner aria-hidden /> : null}
        Email me a link
      </Button>
    </form>
  );
}

const HEADINGS: Record<Mode, { title: string; description: string }> = {
  "sign-in": { title: "Sign in to Synapse", description: "Agile requirements, traceability and planning." },
  create: { title: "Create your account", description: "You will see the projects you create or are added to." },
  forgot: { title: "Reset your password", description: "Enter the email of your account." },
};

/**
 * Signing in, creating an account, or asking for a password reset link (NFR5). Shown instead of the platform while nobody is signed in; the first
 * account becomes the administrator, who sees every project.
 */
export function SignInScreen() {
  const [mode, setMode] = useState<Mode>("sign-in");
  const heading = HEADINGS[mode];

  return (
    <main className="app-canvas flex min-h-svh items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <SynapseMark className="mx-auto size-10" />
          <CardTitle>
            <h1 className="text-xl">{heading.title}</h1>
          </CardTitle>
          <CardDescription>{heading.description}</CardDescription>
        </CardHeader>
        <CardContent>
          {/* a new form for each mode, with that mode's checks */}
          {mode === "forgot" ? (
            <ForgotForm />
          ) : (
            <AccountForm key={mode} creating={mode === "create"} onForgot={() => setMode("forgot")} />
          )}
          <p className="mt-5 text-center text-sm text-muted-foreground">
            {mode === "create" ? "Already have an account?" : mode === "forgot" ? "Remembered it?" : "New to Synapse?"}{" "}
            <Button variant="link" className="h-auto p-0" onClick={() => setMode(mode === "sign-in" ? "create" : "sign-in")}>
              {mode === "sign-in" ? "Create an account" : "Sign in"}
            </Button>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
