import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidatedRequirementsView } from "./ValidatedRequirementsView";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

const mockGatewayFetch = vi.fn();
vi.mock("@/shared/api/gateway", () => ({
  describeError: (error: unknown) => error instanceof Error ? error.message : "Request failed",
  gatewayFetch: (...args: unknown[]) => mockGatewayFetch(...args),
}));

const projectId = "00000000-0000-0000-0000-000000000001";
const requirementRows = [
  "104", "117", "129", "132", "141", "155", "161", "173",
].map((suffix, index) => ({
  requirement_id: `00000000-0000-0000-0000-000000000${suffix}`,
  project_id: projectId,
  title: `Requirement ${suffix}`,
  description: `A student can use feature ${suffix}.`,
  priority: "medium" as const,
  validation_status: index === 1 ? "draft" as const : "validated" as const,
  created_at: `2026-09-${String(28 - index).padStart(2, "0")}T00:00:00Z`,
  updated_at: `2026-09-${String(28 - index).padStart(2, "0")}T00:00:00Z`,
}));
const projectRows = [{ project_id: projectId, project_name: "Tutoring" }];

describe("ValidatedRequirementsView", () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockGatewayFetch.mockReset().mockImplementation((path: string) => {
      if (path === "api/v1/story-refinement/requirements/projects") return Promise.resolve(projectRows);
      return Promise.resolve(requirementRows);
    });
  });

  it("loads requirements and projects from the existing database API and searches fields", async () => {
    render(<ValidatedRequirementsView />);

    expect(await screen.findByText("Requirement 104")).toBeInTheDocument();
    expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements/projects",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    fireEvent.change(screen.getByLabelText("Search requirements"), { target: { value: "00000000-0000-0000-0000-000000000129" } });
    expect(screen.getByText("Requirement 129")).toBeInTheDocument();
    expect(screen.queryByText("Requirement 104")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 requirements")).toBeInTheDocument();
  });

  it("paginates database records and only starts generation for validated requirements", async () => {
    render(<ValidatedRequirementsView />);

    expect(await screen.findByText("Requirement 104")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–5 of 8 requirements")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Select 00000000-0000-0000-0000-000000000104/ }));
    fireEvent.click(screen.getByRole("button", { name: "Generate User Stories" }));
    expect(mockPush).toHaveBeenCalledWith(
      "/story-refinement/ai-workflow?requirementId=00000000-0000-0000-0000-000000000104",
    );

    fireEvent.change(screen.getByLabelText("Validation status"), { target: { value: "draft" } });
    expect(screen.getByText("Requirement 117")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate User Stories" })).toBeDisabled();
    expect(screen.getByText("Showing 1–1 of 1 requirements")).toBeInTheDocument();
  });

  it("creates a draft, updates it, then validates it through the API", async () => {
    const created = {
      requirement_id: "00000000-0000-0000-0000-000000000199",
      project_id: projectId,
      title: "New requirement",
      description: "A student can book a session.",
      priority: "high" as const,
      validation_status: "draft" as const,
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    };
    mockGatewayFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "api/v1/story-refinement/requirements/projects") return Promise.resolve(projectRows);
      if (path === "api/v1/story-refinement/requirements" && init?.method === "POST") {
        return Promise.resolve(created);
      }
      if (path.endsWith(`/${created.requirement_id}`) && init?.method === "PATCH") {
        const updated = { ...created, title: "Edited requirement" };
        return Promise.resolve(updated);
      }
      if (path.endsWith(`/${created.requirement_id}/validation`)) {
        const updated = { ...created, title: "Edited requirement", validation_status: "validated" as const };
        return Promise.resolve(updated);
      }
      return Promise.resolve(requirementRows);
    });

    render(<ValidatedRequirementsView />);
    await screen.findByText("Requirement 104");

    fireEvent.change(screen.getByLabelText("Title", { selector: "input" }), { target: { value: created.title } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: created.description } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));

    await waitFor(() => expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements",
      expect.objectContaining({ method: "POST" }),
    ));
    fireEvent.change(screen.getByLabelText("Validation status"), { target: { value: "draft" } });
    fireEvent.click(screen.getByRole("radio", { name: /Select 00000000-0000-0000-0000-000000000117/ }));
    fireEvent.change(screen.getByLabelText("Title", { selector: "#edit-requirement-title" }), {
      target: { value: "Edited requirement" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements/00000000-0000-0000-0000-000000000117",
      expect.objectContaining({ method: "PATCH" }),
    ));
    fireEvent.click(screen.getByRole("button", { name: "Validate and approve" }));
    await waitFor(() => expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements/00000000-0000-0000-0000-000000000117/validation",
      expect.objectContaining({ method: "PATCH" }),
    ));
  });
});
