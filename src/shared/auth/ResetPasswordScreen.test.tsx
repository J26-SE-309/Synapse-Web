import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sessionKey } from "@/shared/auth/api";
import { AuthGate } from "@/shared/auth/AuthGate";
import { tokenFromLink } from "@/shared/auth/ResetPasswordScreen";
import { accessibilityProblems } from "@/test/axe";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/reset-password",
  useRouter: () => ({ replace: navigation.replace, push: vi.fn() }),
}));

const TOKEN = "k3J9-reset-token-from-the-email_0123456789";
const ACCOUNT = { id: 2, email: "ama@example.org", name: "Ama Liyanage", is_admin: false };

/** The gateway: the link's token works once; nobody is signed in before. */
function gateway() {
  let used = false;
  const requests: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) : null;
      requests.push({ url, body });
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      if (url.endsWith("/auth/me")) return json({ detail: "Sign in first" }, 401);
      if (url.endsWith("/auth/reset")) {
        if (used || body.token !== TOKEN) {
          return json({ detail: "This link has expired or has already been used. Ask for a new one." }, 400);
        }
        used = true;
        return json(ACCOUNT);
      }
      return json({ detail: "Not Found" }, 404);
    }),
  );
  return requests;
}

function renderAt(hash: string) {
  window.history.replaceState(null, "", `/reset-password${hash}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <p>The platform</p>
      </AuthGate>
    </QueryClientProvider>,
  );
  return { client, ...view };
}

afterEach(() => {
  vi.unstubAllGlobals();
  navigation.replace.mockReset();
  window.history.replaceState(null, "", "/");
});

describe("resetting a forgotten password (NFR5)", () => {
  it("sets the new password from the emailed link and signs in", async () => {
    const requests = gateway();
    const { client, container } = renderAt(`#token=${TOKEN}`);
    const user = userEvent.setup();

    expect(await screen.findByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    expect(screen.queryByText("The platform")).toBeNull(); // shown instead of the platform, signed in or not
    expect(await accessibilityProblems(container)).toEqual([]);

    await user.type(screen.getByLabelText("New password"), "a new password");
    await user.type(screen.getByLabelText("New password again"), "a different one");
    await user.click(screen.getByRole("button", { name: "Set the new password" }));
    expect(await screen.findByText("The passwords don't match.")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("New password again"));
    await user.type(screen.getByLabelText("New password again"), "a new password");
    await user.click(screen.getByRole("button", { name: "Set the new password" }));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/"));
    expect(requests.find((request) => request.url.endsWith("/auth/reset"))?.body).toEqual({
      token: TOKEN,
      password: "a new password",
    });
    expect(client.getQueryData(sessionKey)).toEqual(ACCOUNT); // signed in, and off to the platform
  });

  it("says when the link has expired or was used, and offers a new one", async () => {
    gateway();
    renderAt("#token=an-old-token-that-was-already-used-01");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("New password"), "a new password");
    await user.type(screen.getByLabelText("New password again"), "a new password");
    await user.click(screen.getByRole("button", { name: "Set the new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This link has expired or has already been used.");
    await user.click(screen.getByRole("button", { name: "Ask for a new link" }));
    expect(navigation.replace).toHaveBeenCalledWith("/");
  });

  it("says so when the link has no token", async () => {
    gateway();
    renderAt("");
    expect(await screen.findByRole("alert")).toHaveTextContent("This link is incomplete.");
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(tokenFromLink(`#token=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromLink("#token=short")).toBeNull();
  });
});
