"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { GatewayError } from "@/shared/api/gateway";
import { Toaster } from "@/shared/ui/sonner";
import { TooltipProvider } from "@/shared/ui/tooltip";

/** A 401 means the session has ended (AuthGate brings the sign-in screen back): asking again cannot change it. */
export function retryUnlessSignedOut(failures: number, error: unknown): boolean {
  return !(error instanceof GatewayError && error.status === 401) && failures < 3;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: retryUnlessSignedOut } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        {children}
        <Toaster position="bottom-right" closeButton />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
