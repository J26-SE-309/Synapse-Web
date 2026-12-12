import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UserStoryCandidatesView } from "./UserStoryCandidatesView";
import { createDemoGeneration, MOCK_REQUIREMENTS, saveGeneration } from "../_lib/mock-service";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

describe("UserStoryCandidatesView", () => {
  beforeEach(() => {
    mockPush.mockClear();
    window.localStorage.clear();
  });

  it("compares generated stories and recommends the highest-scoring option", async () => {
    render(<UserStoryCandidatesView initialRequirementId="REQ-104" />);

    await screen.findByText("User Story 1");
    expect(screen.getByText("User Story 2")).toBeInTheDocument();
    expect(screen.getByText("User Story 3")).toBeInTheDocument();
    expect(screen.getByText("Recommended")).toBeInTheDocument();
    expect(screen.getAllByText(/Overall quality/)).toHaveLength(3);
  });

  it("passes the selected generated story to quality review through browser history", async () => {
    render(<UserStoryCandidatesView initialRequirementId="REQ-104" />);

    await screen.findByText("User Story 1");
    fireEvent.click(screen.getAllByRole("button", { name: "View Quality Score & Acceptance Criteria" })[0]);
    expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/story-refinement\/evaluation\?requirementId=REQ-104&candidateId=REQ-104-S1&resumeId=/));
    const saved = JSON.parse(window.localStorage.getItem("synapse.story-refinement.history.v1") ?? "[]");
    expect(saved[0].requirementId).toBe("REQ-104");
    expect(saved[0].candidates[0].userStory).toContain("As a student");
  });

  it("restores generated story edits when navigating back from quality review", () => {
    const record = createDemoGeneration(MOCK_REQUIREMENTS[0]);
    const edited = {
      ...record,
      candidates: record.candidates.map((candidate, index) => index === 1
        ? { ...candidate, userStory: "As a student, I want my revision to persist between pages." }
        : candidate),
      selectedCandidateId: record.candidates[1].id,
      draft: {
        userStory: "As a student, I want my revision to persist between pages.",
        acceptanceCriteria: record.candidates[1].acceptanceCriteria,
      },
    };
    saveGeneration(edited);

    render(<UserStoryCandidatesView initialRequirementId="REQ-104" initialResumeId={record.id} />);

    expect(screen.getByText("As a student, I want my revision to persist between pages.")).toBeInTheDocument();
    expect(screen.getByText("User Story 2")).toBeInTheDocument();
  });

  it("supports local edits and individual mock regeneration", async () => {
    render(<UserStoryCandidatesView initialRequirementId="REQ-104" />);

    await screen.findByText("User Story 1");
    const firstCandidate = screen.getByText("User Story 1").closest('[data-slot="card"]') as HTMLElement | null;
    expect(firstCandidate).not.toBeNull();
    fireEvent.click(within(firstCandidate!).getByRole("button", { name: "Edit" }));
    fireEvent.change(within(firstCandidate!).getByRole("textbox", { name: "Edit User Story 1" }), {
      target: { value: "As a student, I want to review a candidate before selecting it." },
    });
    fireEvent.click(within(firstCandidate!).getByRole("button", { name: "Save Edit" }));
    expect(screen.getByText("As a student, I want to review a candidate before selecting it.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Regenerate User Story 2" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Candidate 2 regenerated."));
    expect(screen.getByText("User Story 1")).toBeInTheDocument();
  });
});