"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { gatewayFetch } from "@/shared/api/gateway";

/** The signed-in account (gateway/app/api/v1/accounts.py). */
export interface Account {
  id: number;
  email: string;
  name: string;
  /** Sees every project. */
  is_admin: boolean;
}

export interface Member {
  user_id: number;
  email: string;
  name: string;
  role: "owner" | "member";
  added_at: string;
}

export const sessionKey = ["session"] as const;
const membersKey = (projectId: string) => ["members", projectId] as const;
const json = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: () => gatewayFetch<Account>("api/v1/auth/me"),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** After signing in, everything is read again as the new account sees it. */
function useSignedIn() {
  const queryClient = useQueryClient();
  return (account: Account) => {
    queryClient.setQueryData(sessionKey, account);
    void queryClient.resetQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
  };
}

export function useSignIn() {
  const signedIn = useSignedIn();
  return useMutation({
    mutationFn: (credentials: { email: string; password: string }) => gatewayFetch<Account>("api/v1/auth/login", json(credentials)),
    onSuccess: signedIn,
  });
}

export function useRegister() {
  const signedIn = useSignedIn();
  return useMutation({
    mutationFn: (registration: { email: string; name: string; password: string }) =>
      gatewayFetch<Account>("api/v1/auth/register", json(registration)),
    onSuccess: signedIn,
  });
}

/** Ask for a password reset link by email; the gateway answers the same whether or not the account exists. */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (request: { email: string }) => gatewayFetch<{ detail: string }>("api/v1/auth/forgot", json(request)),
  });
}

/** Choose a new password with the emailed link's token; signs in (every older session of the account ends). */
export function useResetPassword() {
  const signedIn = useSignedIn();
  return useMutation({
    mutationFn: (request: { token: string; password: string }) => gatewayFetch<Account>("api/v1/auth/reset", json(request)),
    onSuccess: signedIn,
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => gatewayFetch<void>("api/v1/auth/logout", { method: "POST" }),
    // every query starts again: the session's answers 401, so the sign-in screen comes back
    onSettled: () => queryClient.resetQueries(),
  });
}

export function useMembers(projectId: string, enabled = true) {
  return useQuery({
    queryKey: membersKey(projectId),
    queryFn: () => gatewayFetch<Member[]>(`api/v1/projects/${encodeURIComponent(projectId)}/members`),
    enabled,
  });
}

export function useAddMember(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (member: { email: string; role: Member["role"] }) =>
      gatewayFetch<Member[]>(`api/v1/projects/${encodeURIComponent(projectId)}/members`, json(member)),
    onSuccess: (members) => queryClient.setQueryData(membersKey(projectId), members),
  });
}

export function useRemoveMember(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) =>
      gatewayFetch<Member[]>(`api/v1/projects/${encodeURIComponent(projectId)}/members/${userId}`, { method: "DELETE" }),
    onSuccess: (members) => queryClient.setQueryData(membersKey(projectId), members),
  });
}
