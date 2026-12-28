import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidatedRequirementsView } from "./ValidatedRequirementsView";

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
const qualityAnalyses = requirementRows
  .filter((requirement) => requirement.validation_status === "validated")
  .map((requirement) => ({
    requirement_id: requirement.requirement_id,
    quality: { score: 0.82, label: "good", issues: [] },
  }));
describe("ValidatedRequirementsView", () => {
  beforeEach(() => {
    mockGatewayFetch.mockReset().mockImplementation((path: string) => (
      Promise.resolve(path.includes("requirement-quality") ? qualityAnalyses : requirementRows)
    ));
  });

  it("loads requirements from the existing database API, searches fields, and links to the add page", async () => {
    render(<ValidatedRequirementsView />);

    expect(await screen.findByText("Requirement 104")).toBeInTheDocument();
    expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/story-refinement/requirements",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(await screen.findAllByText("82%")).not.toHaveLength(0);
    expect(mockGatewayFetch).toHaveBeenCalledWith(
      "api/v1/requirement-quality/analyze/batch",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(requirementRows
          .filter((requirement) => requirement.validation_status === "validated")
          .map((requirement) => ({
            requirement_id: requirement.requirement_id,
            project_id: requirement.project_id,
            text: requirement.description,
          }))),
        signal: expect.any(AbortSignal),
      }),
    );
    expect(screen.queryByRole("heading", { name: "Add a requirement" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a requirement" })).toHaveAttribute(
      "href",
      "/story-refinement/requirements/new",
    );

    fireEvent.change(screen.getByLabelText("Search requirements"), { target: { value: "00000000-0000-0000-0000-000000000129" } });
    expect(screen.getByText("Requirement 129")).toBeInTheDocument();
    expect(screen.queryByText("Requirement 104")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 requirements")).toBeInTheDocument();
  });

  it("paginates database records and opens validated requirements directly in the workflow", async () => {
    render(<ValidatedRequirementsView />);

    expect(await screen.findByText("Requirement 104")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–5 of 8 requirements")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open workflow for Requirement 104" })).toHaveAttribute(
      "href",
      "/story-refinement/ai-workflow?requirementId=00000000-0000-0000-0000-000000000104",
    );

    fireEvent.change(screen.getByLabelText("Validation status"), { target: { value: "draft" } });
    expect(screen.getByText("Requirement 117")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Select 00000000-0000-0000-0000-000000000117/ })).toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 requirements")).toBeInTheDocument();
  });

  it("updates and validates selected draft requirements", async () => {
    mockGatewayFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path.endsWith("/00000000-0000-0000-0000-000000000117") && init?.method === "PATCH") {
        return Promise.resolve({ ...requirementRows[1], title: "Edited requirement" });
      }
      if (path.endsWith("/00000000-0000-0000-0000-000000000117/validation")) {
        return Promise.resolve({ ...requirementRows[1], title: "Edited requirement", validation_status: "validated" });
      }
      return Promise.resolve(requirementRows);
    });

    render(<ValidatedRequirementsView />);
    await screen.findByText("Requirement 104");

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
