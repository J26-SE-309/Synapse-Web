import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GatewayError } from "@/shared/api/gateway";
import { AuthGate } from "@/shared/auth/AuthGate";
import { ProjectProvider } from "@/shared/projects/ProjectProvider";
import { retryUnlessSignedOut } from "@/shared/providers";
import { accessibilityProblems } from "@/test/axe";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

const ACCOUNT = { id: 2, email: "ama@example.org", name: "Ama Liyanage", is_admin: false };

/** The gateway: nobody is signed in until the right password (or a new account) arrives. */
function gateway(down = false) {
  let signedIn = false;
  const requests: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      if (down) throw new TypeError("Failed to fetch");
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      const body = init?.body ? JSON.parse(init.body as string) : {};
      if (url.endsWith("/auth/me")) return signedIn ? json(ACCOUNT) : json({ detail: "Sign in first" }, 401);
      if (url.endsWith("/auth/login")) {
        if (body.password !== "correct horse") return json({ detail: "Wrong email or password" }, 401);
        signedIn = true;
        return json(ACCOUNT);
      }
      if (url.endsWith("/auth/forgot")) {
        return json({ detail: "If an account uses that email, a link to reset its password is on its way." }, 202);
      }
      if (url.endsWith("/auth/register")) {
        signedIn = true;
        return json({ ...ACCOUNT, name: body.name }, 201);
      }
      return json({ detail: "Not Found" }, 404);
    }),
  );
  return requests;
}

function renderGate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <p>The platform</p>
      </AuthGate>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("signing in (NFR5)", () => {
  it("shows nothing of the platform until the right password is given", async () => {
    const requests = gateway();
    const { container } = renderGate();
    const user = userEvent.setup();

    expect(await screen.findByRole("heading", { name: "Sign in to Synapse" })).toBeInTheDocument();
    expect(screen.queryByText("The platform")).toBeNull();
    expect(await accessibilityProblems(container)).toEqual([]);

    await user.type(screen.getByLabelText("Email"), "ama@example.org");
    await user.type(screen.getByLabelText("Password"), "guess");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Wrong email or password")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), "correct horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("The platform")).toBeInTheDocument();
    expect(requests.every((request) => request.init?.credentials === "include")).toBe(true); // the session cookie goes along
  });

  it("creates an account, checking the password's length first", async () => {
    gateway();
    renderGate();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Create an account" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Name"), "Ama Liyanage");
    await user.type(screen.getByLabelText("Email"), "ama@example.org");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Use at least 8 characters.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Password"), " and longer");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("The platform")).toBeInTheDocument();
  });

  it("asks the gateway for nothing but the session until someone signs in, and never twice after a 401", async () => {
    const requests = gateway();
    const client = new QueryClient({ defaultOptions: { queries: { retry: retryUnlessSignedOut } } });
    render(
      <QueryClientProvider client={client}>
        <AuthGate>
          {/* as in the root layout */}
          <ProjectProvider initialProjectId="TUTOR">
            <p>The platform</p>
          </ProjectProvider>
        </AuthGate>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Sign in to Synapse" })).toBeInTheDocument();
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual(["/api/v1/auth/me"]);

    expect(retryUnlessSignedOut(0, new GatewayError(401, "Sign in first"))).toBe(false);
    expect(retryUnlessSignedOut(0, new GatewayError(503, "The service is not reachable"))).toBe(true);
    expect(retryUnlessSignedOut(3, new TypeError("Failed to fetch"))).toBe(false);
  });

  it("emails a reset link for a forgotten password, saying the same whether or not the account exists", async () => {
    const requests = gateway();
    const { container } = renderGate();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Forgot password?" }));
    expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Email me a link" }));
    expect(await screen.findByText("Enter an email address, such as name@example.org.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "ama@example.org");
    await user.click(screen.getByRole("button", { name: "Email me a link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Check your email");
    const asked = requests.find((request) => request.url.endsWith("/auth/forgot"));
    expect(JSON.parse(asked!.init!.body as string)).toEqual({ email: "ama@example.org" });
    expect(await accessibilityProblems(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("heading", { name: "Sign in to Synapse" })).toBeInTheDocument();
  });

  it("says so when the gateway cannot be reached", async () => {
    gateway(true);
    renderGate();
    expect(await screen.findByRole("heading", { name: "Synapse can't be reached" })).toBeInTheDocument();
  });
});
