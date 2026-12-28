import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NewRequirementView } from "./NewRequirementView";

const mocks = vi.hoisted(() => ({ push: vi.fn(), fetch: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/shared/api/gateway", () => ({
  describeError: (error: unknown) => error instanceof Error ? error.message : "Request failed",
  gatewayFetch: (...args: unknown[]) => mocks.fetch(...args),
}));

describe("NewRequirementView", () => {
  beforeEach(() => {
    mocks.push.mockReset();
    mocks.fetch.mockReset().mockResolvedValue([{
      project_id: "project-1",
      project_name: "Library",
    }]);
  });

  it("creates a draft and returns to the requirements list", async () => {
    mocks.fetch.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve({ requirement_id: "requirement-1" });
      }
      return Promise.resolve([{ project_id: "project-1", project_name: "Library" }]);
    });

    render(<NewRequirementView />);
    await screen.findByRole("option", { name: "Library" });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Find books" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Members can search for available books." } });
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "high" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));

    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          project_id: "project-1",
          title: "Find books",
          description: "Members can search for available books.",
          priority: "high",
        }),
      }),
    ));
    expect(mocks.push).toHaveBeenCalledWith("/story-refinement/requirements?requirementId=requirement-1");
  });
});
