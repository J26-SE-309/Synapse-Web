"use client";

import { useQueryClient } from "@tanstack/react-query";
import { RotateCwIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { describeError, GatewayError, SIGNED_OUT_EVENT } from "@/shared/api/gateway";
import { sessionKey, useSession } from "@/shared/auth/api";
import { ResetPasswordScreen } from "@/shared/auth/ResetPasswordScreen";
import { SignInScreen } from "@/shared/auth/SignInScreen";

/** Where the emailed reset link points (gateway/app/api/v1/accounts.py). */
export const RESET_PATH = "/reset-password";
import { Button } from "@/shared/ui/button";
import { Spinner } from "@/shared/ui/spinner";

/**
 * The platform for a signed-in account, the sign-in screen for anyone else (NFR5). A session that ends while the
 * app is open (any 401 from the gateway) brings the sign-in screen back.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const queryClient = useQueryClient();
  const pathname = usePathname();

  useEffect(() => {
    const ended = () => {
      if (queryClient.getQueryData(sessionKey)) void queryClient.invalidateQueries({ queryKey: sessionKey });
    };
    window.addEventListener(SIGNED_OUT_EVENT, ended);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, ended);
  }, [queryClient]);

  // the emailed reset link works signed in or not
  if (pathname === RESET_PATH) return <ResetPasswordScreen />;
  if (session.isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center" role="status" aria-label="Checking your session">
        <Spinner aria-hidden className="size-6 text-muted-foreground" />
      </div>
    );
  }
  if (session.isError) {
    if (session.error instanceof GatewayError && session.error.status === 401) return <SignInScreen />;
    return (
      <main className="flex min-h-svh flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-xl font-semibold">Synapse can&apos;t be reached</h1>
        <p className="max-w-md text-sm text-muted-foreground">{describeError(session.error)}</p>
        <Button variant="outline" onClick={() => session.refetch()}>
          <RotateCwIcon aria-hidden /> Try again
        </Button>
      </main>
    );
  }
  return children;
}
