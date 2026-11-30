import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Member } from "@/shared/auth/api";
import { MembersDialog } from "@/shared/auth/MembersDialog";
import type { Project } from "@/shared/projects/api";
import { accessibilityProblems } from "@/test/axe";

const PROJECT: Project = { id: "TUTOR", key: "TUT", name: "Tutoring app", description: "", data_source: "platform", created_at: "2026-09-10T09:00:00Z" };
const OWNER = { id: 1, email: "nikeshala@example.org", name: "Nikeshala", is_admin: false };
const MEMBER = { id: 2, email: "ama@example.org", name: "Ama", is_admin: false };

function gateway(me: typeof OWNER) {
  let members: Member[] = [
    { user_id: 1, email: OWNER.email, name: OWNER.name, role: "owner", added_at: "2026-11-29T09:00:00Z" },
    { user_id: 2, email: MEMBER.email, name: MEMBER.name, role: "member", added_at: "2026-11-29T09:05:00Z" },
  ];
  const posted: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      const method = init?.method ?? "GET";
      if (url.endsWith("/auth/me")) return json(me);
      if (url.endsWith("/projects/TUTOR/members") && method === "GET") return json(members);
      if (url.endsWith("/projects/TUTOR/members") && method === "POST") {
        const body = JSON.parse(init!.body as string);
        posted.push(body);
        members = [...members, { user_id: 3, email: body.email, name: "Sathmi", role: body.role, added_at: "2026-11-29T10:00:00Z" }];
        return json(members, 201);
      }
      if (url.endsWith("/projects/TUTOR/members/2") && method === "DELETE") {
        members = members.filter((member) => member.user_id !== 2);
        return json(members);
      }
      return json({ detail: "Not Found" }, 404);
    }),
  );
  return posted;
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MembersDialog project={PROJECT} open onOpenChange={() => undefined} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a project's members (NFR5)", () => {
  it("lets an owner add someone by email and remove a member", async () => {
    const posted = gateway(OWNER);
    renderDialog();
    const user = userEvent.setup();

    const list = await screen.findByRole("list", { name: "Members" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(await accessibilityProblems(document.body)).toEqual([]);

    await user.type(screen.getByLabelText("Add someone by email"), "sathmi@example.org");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(posted).toEqual([{ email: "sathmi@example.org", role: "member" }]));
    expect(await within(list).findByText("sathmi@example.org")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove Ama" }));
    await waitFor(() => expect(within(list).queryByText("ama@example.org")).toBeNull());
  });

  it("only shows the members to someone who does not own the project", async () => {
    gateway(MEMBER);
    renderDialog();
    expect(await screen.findByText("Only the project's owners change who is in it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Add someone by email")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});
