import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { StoryRefinementDashboard } from "./StoryRefinementDashboard";
import { createDemoGeneration, MOCK_REQUIREMENTS } from "../_lib/mock-service";

beforeEach(() => {
  window.localStorage.clear();
});

describe("StoryRefinementDashboard", () => {
  it("guides a first-time user to requirements without inventing work counts", () => {
    render(<StoryRefinementDashboard />);

    expect(screen.getByText("No saved refinement work yet")).toBeInTheDocument();
    expect(screen.getByText("Drafts to review").parentElement).toHaveTextContent("0");
    expect(screen.getByRole("link", { name: "Browse validated requirements" })).toHaveAttribute(
      "href",
      "/story-refinement/requirements",
    );
  });

  it("surfaces the next draft with a direct link into its human review", () => {
    const record = createDemoGeneration(MOCK_REQUIREMENTS[0]);
    record.status = "Draft";
    record.id = "saved-generation";
    window.localStorage.setItem("synapse.story-refinement.history.v1", JSON.stringify([record]));

    render(<StoryRefinementDashboard />);

    expect(screen.getByText("Next action: review a saved draft")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue review" })).toHaveAttribute(
      "href",
      "/story-refinement/review?requirementId=REQ-104&candidateId=REQ-104-S1&resumeId=saved-generation",
    );
    expect(screen.getByText("Saved generations").parentElement).toHaveTextContent("1");
  });
});
