import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SERModelWorkflow } from "./SERModelWorkflow";

const mockGatewayFetch = vi.fn();

vi.mock("@/shared/api/gateway", () => ({
  describeError: (error: unknown) => error instanceof Error ? error.message : "Request failed",
  gatewayFetch: (...args: unknown[]) => mockGatewayFetch(...args),
}));

const projectId = "00000000-0000-0000-0000-000000000001";
const requirementId = "00000000-0000-0000-0000-000000000011";
const sessionId = "00000000-0000-0000-0000-000000000021";
const contextId = "00000000-0000-0000-0000-000000000031";
const editedCandidateId = "00000000-0000-0000-0000-000000000049";
const candidates = [1, 2, 3].map((candidate_number) => ({
  candidate_id: `00000000-0000-0000-0000-00000000004${candidate_number}`,
  story_id: `${requirementId}-S${candidate_number}`,
  candidate_number,
  user_story: `As a learner, I want to reserve a tutor in way ${candidate_number}.`,
  focus: `focus ${candidate_number}`,
  unsupported_assumptions: [],
}));
const criteria = ([
  "happy_path",
  "negative",
  "edge_case",
  "security_concurrency_error",
  "failure_exception_handling",
 ] as const).map((category, index) => ({
  criteria_id: `AC${index + 1}`,
  category,
  given: `A tutor request is available for ${category}.`,
  when: `The learner submits the ${category} request.`,
  then: `The request is recorded for ${category}.`,
  unsupported_assumptions: [],
}));

describe("SERModelWorkflow", () => {
  beforeEach(() => {
    mockGatewayFetch.mockReset();
    let storyGeneration = 0;
    mockGatewayFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "api/v1/story-refinement/requirements?validation_status=validated") {
        return Promise.resolve([{
          requirement_id: requirementId,
          project_id: projectId,
          title: "Reserve a tutor",
          description: "A learner can reserve an available tutor.",
          validation_status: "validated",
        }]);
      }
      if (path === "api/v1/story-refinement/ai/model-status") {
        return Promise.resolve({
          status: "ready",
          models: { project_context: true, user_stories: true, acceptance_criteria: true },
          message: null,
        });
      }
      if (path.startsWith("api/v1/story-refinement/ai/requirements/") && path.includes("/history?")) {
        return Promise.resolve({ requirement_id: requirementId, project_id: projectId, sessions: [] });
      }
      if (path === `api/v1/story-refinement/projects/${projectId}/ai/context-documents`) {
        return Promise.resolve({
          project_id: projectId,
          documents: [{
            document_id: contextId,
            title: "Booking policy",
            content: "Tutor slots can be reserved once.",
            source_reference: "policy://booking",
          }],
        });
      }
      if (path.endsWith("/ai/generate-context")) {
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          session_id: sessionId,
          context_id: contextId,
          generated_context: "Tutor slots are exclusive.",
          status: "completed",
        });
      }
      if (path.endsWith("/ai/confirm-context")) {
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          session_id: sessionId,
          context_id: "00000000-0000-0000-0000-000000000032",
          confirmed_context: "Confirmed: tutor slots are exclusive.",
          status: "confirmed",
        });
      }
      if (path.endsWith("/ai/generate-user-stories")) {
        storyGeneration += 1;
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          session_id: sessionId,
          context_id: "00000000-0000-0000-0000-000000000032",
          generation_run_id: `run-${storyGeneration}`,
          candidates: candidates.map((candidate) => ({
            ...candidate,
            user_story: storyGeneration === 1
              ? candidate.user_story
              : `${candidate.user_story} regenerated`,
          })),
          status: "completed",
        });
      }
      if (path.endsWith("/ai/select-story")) {
        const selection = JSON.parse(init?.body as string) as {
          candidate_id: string;
          selected_user_story: string;
          focus: string;
          unsupported_assumptions: string[];
        };
        const candidateId = selection.selected_user_story === candidates[1].user_story
          ? selection.candidate_id
          : editedCandidateId;
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          session_id: sessionId,
          candidate_id: candidateId,
          story_id: `${requirementId}-S2`,
          candidate_number: 2,
          user_story: selection.selected_user_story,
          focus: selection.focus,
          unsupported_assumptions: selection.unsupported_assumptions,
          selected: true,
        });
      }
      if (path.endsWith("/ai/generate-acceptance-criteria")
        || path.endsWith("/ai/regenerate-acceptance-criteria")) {
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          session_id: sessionId,
          candidate_id: candidates[1].candidate_id,
          criteria_version_id: "criteria-version-1",
          generation_run_id: "run-criteria",
          acceptance_criteria: criteria,
          status: "completed",
        });
      }
      if (path.endsWith("/ai/save-acceptance-criteria-edits")) {
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          session_id: sessionId,
          candidate_id: candidates[1].candidate_id,
          criteria_version_id: "criteria-version-2",
          generation_run_id: "run-criteria-edit",
          acceptance_criteria: criteria,
          status: "completed",
        });
      }
      if (path.endsWith("/ai/approve-acceptance-criteria")) {
        return Promise.resolve({
          criteria_version_id: "criteria-version-2",
          reviewer: "Test reviewer",
          status: "approved",
        });
      }
      return Promise.reject(new Error(`Unexpected API request: ${path} ${init?.method ?? "GET"}`));
    });
  });

  it("keeps context stable during independent regeneration and targets criteria to the selected story", async () => {
    render(<SERModelWorkflow initialRequirementId={requirementId} />);

    await screen.findByText("Reserve a tutor — 00000000-0000-0000-0000-000000000011");
    expect(await screen.findByText("AI model service: Ready")).toBeInTheDocument();
    await screen.findByText("1 project document available");
    fireEvent.click(screen.getByRole("button", { name: "Generate context" }));
    await screen.findByDisplayValue("Tutor slots are exclusive.");

    fireEvent.change(screen.getByLabelText("Project context (editable)"), {
      target: { value: "Confirmed: tutor slots are exclusive." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm this context version" }));
    await screen.findByText("Context confirmed and versioned. Story generation will use this exact version.");

    fireEvent.click(screen.getByRole("button", { name: "Generate 3 stories" }));
    await screen.findByLabelText("Edit candidate 2");
    expect(screen.getByRole("button", { name: "Generate criteria" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Edit candidate 2"), {
      target: { value: "As a learner, I want to reserve a tutor at my chosen time." },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Candidate 2 · focus 2" }));
    await screen.findByText("User story selected and saved. Its previous generated version remains in history.");

    fireEvent.click(screen.getByRole("button", { name: "Generate criteria" }));
    await screen.findByRole("button", { name: "Save changes as a new version" });
    expect(screen.getByText("Happy Path / Success · 1")).toBeInTheDocument();
    expect(screen.getByText("Negative / Rejection · 1")).toBeInTheDocument();
    expect(screen.getByText("Edge / Boundary Case · 1")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Reviewer name"), { target: { value: "Test reviewer" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve saved criteria" }));
    await screen.findByText("Acceptance criteria approved by Test reviewer.");
    expect(mockGatewayFetch.mock.calls.some(([path]) =>
      path.endsWith("/ai/approve-acceptance-criteria"),
    )).toBe(true);
    const criteriaRequest = mockGatewayFetch.mock.calls.find(([path]) =>
      path.endsWith("/ai/generate-acceptance-criteria"),
    );
    expect(JSON.parse(criteriaRequest?.[1]?.body as string)).toMatchObject({
      candidate_id: editedCandidateId,
      selected_user_story: "As a learner, I want to reserve a tutor at my chosen time.",
      confirmed_context: "Confirmed: tutor slots are exclusive.",
    });

    fireEvent.change(screen.getAllByLabelText("given")[0], { target: { value: "A tutor has a newly opened slot." } });
    fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    const manualCategory = screen.getByLabelText(/Category for AC-MANUAL-/);
    fireEvent.change(manualCategory, { target: { value: "edge_case" } });
    expect(screen.getByText(/Edge \/ Boundary Case · 2/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Delete AC-MANUAL-/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes as a new version" }));
    await screen.findByText(/Manual edits were saved as a separate criteria version/);
    const editRequest = mockGatewayFetch.mock.calls.find(([path]) =>
      path.endsWith("/ai/save-acceptance-criteria-edits"),
    );
    expect(JSON.parse(editRequest?.[1]?.body as string).acceptance_criteria[0].given)
      .toBe("A tutor has a newly opened slot.");

    fireEvent.click(screen.getByRole("button", { name: "Regenerate criteria" }));
    await waitFor(() => {
      const requests = mockGatewayFetch.mock.calls.filter(([path]) =>
        path.endsWith("/ai/generate-acceptance-criteria")
          || path.endsWith("/ai/regenerate-acceptance-criteria"),
      );
      expect(requests).toHaveLength(2);
      expect(requests[1][0]).toBe("api/v1/story-refinement/ai/regenerate-acceptance-criteria");
      expect(JSON.parse(requests[1][1]?.body as string).selected_user_story)
        .toBe("As a learner, I want to reserve a tutor at my chosen time.");
    });

    fireEvent.click(screen.getByRole("button", { name: "Regenerate 3 stories" }));
    await screen.findByText(/Three new story candidates were saved/);
    const storyRequests = mockGatewayFetch.mock.calls.filter(([path]) =>
      path.endsWith("/ai/generate-user-stories"),
    );
    expect(storyRequests).toHaveLength(2);
    expect(JSON.parse(storyRequests[0][1]?.body as string).confirmed_context)
      .toBe(JSON.parse(storyRequests[1][1]?.body as string).confirmed_context);
    expect(storyRequests[1][1]?.body).toContain("previous_candidates");
    expect(mockGatewayFetch.mock.calls.filter(([path]) => path.endsWith("/ai/generate-context"))).toHaveLength(1);
    expect(mockGatewayFetch.mock.calls.filter(([path]) => path.endsWith("/ai/confirm-context"))).toHaveLength(1);
  });

  it("blocks context generation when project documents fail to load and supports retry", async () => {
    let documentAttempts = 0;
    mockGatewayFetch.mockImplementation((path: string) => {
      if (path === "api/v1/story-refinement/ai/model-status") {
        return Promise.resolve({
          status: "ready",
          models: { project_context: true, user_stories: true, acceptance_criteria: true },
          message: null,
        });
      }
      if (path === "api/v1/story-refinement/requirements?validation_status=validated") {
        return Promise.resolve([{
          requirement_id: requirementId,
          project_id: projectId,
          title: "Reserve a tutor",
          description: "A learner can reserve an available tutor.",
          validation_status: "validated",
        }]);
      }
      if (path.startsWith("api/v1/story-refinement/ai/requirements/") && path.includes("/history?")) {
        return Promise.resolve({ requirement_id: requirementId, project_id: projectId, sessions: [] });
      }
      if (path.endsWith("/ai/context-documents")) {
        documentAttempts += 1;
        if (documentAttempts === 1) return Promise.reject(new Error("Document service unavailable"));
        return Promise.resolve({
          project_id: projectId,
          documents: [{
            document_id: contextId,
            title: "Booking policy",
            content: "Tutor slots can be reserved once.",
            source_reference: "policy://booking",
          }],
        });
      }
      return Promise.reject(new Error(`Unexpected API request: ${path}`));
    });

    render(<SERModelWorkflow initialRequirementId={requirementId} />);
    expect(await screen.findByText("Project documents could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate context" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry document loading" }));
    await screen.findByText("1 project document available");
    expect(screen.getByRole("button", { name: "Generate context" })).toBeEnabled();
    expect(mockGatewayFetch.mock.calls.filter(([path]) => path.endsWith("/ai/generate-context"))).toHaveLength(0);
  });

  it("explains unavailable AI models and can refresh the readiness check", async () => {
    let statusChecks = 0;
    mockGatewayFetch.mockImplementation((path: string) => {
      if (path === "api/v1/story-refinement/ai/model-status/retry") {
        return Promise.resolve({
          status: "degraded",
          models: { project_context: false, user_stories: true, acceptance_criteria: false },
          model_details: {
            project_context_model: {
              model_name: "project_context_model",
              model_path: "D:/models/project_context_model",
              architecture: "Qwen2ForCausalLM",
              checkpoint_available: false,
              loading: false,
              loaded: false,
              ready: false,
              device: "cpu",
              error: "Qwen base checkpoint is not cached.",
            },
            flan_t5_user_story_model: {
              model_name: "flan_t5_user_story_model",
              model_path: "D:/models/flan_t5_user_story_model",
              architecture: "T5ForConditionalGeneration",
              checkpoint_available: true,
              loading: false,
              loaded: true,
              ready: true,
              device: "cpu",
              error: null,
            },
            "acceptance-criteria-qwen": {
              model_name: "acceptance-criteria-qwen",
              model_path: "D:/models/acceptance-criteria-qwen",
              adapter_directory: "D:/models/acceptance-criteria-qwen",
              base_model: "Qwen/Qwen2.5-3B-Instruct",
              base_model_path: "D:/models/Qwen2.5-3B-Instruct",
              architecture: "Qwen2ForCausalLM",
              adapter_available: true,
              base_checkpoint_available: false,
              checkpoint_available: false,
              loading: false,
              loaded: false,
              ready: false,
              device: "cpu",
              error: "FLAN-T5 base checkpoint is not cached.",
            },
          },
          message: "Only the user-story model is ready.",
        });
      }
      if (path === "api/v1/story-refinement/ai/model-status") {
        statusChecks += 1;
        return Promise.resolve(statusChecks === 1
          ? {
            status: "unreachable",
            models: { project_context: false, user_stories: false, acceptance_criteria: false },
            message: "The AI model service at http://localhost:8005 could not be reached.",
          }
          : {
            status: "ready",
            models: { project_context: true, user_stories: true, acceptance_criteria: true },
            message: null,
          });
      }
      if (path === "api/v1/story-refinement/requirements?validation_status=validated") {
        return Promise.resolve([{
          requirement_id: requirementId,
          project_id: projectId,
          title: "Reserve a tutor",
          description: "A learner can reserve an available tutor.",
          validation_status: "validated",
        }]);
      }
      if (path.startsWith("api/v1/story-refinement/ai/requirements/") && path.includes("/history?")) {
        return Promise.resolve({ requirement_id: requirementId, project_id: projectId, sessions: [] });
      }
      if (path.endsWith("/ai/context-documents")) {
        return Promise.resolve({ project_id: projectId, documents: [] });
      }
      return Promise.reject(new Error(`Unexpected API request: ${path}`));
    });

    render(<SERModelWorkflow initialRequirementId={requirementId} />);
    expect(await screen.findByText("AI model service: Not reachable")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("http://localhost:8005 could not be reached");
    expect(screen.getByText("Project context: Not ready")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("AI model service: Ready")).toBeInTheDocument();
    expect(statusChecks).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: "Retry local loading" }));
    expect(await screen.findByText("AI model service: Needs attention")).toBeInTheDocument();
    expect(screen.getByText(/User stories: Ready · T5ForConditionalGeneration/)).toBeInTheDocument();
    expect(screen.getByText(/Project context: Not ready.*Qwen base checkpoint is not cached/)).toBeInTheDocument();
    expect(mockGatewayFetch.mock.calls.find(([path]) =>
      path === "api/v1/story-refinement/ai/model-status/retry",
    )?.[1]).toMatchObject({ method: "POST" });
  });

  it("restores the latest saved session, selected story, criteria, and prior generations", async () => {
    mockGatewayFetch.mockImplementation((path: string) => {
      if (path === "api/v1/story-refinement/ai/model-status") {
        return Promise.resolve({
          status: "ready",
          models: { project_context: true, user_stories: true, acceptance_criteria: true },
          message: null,
        });
      }
      if (path === "api/v1/story-refinement/requirements?validation_status=validated") {
        return Promise.resolve([{
          requirement_id: requirementId,
          project_id: projectId,
          title: "Reserve a tutor",
          description: "A learner can reserve an available tutor.",
          validation_status: "validated",
        }]);
      }
      if (path.startsWith("api/v1/story-refinement/ai/requirements/") && path.includes("/history?")) {
        return Promise.resolve({
          requirement_id: requirementId,
          project_id: projectId,
          sessions: [{
            session_id: sessionId,
            project_context: "Tutor slots are exclusive.",
            status: "completed",
            created_at: "2026-01-01T10:00:00",
            updated_at: "2026-01-01T10:10:00",
            contexts: [{
              context_id: contextId,
              title: "Confirmed context",
              content: "Tutor slots are exclusive.",
              source_type: "manual",
              created_at: "2026-01-01T10:05:00",
            }],
            generations: [
              {
                generation_run_id: "run-stories",
                model_name: "flan_t5_user_story_model",
                model_version: "local-finetune",
                prompt_version: "ser-v1",
                generation_parameters: { focus_by_candidate: { "1": "availability" } },
                status: "completed",
                error_message: null,
                created_at: "2026-01-01T10:06:00",
                completed_at: "2026-01-01T10:07:00",
                candidates: candidates.map((candidate) => ({
                  ...candidate,
                  candidate_rank: candidate.candidate_number,
                  selected: candidate.candidate_number === 2,
                  candidate_status: "generated",
                  focus: `focus ${candidate.candidate_number}`,
                  acceptance_criteria: [],
                })),
              },
              {
                generation_run_id: "run-criteria",
                model_name: "acceptance-criteria-qwen",
                model_version: "sha256:adapter-version",
                prompt_version: "ser-v1",
                generation_parameters: {},
                status: "completed",
                error_message: null,
                created_at: "2026-01-01T10:08:00",
                completed_at: "2026-01-01T10:09:00",
                candidates: [{
                  ...candidates[1],
                  candidate_rank: 2,
                  selected: true,
                  candidate_status: "generated",
                  focus: "focus 2",
                  user_story: "As a learner, I want to reserve a tutor at my chosen time.",
                  unsupported_assumptions: [],
                  acceptance_criteria: criteria.map((criterion, index) => ({
                    ...criterion,
                    criteria_id: `00000000-0000-0000-0000-00000000006${index + 1}`,
                    criterion_order: index + 1,
                  })),
                }],
              },
            ],
          }],
        });
      }
      if (path === `api/v1/story-refinement/projects/${projectId}/ai/context-documents`) {
        return Promise.resolve({ project_id: projectId, documents: [] });
      }
      return Promise.reject(new Error(`Unexpected API request: ${path}`));
    });

    render(<SERModelWorkflow initialRequirementId={requirementId} />);

    expect(await screen.findByDisplayValue("Tutor slots are exclusive.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Candidate 2 · focus 2" })).toBeChecked();
    expect(screen.getByText(/Selected story: As a learner, I want to reserve a tutor at my chosen time/))
      .toBeInTheDocument();
    expect(screen.getByText("Saved generation history · 1 session")).toBeInTheDocument();
    expect(screen.getByText("The request is recorded for happy_path.")).toBeInTheDocument();
  });
});
