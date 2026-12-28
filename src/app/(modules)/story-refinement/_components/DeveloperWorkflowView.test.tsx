import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DeveloperWorkflowView } from "./DeveloperWorkflowView";

const api = vi.hoisted(() => ({
  approveCandidate: vi.fn(),
  confirmContext: vi.fn(),
  detectAssumptions: vi.fn(),
  editCriteria: vi.fn(),
  editStory: vi.fn(),
  evaluateCandidates: vi.fn(),
  generateActors: vi.fn(),
  generateCandidates: vi.fn(),
  generateContext: vi.fn(),
  generateCriteria: vi.fn(),
  getContextDocuments: vi.fn(),
  getRequirement: vi.fn(),
  getRequirementHistory: vi.fn(),
  getRequirements: vi.fn(),
  regenerateCriteria: vi.fn(),
  regenerateStory: vi.fn(),
  rejectCandidate: vi.fn(),
  selectCandidate: vi.fn(),
}));

const navigation = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("../_lib/workflow-api", () => api);
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const requirementId = "00000000-0000-0000-0000-000000000011";
const projectId = "00000000-0000-0000-0000-000000000001";
const sessionId = "00000000-0000-0000-0000-000000000021";
const contextId = "00000000-0000-0000-0000-000000000031";

const candidates = [1, 2, 3].map((candidate_number) => ({
  candidate_id: `00000000-0000-0000-0000-00000000004${candidate_number}`,
  story_id: `story-${candidate_number}`,
  candidate_number,
  user_story: `As a learner, I want to reserve a tutor option ${candidate_number}.`,
  focus: `booking option ${candidate_number}`,
  unsupported_assumptions: candidate_number === 2 ? ["Booking confirmation behavior is not specified."] : [],
}));

const scores = {
  invest: 0.8,
  completeness: 0.8,
  clarity: 0.8,
  testability: 0.8,
  requirement_consistency: 0.8,
  context_relevance: 0.8,
};

const evaluations = candidates.map((candidate) => ({
  candidate_id: candidate.candidate_id,
  candidate_number: candidate.candidate_number,
  user_story: candidate.user_story,
  rule: {
    candidate_id: candidate.candidate_id,
    scores,
    strengths: ["Clear action"],
    weaknesses: [],
    explanation: "Rule checks passed.",
  },
  llm: {
    candidate_id: candidate.candidate_id,
    scores,
    strengths: ["Grounded in the requirement"],
    weaknesses: [],
    explanation: "Semantic evaluation is consistent.",
  },
  combined_scores: scores,
  combined_score: 0.8,
  rank: candidate.candidate_number,
  ranking_rationale: "Equal-weight rule and LLM scores.",
  selected: false,
}));

const context = {
  actor: "Learner",
  feature: "Tutor booking",
  business_goal: "Reserve an available tutor.",
  existing_system_context: "No existing booking behavior was supplied.",
  additional_constraints: [],
  known_facts: ["The requirement refers to an available tutor."],
  missing_information: ["Ask how a booking is confirmed."],
  assumptions: [],
};

function savedSession(acceptanceCriteria: Array<{
  criteria_id: string;
  category: string;
  given: string;
  when: string;
  then: string;
  criterion_order: number;
}> = []) {
  return {
    session_id: sessionId,
    project_context: JSON.stringify(context),
    selected_actor: "Learner",
    context_confirmation_status: "confirmed",
    context_confirmed_at: "2026-01-01T10:00:00Z",
    ai_context_id: contextId,
    confirmed_context_id: "00000000-0000-0000-0000-000000000032",
    status: "active",
    created_at: "2026-01-01T10:00:00Z",
    updated_at: "2026-01-01T10:00:00Z",
    contexts: [],
    generations: [{
      generation_run_id: "00000000-0000-0000-0000-000000000098",
      model_name: "test-model",
      model_version: "1",
      prompt_version: "1",
      generation_parameters: {},
      status: "completed",
      error_message: null,
      created_at: "2026-01-01T10:00:00Z",
      completed_at: "2026-01-01T10:01:00Z",
      candidates: candidates.map((candidate, index) => ({
        ...candidate,
        candidate_rank: index + 1,
        selected: false,
        candidate_status: "generated",
        acceptance_criteria: index === 0 ? acceptanceCriteria : [],
      })),
    }],
  };
}

describe("DeveloperWorkflowView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getRequirements.mockResolvedValue([{
      requirement_id: requirementId,
      project_id: projectId,
      title: "Reserve a tutor",
      description: "A learner can reserve an available tutor.",
      priority: "medium",
      validation_status: "validated",
      project_domain: "Tutoring",
      created_at: "2026-01-01T10:00:00Z",
      updated_at: "2026-01-01T10:00:00Z",
    }]);
    api.getRequirement.mockResolvedValue({
      requirement_id: requirementId,
      project_id: projectId,
      title: "Reserve a tutor",
      description: "A learner can reserve an available tutor.",
      priority: "medium",
      validation_status: "validated",
      project_domain: "Tutoring",
      created_at: "2026-01-01T10:00:00Z",
      updated_at: "2026-01-01T10:00:00Z",
    });
    api.getContextDocuments.mockResolvedValue([{
      document_id: contextId,
      title: "Booking policy",
      content: "Tutor availability is maintained by the project.",
      source_reference: "policy://booking",
    }]);
    api.getRequirementHistory.mockResolvedValue({ sessions: [] });
    api.generateActors.mockResolvedValue({
      suggestions: [{
        name: "Learner",
        actor_type: "direct_user",
        explanation: "The requirement identifies a learner as the person booking a tutor.",
        evidence: ["A learner can reserve an available tutor."],
      }],
    });
    api.generateContext.mockResolvedValue({
      session_id: sessionId,
      context_id: contextId,
      generated_context: JSON.stringify(context),
    });
    api.confirmContext.mockImplementation((body: { confirmed_context: string }) => Promise.resolve({
      context_id: "00000000-0000-0000-0000-000000000032",
      confirmed_context: body.confirmed_context,
      status: "confirmed",
    }));
    api.generateCandidates.mockResolvedValue({ candidates, status: "completed" });
    api.evaluateCandidates.mockResolvedValue({ evaluations, status: "completed" });
    api.detectAssumptions.mockResolvedValue({
      warnings: [{
        category: "missing_information",
        assumption: "Booking confirmation rules are unspecified.",
        reason: "The requirement does not explain the confirmation process.",
        risk: "Users may not know when a booking is complete.",
        recommendation: "Confirm the booking confirmation behavior with the product owner.",
      }],
    });
  });

  it("automatically suggests actors, confirms context, then navigates to candidate generation", async () => {
    render(<DeveloperWorkflowView initialRequirementId={requirementId} initialStep={2} />);

    expect(screen.queryByRole("navigation", { name: "Story refinement workflow progress" })).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Reserve a tutor" })).toBeInTheDocument();
    expect(screen.getByText("A learner can reserve an available tutor.")).toBeInTheDocument();

    expect(await screen.findByText(/The requirement identifies a learner/)).toBeInTheDocument();
    expect(api.generateActors).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("radio", { name: /Learner/ }));
    fireEvent.click(screen.getByRole("button", { name: "Generate project context" }));
    expect(await screen.findByDisplayValue("Tutor booking")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Business Goal"), {
      target: { value: "Let learners reserve available tutors." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm project context" }));
    expect(await screen.findByText("Context confirmed and versioned.")).toBeInTheDocument();

    expect(api.generateContext).toHaveBeenCalledWith(expect.objectContaining({
      selected_actor: "Learner",
      project_domain: "Tutoring",
      project_documents: expect.arrayContaining([
        expect.objectContaining({ title: "Booking policy" }),
      ]),
    }));
    expect(api.confirmContext).toHaveBeenCalledWith(expect.objectContaining({
      selected_actor: "Learner",
      structured_context: expect.objectContaining({
        business_goal: "Let learners reserve available tutors.",
      }),
    }));

    fireEvent.click(screen.getByRole("button", { name: /Confirm and continue/ }));
    expect(navigation.push).toHaveBeenCalledWith(
      `/story-refinement/candidates?requirementId=${requirementId}`,
    );
    expect(api.generateCandidates).not.toHaveBeenCalled();
  });

  it("shows each generated story once and routes to its quality and criteria pages", async () => {
    api.getRequirementHistory.mockResolvedValue({
      sessions: [{
        session_id: sessionId,
        project_context: JSON.stringify(context),
        selected_actor: "Learner",
        context_confirmation_status: "confirmed",
        context_confirmed_at: "2026-01-01T10:00:00Z",
        ai_context_id: contextId,
        confirmed_context_id: "00000000-0000-0000-0000-000000000032",
        status: "active",
        created_at: "2026-01-01T10:00:00Z",
        updated_at: "2026-01-01T10:00:00Z",
        contexts: [],
        generations: [],
      }],
    });
    api.selectCandidate.mockImplementation((body: { candidate_id: string; selected_user_story: string }) => (
      Promise.resolve({
        candidate_id: body.candidate_id,
        candidate_number: 1,
        user_story: body.selected_user_story,
      })
    ));
    api.generateCriteria.mockImplementation((candidateId: string, body: { selected_user_story: string }) => (
      Promise.resolve({
        candidate_id: candidateId,
        criteria_version_id: `${candidateId}-criteria`,
        generation_run_id: "00000000-0000-0000-0000-000000000099",
        acceptance_criteria: [{
          criteria_id: "AC1",
          category: "happy_path",
          given: "An available tutor exists.",
          when: body.selected_user_story,
          then: "A reservation is recorded.",
          unsupported_assumptions: [],
        }],
        validation_warnings: [],
        status: "completed",
      })
    ));

    render(<DeveloperWorkflowView initialRequirementId={requirementId} initialStep={3} />);
    expect(await screen.findAllByText(candidates[0].user_story)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Regenerate three candidates" })).toBeInTheDocument();
    expect(api.generateCandidates).toHaveBeenCalledWith(expect.objectContaining({
      session_id: sessionId,
      selected_actor: "Learner",
      confirmed_context: JSON.stringify(context),
    }));

    fireEvent.click(screen.getAllByRole("button", { name: "Quality evaluation" })[0]);
    expect(navigation.push).toHaveBeenCalledWith(
      `/story-refinement/evaluation?requirementId=${requirementId}&candidateId=${candidates[0].candidate_id}`,
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Generate acceptance criteria" })[0]);
    await screen.findByText(/Acceptance criteria for candidate 1 were saved/);
    expect(api.generateCriteria).toHaveBeenCalledOnce();
    expect(navigation.push).toHaveBeenLastCalledWith(
      `/story-refinement/acceptance-criteria?requirementId=${requirementId}&candidateId=${candidates[0].candidate_id}`,
    );
  });

  it("loads a focused quality score page for the selected requirement and story", async () => {
    api.getRequirementHistory.mockResolvedValue({ sessions: [savedSession()] });

    render(
      <DeveloperWorkflowView
        initialRequirementId={requirementId}
        initialCandidateId={candidates[1].candidate_id}
        initialStep={4}
      />,
    );
    await screen.findByText("Reserve a tutor");
    expect(await screen.findByText("Quality score · Candidate 2")).toBeInTheDocument();
    expect(screen.getByText("Reserve a tutor")).toBeInTheDocument();
    expect(screen.getByText(candidates[1].user_story)).toBeInTheDocument();
    expect(screen.getByText("Booking confirmation behavior is not specified.")).toBeInTheDocument();
    expect(await screen.findByRole("progressbar", { name: "Overall quality score" })).toHaveAttribute("aria-valuenow", "80");
    expect(api.evaluateCandidates).toHaveBeenCalledWith(expect.objectContaining({
      candidate_ids: candidates.map((candidate) => candidate.candidate_id),
    }));
    expect(screen.getByRole("button", { name: /Generate acceptance criteria/ })).toBeInTheDocument();
  });

  it("shows selected story criteria and assumption warnings on the acceptance page", async () => {
    api.getRequirementHistory.mockResolvedValue({
      sessions: [savedSession([{
        criteria_id: "AC1",
        category: "happy_path",
        given: "An available tutor exists.",
        when: "The learner reserves the tutor.",
        then: "A reservation is recorded.",
        criterion_order: 1,
      }])],
    });

    render(
      <DeveloperWorkflowView
        initialRequirementId={requirementId}
        initialCandidateId={candidates[0].candidate_id}
        initialStep={5}
      />,
    );

    expect(await screen.findByText("Acceptance criteria · Candidate 1")).toBeInTheDocument();
    expect(screen.getByText(candidates[0].user_story)).toBeInTheDocument();
    expect(screen.getByText("An available tutor exists.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View assumption warnings" }));
    expect(await screen.findByText("Booking confirmation rules are unspecified.")).toBeInTheDocument();
    expect(api.detectAssumptions).toHaveBeenCalledOnce();
  });

  it("automatically generates criteria when opening the selected story's acceptance page", async () => {
    api.getRequirementHistory.mockResolvedValue({ sessions: [savedSession()] });
    api.selectCandidate.mockImplementation((body: { candidate_id: string; selected_user_story: string }) => (
      Promise.resolve({
        candidate_id: body.candidate_id,
        candidate_number: 1,
        user_story: body.selected_user_story,
      })
    ));
    api.generateCriteria.mockResolvedValue({
      candidate_id: candidates[0].candidate_id,
      criteria_version_id: `${candidates[0].candidate_id}-criteria`,
      generation_run_id: "00000000-0000-0000-0000-000000000099",
      acceptance_criteria: [{
        criteria_id: "AC1",
        category: "happy_path",
        given: "An available tutor exists.",
        when: "The learner reserves the tutor.",
        then: "A reservation is recorded.",
        unsupported_assumptions: [],
      }],
      validation_warnings: [],
      status: "completed",
    });
    api.editCriteria.mockImplementation((candidateId: string, body: { acceptance_criteria: Array<{
      criteria_id: string;
      category: "happy_path";
      given: string;
      when: string;
      then: string;
      unsupported_assumptions: string[];
    }> }) => Promise.resolve({
      candidate_id: `${candidateId}-edited`,
      revision_id: "revision-1",
      revision_type: "criteria_edit",
      user_story: candidates[0].user_story,
      acceptance_criteria: body.acceptance_criteria,
      warnings: [],
    }));

    render(
      <DeveloperWorkflowView
        initialRequirementId={requirementId}
        initialCandidateId={candidates[0].candidate_id}
        initialStep={5}
      />,
    );

    expect(await screen.findByText("An available tutor exists.")).toBeInTheDocument();
    expect(api.generateCriteria).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("given"), { target: { value: "A tutor is available." } });
    fireEvent.click(screen.getByRole("button", { name: "Save criterion" }));
    await waitFor(() => expect(api.editCriteria).toHaveBeenCalledWith(
      candidates[0].candidate_id,
      expect.objectContaining({
        acceptance_criteria: expect.arrayContaining([
          expect.objectContaining({ given: "A tutor is available." }),
        ]),
      }),
    ));
  });

  it("reviews the complete story and saves approval from the human review page", async () => {
    api.getRequirementHistory.mockResolvedValue({
      sessions: [savedSession([{
        criteria_id: "AC1",
        category: "happy_path",
        given: "An available tutor exists.",
        when: "The learner reserves the tutor.",
        then: "A reservation is recorded.",
        criterion_order: 1,
      }])],
    });
    api.approveCandidate.mockResolvedValue({
      criteria_version_id: candidates[0].candidate_id,
      reviewer: "Jordan Lee",
      status: "approved",
    });

    render(
      <DeveloperWorkflowView
        initialRequirementId={requirementId}
        initialCandidateId={candidates[0].candidate_id}
        initialStep={9}
      />,
    );

    expect(await screen.findByText("Confirmed project context")).toBeInTheDocument();
    expect(await screen.findAllByText(candidates[0].user_story)).not.toHaveLength(0);
    expect(screen.getByText("An available tutor exists.")).toBeInTheDocument();
    expect(await screen.findByText("Mean quality evaluation")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Developer / reviewer"), { target: { value: "Jordan Lee" } });
    const approveButton = screen.getByRole("button", { name: "Approve and save all" });
    await waitFor(() => expect(approveButton).toBeEnabled());
    fireEvent.click(approveButton);

    expect(await screen.findByText(/Approval recorded by Jordan Lee/)).toBeInTheDocument();
    expect(api.approveCandidate).toHaveBeenCalledWith(expect.objectContaining({
      criteria_version_id: candidates[0].candidate_id,
      reviewer: "Jordan Lee",
    }));
    expect(await screen.findByText("Quality evaluation")).toBeInTheDocument();
  });

  it("shows an empty state instead of fabricated requirement data", async () => {
    api.getRequirements.mockResolvedValue([]);
    render(<DeveloperWorkflowView />);

    expect(await screen.findByText(/No validated requirements are available/)).toBeInTheDocument();
    expect(api.generateCandidates).not.toHaveBeenCalled();
  });
});
