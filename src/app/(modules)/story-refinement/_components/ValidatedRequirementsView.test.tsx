import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidatedRequirementsView } from "./ValidatedRequirementsView";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

describe("ValidatedRequirementsView", () => {
  beforeEach(() => mockPush.mockClear());

  it("searches validated requirement IDs and text", () => {
    render(<ValidatedRequirementsView />);

    fireEvent.change(screen.getByLabelText("Search requirements"), { target: { value: "REQ-129" } });

    expect(screen.getByText("REQ-129")).toBeInTheDocument();
    expect(screen.queryByText("REQ-104")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 requirements")).toBeInTheDocument();
  });

  it("filters by Component 1 validation status and quality band", () => {
    render(<ValidatedRequirementsView />);

    fireEvent.change(screen.getByLabelText("Validation status"), { target: { value: "Validated with notes" } });
    expect(screen.getByText("REQ-117")).toBeInTheDocument();
    expect(screen.getByText("REQ-141")).toBeInTheDocument();
    expect(screen.queryByText("REQ-104")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Validation status"), { target: { value: "all" } });
    fireEvent.change(screen.getByLabelText("Quality score"), { target: { value: "high" } });
    expect(screen.getByText("Quality 92%")).toBeInTheDocument();
    expect(screen.queryByText("Quality 88%")).not.toBeInTheDocument();
  });

  it("paginates selectable requirements and opens generation for the selected requirement", () => {
    render(<ValidatedRequirementsView />);

    expect(screen.getByText("Showing 1–5 of 9 requirements")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Select REQ-104: Book a tutoring session" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Generate User Stories" }));
    expect(mockPush).toHaveBeenCalledWith("/story-refinement/candidates?requirementId=REQ-104");

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Showing 6–9 of 9 requirements")).toBeInTheDocument();
    expect(screen.getByText("REQ-173")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Select REQ-173: View tutor availability" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate User Stories" }));
    expect(mockPush).toHaveBeenLastCalledWith("/story-refinement/candidates?requirementId=REQ-173");
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByText("REQ-104")).toBeInTheDocument();
  });
});