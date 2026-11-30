"use client";

import { LogOutIcon } from "lucide-react";

import { useSession, useSignOut } from "@/shared/auth/api";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase();
}

/** Who is signed in, and signing out (NFR5). */
export function UserMenu() {
  const session = useSession();
  const signOut = useSignOut();
  const account = session.data;
  if (!account) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={`Account: ${account.name}`}>
          <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
            {initials(account.name)}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="space-y-0.5 font-normal">
          <span className="block truncate font-medium">{account.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{account.email}</span>
          {account.is_admin ? (
            <Badge variant="secondary" className="mt-1">
              Administrator
            </Badge>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut.mutate()}>
          <LogOutIcon aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
