"use client";

import {
  AlertCircleIcon,
  ArrowLeftIcon,
  LoaderCircleIcon,
  PlusIcon,
  RotateCwIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { describeError, gatewayFetch } from "@/shared/api/gateway";
import { PageContainer } from "@/shared/components/PageContainer";
import { PageHeader } from "@/shared/components/PageHeader";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Textarea } from "@/shared/ui/textarea";

interface Requirement {
  requirement_id: string;
  project_id: string;
  title: string;
  description: string;
  validation_status: "draft" | "validated" | "rejected";
}

interface ProjectDocument {
  document_id: string | null;
  title: string | null;
  content: string;
  source_reference: string | null;
}

interface ContextVersion {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  generated_context: string;
  status: "completed";
}

interface ConfirmedContext {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  confirmed_context: string;
  status: "confirmed";
}

interface StoryCandidate {
  candidate_id: string;
  story_id: string;
  candidate_number: number;
  user_story: string;
  focus: string;
  unsupported_assumptions: string[];
}

interface StoryGeneration {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  generation_run_id: string;
  candidates: StoryCandidate[];
  status: "completed";
}

interface SelectedStory {
  requirement_id: string;
  project_id: string;
  session_id: string;
  candidate_id: string;
  story_id: string;
  candidate_number: number;
  user_story: string;
  focus: string;
  unsupported_assumptions: string[];
  selected: true;
}

interface AcceptanceCriterion {
  criteria_id: string;
  category: "happy_path" | "negative" | "edge_case" | "security_concurrency_error" | "failure_exception_handling";
  given: string;
  when: string;
  then: string;
  unsupported_assumptions: string[];
}

interface CriteriaGeneration {
  requirement_id: string;
  project_id: string;
  session_id: string;
  candidate_id: string;
  criteria_version_id: string;
  generation_run_id: string;
  acceptance_criteria: AcceptanceCriterion[];
  validation_warnings: string[];
  status: "completed";
}

interface CriteriaApproval {
  criteria_version_id: string;
  reviewer: string;
  status: "approved";
}

interface SavedCriterion {
  criteria_id: string;
  category: string;
  given: string;
  when: string;
  then: string;
  criterion_order: number;
}

interface SavedCandidate {
  candidate_id: string;
  candidate_number: number;
  user_story: string;
  candidate_rank: number;
  selected: boolean;
  candidate_status: string;
  focus: string;
  unsupported_assumptions: string[];
  acceptance_criteria: SavedCriterion[];
}

interface SavedGeneration {
  generation_run_id: string;
  model_name: string;
  model_version: string;
  prompt_version: string;
  generation_parameters: Record<string, unknown>;
  status: string;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  candidates: SavedCandidate[];
}

interface SavedContextVersion {
  context_id: string;
  title: string;
  content: string;
  source_type: string;
  created_at: string;
}

interface SavedSession {
  session_id: string;
  project_context: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  contexts: SavedContextVersion[];
  generations: SavedGeneration[];
}

interface RequirementHistory {
  requirement_id: string;
  project_id: string;
  sessions: SavedSession[];
}

interface AIModelStatus {
  status: "ready" | "degraded" | "unreachable";
  models: {
    project_context: boolean;
    user_stories: boolean;
    acceptance_criteria: boolean;
  };
  model_details?: Record<string, {
    model_name: string;
    model_path: string;
    adapter_directory: string;
    base_model: string | null;
    base_model_path: string | null;
    architecture: string | null;
    adapter_available: boolean;
    base_checkpoint_available: boolean;
    checkpoint_available: boolean;
    loading: boolean;
    loaded: boolean;
    ready: boolean;
    device: string | null;
    error: string | null;
  }>;
  message: string | null;
}

const CRITERIA_CATEGORIES: AcceptanceCriterion["category"][] = [
  "happy_path",
  "negative",
  "edge_case",
  "security_concurrency_error",
  "failure_exception_handling",
];
const CRITERIA_CATEGORY_LABELS: Record<AcceptanceCriterion["category"], string> = {
  happy_path: "Happy Path / Success",
  negative: "Negative / Rejection",
  edge_case: "Edge / Boundary Case",
  security_concurrency_error: "Concurrency / Security / Error",
  failure_exception_handling: "Failure / Exception Handling",
};

const EMPTY_DOCUMENTS: ProjectDocument[] = [];

function approvalSummary(parameters: Record<string, unknown>): string | null {
  const approval = parameters.approval;
  if (
    typeof approval !== "object"
    || approval === null
    || Array.isArray(approval)
    || !("reviewer" in approval)
    || typeof approval.reviewer !== "string"
  ) return null;
  const approvedAt = "approved_at" in approval && typeof approval.approved_at === "string"
    ? ` · ${approval.approved_at}`
    : "";
  return `Approved by ${approval.reviewer}${approvedAt}`;
}

export function SERModelWorkflow({ initialRequirementId }: { initialRequirementId?: string }) {
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [selectedRequirementId, setSelectedRequirementId] = useState(initialRequirementId ?? "");
  const [domain, setDomain] = useState("");
  const [requirementSearch, setRequirementSearch] = useState("");
  const [isLoadingRequirements, setIsLoadingRequirements] = useState(true);
  const [documents, setDocuments] = useState<ProjectDocument[]>(EMPTY_DOCUMENTS);
  const [documentsProjectId, setDocumentsProjectId] = useState("");
  const [documentsFailedFor, setDocumentsFailedFor] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [contextId, setContextId] = useState("");
  const [contextDraft, setContextDraft] = useState("");
  const [generatedContext, setGeneratedContext] = useState("");
  const [confirmedContext, setConfirmedContext] = useState("");
  const [candidates, setCandidates] = useState<StoryCandidate[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [editedStories, setEditedStories] = useState<Record<string, string>>({});
  const [criteria, setCriteria] = useState<AcceptanceCriterion[]>([]);
  const [criteriaVersionId, setCriteriaVersionId] = useState("");
  const [criteriaWarnings, setCriteriaWarnings] = useState<string[]>([]);
  const [criteriaApproved, setCriteriaApproved] = useState(false);
  const [criteriaDirty, setCriteriaDirty] = useState(false);
  const [reviewer, setReviewer] = useState("");
  const [approvalNotes, setApprovalNotes] = useState("");
  const [history, setHistory] = useState<SavedSession[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modelStatus, setModelStatus] = useState<AIModelStatus | null>(null);
  const [isCheckingModelStatus, setIsCheckingModelStatus] = useState(true);

  const selectedRequirement = useMemo(
    () => requirements.find((item) => item.requirement_id === selectedRequirementId),
    [requirements, selectedRequirementId],
  );
  const selectedCandidate = candidates.find((candidate) => candidate.candidate_id === selectedCandidateId);
  const isLoadingDocuments = Boolean(
    selectedRequirement
    && documentsProjectId !== selectedRequirement.project_id
    && documentsFailedFor !== selectedRequirement.project_id,
  );
  const selectedStory = selectedCandidate
    ? editedStories[selectedCandidate.candidate_id] ?? selectedCandidate.user_story
    : "";
  const filteredRequirements = requirements.filter((item) => (
    `${item.title} ${item.description} ${item.requirement_id}`
      .toLocaleLowerCase()
      .includes(requirementSearch.trim().toLocaleLowerCase())
  ));
  const visibleRequirements = selectedRequirement && !filteredRequirements.includes(selectedRequirement)
    ? [selectedRequirement, ...filteredRequirements]
    : filteredRequirements;
  const activeStage = criteria.length ? 2 : candidates.length ? 1 : 0;
  const criteriaReady = criteria.length > 0 && criteria.every((criterion) => (
    criterion.given.trim() && criterion.when.trim() && criterion.then.trim()
  ));

  const requestModelStatus = useCallback(async (signal?: AbortSignal): Promise<AIModelStatus> => {
    try {
      return await gatewayFetch<AIModelStatus>(
        "api/v1/story-refinement/ai/model-status",
        { signal },
      );
    } catch (reason) {
      return {
        status: "unreachable",
        models: {
          project_context: false,
          user_stories: false,
          acceptance_criteria: false,
        },
        message: describeError(reason),
      };
    }
  }, []);

  const refreshModelStatus = useCallback(async () => {
    setIsCheckingModelStatus(true);
    setModelStatus(await requestModelStatus());
    setIsCheckingModelStatus(false);
  }, [requestModelStatus]);

  const retryLocalModelLoading = useCallback(async () => {
    setIsCheckingModelStatus(true);
    try {
      setModelStatus(await gatewayFetch<AIModelStatus>(
        "api/v1/story-refinement/ai/model-status/retry",
        { method: "POST" },
      ));
    } catch (reason) {
      setModelStatus({
        status: "unreachable",
        models: {
          project_context: false,
          user_stories: false,
          acceptance_criteria: false,
        },
        message: describeError(reason),
      });
    } finally {
      setIsCheckingModelStatus(false);
    }
  }, []);

  const resetWorkflow = useCallback(() => {
    setSessionId("");
    setContextId("");
    setContextDraft("");
    setGeneratedContext("");
    setConfirmedContext("");
    setCandidates([]);
    setSelectedCandidateId("");
    setEditedStories({});
    setCriteria([]);
    setCriteriaVersionId("");
    setCriteriaWarnings([]);
    setCriteriaApproved(false);
    setCriteriaDirty(false);
    setReviewer("");
    setApprovalNotes("");
    setHistory([]);
    setNotice("");
  }, []);

  const restoreHistory = useCallback((sessions: SavedSession[]) => {
    setHistory(sessions);
    const saved = sessions[0];
    if (!saved) {
      resetWorkflow();
      return;
    }

    const confirmedVersion = [...saved.contexts].reverse().find((item) => item.source_type === "manual");
    const generatedVersion = [...saved.contexts].reverse().find((item) => item.source_type !== "manual");
    const activeContext = confirmedVersion ?? generatedVersion;
    const storyRun = [...saved.generations].reverse().find(
      (run) => run.model_name === "flan_t5_user_story_model",
    );
    const savedCandidates = storyRun?.candidates ?? [];
    const selected = [...saved.generations]
      .reverse()
      .filter((run) => run.model_name === "flan_t5_user_story_model" || run.model_name === "manual-story-edit")
      .flatMap((run) => run.candidates)
      .find((candidate) => candidate.selected);
    const criteriaRun = [...saved.generations].reverse().find(
      (run) => run.model_name === "acceptance-criteria-qwen"
        || run.model_name === "acceptance-criteria-model"
        || run.model_name === "manual-acceptance-criteria-edit",
    );
    const criteriaCandidate = criteriaRun?.candidates.find(
      (candidate) => candidate.candidate_number === selected?.candidate_number,
    );
    const restoredCriteria = (criteriaCandidate?.acceptance_criteria ?? []).flatMap((criterion) => {
      const category = CRITERIA_CATEGORIES.find((item) => item === criterion.category);
      return category ? [{
        ...criterion,
        category,
        unsupported_assumptions: criteriaCandidate?.unsupported_assumptions ?? [],
      }] : [];
    });

    setSessionId(saved.session_id);
    setContextId(activeContext?.context_id ?? "");
    setContextDraft(activeContext?.content ?? "");
    setGeneratedContext(generatedVersion?.content ?? "");
    setConfirmedContext(confirmedVersion?.content ?? "");
    setCandidates(savedCandidates.map((candidate) => {
      const selectedVersion = selected?.candidate_number === candidate.candidate_number ? selected : candidate;
      return {
        ...candidate,
        ...selectedVersion,
        story_id: `${selectedRequirementId}-S${candidate.candidate_number}`,
      };
    }));
    setSelectedCandidateId(selected?.candidate_id ?? "");
    setEditedStories(
      selected && criteriaCandidate && selected.user_story !== criteriaCandidate.user_story
        ? { [selected.candidate_id]: criteriaCandidate.user_story }
        : {},
    );
    setCriteria(restoredCriteria);
    setCriteriaVersionId(criteriaCandidate?.candidate_id ?? "");
    const savedWarnings = criteriaRun?.generation_parameters.validation_warnings;
    setCriteriaWarnings(
      Array.isArray(savedWarnings)
        ? savedWarnings.filter((warning): warning is string => typeof warning === "string")
        : restoredCriteria.flatMap((criterion) => criterion.unsupported_assumptions),
    );
    setCriteriaApproved(criteriaCandidate?.candidate_status === "approved");
    setCriteriaDirty(false);
    const savedApproval = criteriaRun?.generation_parameters.approval;
    if (typeof savedApproval === "object" && savedApproval !== null && !Array.isArray(savedApproval)) {
      if ("reviewer" in savedApproval && typeof savedApproval.reviewer === "string") {
        setReviewer(savedApproval.reviewer);
      }
      if ("notes" in savedApproval && typeof savedApproval.notes === "string") {
        setApprovalNotes(savedApproval.notes);
      }
    } else {
      setReviewer("");
      setApprovalNotes("");
    }
    setNotice("Restored the latest saved refinement session and its generation history.");
  }, [resetWorkflow, selectedRequirementId]);

  useEffect(() => {
    const controller = new AbortController();
    void gatewayFetch<Requirement[]>(
      "api/v1/story-refinement/requirements?validation_status=validated",
      { signal: controller.signal },
    )
      .then((items) => {
        setRequirements(items);
        const initialIsValid = items.some((item) => item.requirement_id === initialRequirementId);
        setSelectedRequirementId((current) => {
          if (items.some((item) => item.requirement_id === current)) return current;
          if (initialIsValid) return initialRequirementId ?? "";
          return items[0]?.requirement_id ?? "";
        });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(describeError(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingRequirements(false);
      });
    return () => controller.abort();
  }, [initialRequirementId]);

  useEffect(() => {
    if (
      !selectedRequirement
      || documentsProjectId === selectedRequirement.project_id
      || documentsFailedFor === selectedRequirement.project_id
    ) return;
    const controller = new AbortController();
    const projectId = selectedRequirement.project_id;
    void gatewayFetch<{ project_id: string; documents: ProjectDocument[] }>(
      `api/v1/story-refinement/projects/${encodeURIComponent(projectId)}/ai/context-documents`,
      { signal: controller.signal },
    )
      .then((response) => {
        setDocuments(response.documents);
        setDocumentsProjectId(projectId);
        setDocumentsFailedFor("");
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(describeError(reason));
          setDocuments([]);
          setDocumentsFailedFor(projectId);
        }
      });
    return () => controller.abort();
  }, [selectedRequirement, documentsProjectId, documentsFailedFor]);

  useEffect(() => {
    if (!selectedRequirement) return;
    const controller = new AbortController();
    void gatewayFetch<RequirementHistory>(
      `api/v1/story-refinement/ai/requirements/${encodeURIComponent(selectedRequirement.requirement_id)}/history?project_id=${encodeURIComponent(selectedRequirement.project_id)}`,
      { signal: controller.signal },
    )
      .then((response) => restoreHistory(response.sessions))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setHistory([]);
          setError(describeError(reason));
        }
      });
    return () => controller.abort();
  }, [selectedRequirement, restoreHistory]);

  useEffect(() => {
    if (!selectedRequirement) return;
    const controller = new AbortController();
    void requestModelStatus(controller.signal).then((status) => {
      if (!controller.signal.aborted) {
        setModelStatus(status);
        setIsCheckingModelStatus(false);
      }
    });
    return () => controller.abort();
  }, [selectedRequirement, requestModelStatus]);

  function selectRequirement(requirementId: string) {
    setSelectedRequirementId(requirementId);
    setDomain("");
    setModelStatus(null);
    setIsCheckingModelStatus(true);
    resetWorkflow();
  }

  async function perform(action: string, operation: () => Promise<void>) {
    setBusy(action);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      setBusy("");
    }
  }

  function generateContext() {
    if (!selectedRequirement) return;
    void perform("context", async () => {
      const response = await gatewayFetch<ContextVersion>("api/v1/story-refinement/ai/generate-context", {
        method: "POST",
        body: JSON.stringify({
          requirement_id: selectedRequirement.requirement_id,
          project_id: selectedRequirement.project_id,
          requirement: selectedRequirement.description,
          project_documents: documents,
        }),
      });
      setSessionId(response.session_id);
      setContextId(response.context_id);
      setContextDraft(response.generated_context);
      setGeneratedContext(response.generated_context);
      setConfirmedContext("");
      setCandidates([]);
      setSelectedCandidateId("");
      setEditedStories({});
      setCriteria([]);
      setCriteriaVersionId("");
      setCriteriaWarnings([]);
      setCriteriaApproved(false);
      setCriteriaDirty(false);
      setNotice("Project context generated. Review or edit it, then confirm the version to continue.");
    });
  }

  function confirmContext() {
    if (!selectedRequirement || !sessionId || !contextId || !contextDraft.trim()) return;
    void perform("confirm-context", async () => {
      const response = await gatewayFetch<ConfirmedContext>("api/v1/story-refinement/ai/confirm-context", {
        method: "POST",
        body: JSON.stringify({
          requirement_id: selectedRequirement.requirement_id,
          project_id: selectedRequirement.project_id,
          session_id: sessionId,
          context_id: contextId,
          confirmed_context: contextDraft,
        }),
      });
      setContextId(response.context_id);
      setConfirmedContext(response.confirmed_context);
      setCandidates([]);
      setSelectedCandidateId("");
      setEditedStories({});
      setCriteria([]);
      setCriteriaVersionId("");
      setCriteriaWarnings([]);
      setCriteriaApproved(false);
      setCriteriaDirty(false);
      const downstreamNeedsReview = Boolean(
        candidates.length || criteria.length,
      ) && confirmedContext !== contextDraft;
      setNotice(
        downstreamNeedsReview
          ? "Context changed. Previous stories and criteria remain in history and may be outdated; review or regenerate them."
          : "Context confirmed and versioned. Story generation will use this exact version.",
      );
    });
  }

  function generateStories() {
    if (!selectedRequirement || !sessionId || !contextId || !confirmedContext) return;
    void perform("stories", async () => {
      const response = await gatewayFetch<StoryGeneration>("api/v1/story-refinement/ai/generate-user-stories", {
        method: "POST",
        body: JSON.stringify({
          requirement_id: selectedRequirement.requirement_id,
          project_id: selectedRequirement.project_id,
          session_id: sessionId,
          context_id: contextId,
          requirement: selectedRequirement.description,
          confirmed_context: confirmedContext,
          previous_candidates: candidates.map((candidate) => ({
            candidate_number: candidate.candidate_number,
            user_story: editedStories[candidate.candidate_id] ?? candidate.user_story,
            focus: candidate.focus,
            unsupported_assumptions: candidate.unsupported_assumptions,
          })),
        }),
      });
      setCandidates(response.candidates);
      setSelectedCandidateId("");
      setEditedStories({});
      setCriteria([]);
      setCriteriaVersionId("");
      setCriteriaWarnings([]);
      setCriteriaApproved(false);
      setCriteriaDirty(false);
      setNotice("Three new story candidates were saved. The confirmed project context was not changed.");
    });
  }

  function generateCriteria() {
    if (!selectedRequirement || !sessionId || !contextId || !confirmedContext || !selectedCandidate) return;
    void perform("criteria", async () => {
      const response = await gatewayFetch<CriteriaGeneration>(
        `api/v1/story-refinement/ai/${criteria.length ? "regenerate" : "generate"}-acceptance-criteria`,
        {
          method: "POST",
          body: JSON.stringify({
            requirement_id: selectedRequirement.requirement_id,
            project_id: selectedRequirement.project_id,
            session_id: sessionId,
            context_id: contextId,
            candidate_id: selectedCandidate.candidate_id,
            requirement: selectedRequirement.description,
            confirmed_context: confirmedContext,
            selected_user_story: selectedStory,
            domain: domain.trim() || null,
          }),
        },
      );
      setCriteria(response.acceptance_criteria);
      setCriteriaVersionId(response.criteria_version_id);
      setCriteriaWarnings(response.validation_warnings ?? []);
      setCriteriaApproved(false);
      setCriteriaDirty(false);
      setNotice("Acceptance criteria were generated for the selected story and saved as a new version.");
    });
  }

  function selectCandidate(candidateId: string) {
    if (!selectedRequirement || !sessionId || !contextId || !confirmedContext) return;
    const candidate = candidates.find((item) => item.candidate_id === candidateId);
    if (!candidate) return;
    void perform("select-story", async () => {
      const response = await gatewayFetch<SelectedStory>("api/v1/story-refinement/ai/select-story", {
        method: "POST",
        body: JSON.stringify({
          requirement_id: selectedRequirement.requirement_id,
          project_id: selectedRequirement.project_id,
          session_id: sessionId,
          context_id: contextId,
          candidate_id: candidateId,
          confirmed_context: confirmedContext,
          selected_user_story: editedStories[candidateId] ?? candidate.user_story,
          focus: candidate.focus,
          unsupported_assumptions: candidate.unsupported_assumptions,
        }),
      });
      setCandidates((current) => current.map((item) => (
        item.candidate_id === candidateId
          ? {
            ...item,
            candidate_id: response.candidate_id,
            story_id: response.story_id,
            user_story: response.user_story,
            focus: response.focus,
            unsupported_assumptions: response.unsupported_assumptions,
          }
          : item
      )));
      setEditedStories((current) => {
        const updated = { ...current };
        delete updated[candidateId];
        if (response.candidate_id !== candidateId) updated[response.candidate_id] = response.user_story;
        return updated;
      });
      setSelectedCandidateId(response.candidate_id);
      setCriteria([]);
      setCriteriaVersionId("");
      setCriteriaWarnings([]);
      setCriteriaApproved(false);
      setCriteriaDirty(false);
      setNotice("User story selected and saved. Its previous generated version remains in history.");
    });
  }

  function saveCriteriaEdits() {
    if (!selectedRequirement || !sessionId || !contextId || !confirmedContext || !selectedCandidate || !criteria.length) return;
    void perform("save-criteria", async () => {
      const response = await gatewayFetch<CriteriaGeneration>(
        "api/v1/story-refinement/ai/save-acceptance-criteria-edits",
        {
          method: "POST",
          body: JSON.stringify({
            requirement_id: selectedRequirement.requirement_id,
            project_id: selectedRequirement.project_id,
            session_id: sessionId,
            context_id: contextId,
            candidate_id: selectedCandidate.candidate_id,
            requirement: selectedRequirement.description,
            confirmed_context: confirmedContext,
            selected_user_story: selectedStory,
            acceptance_criteria: criteria,
          }),
        },
      );
      setCriteriaVersionId(response.criteria_version_id);
      setCriteriaApproved(false);
      setCriteriaDirty(false);
      setNotice("Manual edits were saved as a separate criteria version; earlier versions remain intact.");
    });
  }

  function updateCriterion(index: number, field: "given" | "when" | "then", value: string) {
    setCriteriaDirty(true);
    setCriteriaApproved(false);
    setCriteria((current) => current.map((item, position) => (
      position === index ? { ...item, [field]: value } : item
    )));
  }

  function addCriterion() {
    setCriteriaDirty(true);
    setCriteriaApproved(false);
    setCriteria((current) => [
      ...current,
      {
        criteria_id: `AC-MANUAL-${Date.now()}`,
        category: "happy_path",
        given: "",
        when: "",
        then: "",
        unsupported_assumptions: [],
      },
    ]);
  }

  function removeCriterion(index: number) {
    setCriteriaDirty(true);
    setCriteriaApproved(false);
    setCriteria((current) => current.filter((_, position) => position !== index));
  }

  function approveCriteria() {
    if (!selectedRequirement || !sessionId || !criteriaVersionId || !reviewer.trim() || criteriaDirty) return;
    void perform("approve-criteria", async () => {
      const response = await gatewayFetch<CriteriaApproval>(
        "api/v1/story-refinement/ai/approve-acceptance-criteria",
        {
          method: "POST",
          body: JSON.stringify({
            requirement_id: selectedRequirement.requirement_id,
            project_id: selectedRequirement.project_id,
            session_id: sessionId,
            criteria_version_id: criteriaVersionId,
            reviewer: reviewer.trim(),
            notes: approvalNotes,
          }),
        },
      );
      setCriteriaApproved(true);
      setNotice(`Acceptance criteria approved by ${response.reviewer}.`);
    });
  }

  function reloadSavedWork() {
    if (!selectedRequirement) return;
    void perform("history", async () => {
      const response = await gatewayFetch<RequirementHistory>(
        `api/v1/story-refinement/ai/requirements/${encodeURIComponent(selectedRequirement.requirement_id)}/history?project_id=${encodeURIComponent(selectedRequirement.project_id)}`,
      );
      restoreHistory(response.sessions);
    });
  }

  return (
    <PageContainer>
      <PageHeader
        title="SER model workflow"
        description="Generate and confirm project context, refine three user stories, then create versioned criteria for one selected story."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={reloadSavedWork}
              disabled={Boolean(busy) || !selectedRequirement}
            >
              {busy === "history" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
              Reload saved work
            </Button>
            <Button asChild variant="outline">
              <Link href="/story-refinement/requirements"><ArrowLeftIcon aria-hidden /> Requirements</Link>
            </Button>
          </div>
        }
      />

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
          <AlertCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      {notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}
      {selectedRequirement ? (
        <section
          aria-live="polite"
          role={modelStatus?.status === "ready" || isCheckingModelStatus ? "status" : "alert"}
          className="space-y-2 rounded-md border p-3 text-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">
              AI model service: {isCheckingModelStatus
                ? "Checking"
                : modelStatus?.status === "ready"
                  ? "Ready"
                  : modelStatus?.status === "degraded"
                    ? "Needs attention"
                    : "Not reachable"}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void refreshModelStatus()}
              disabled={isCheckingModelStatus}
            >
              {isCheckingModelStatus ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <RotateCwIcon aria-hidden />}
              Check again
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void retryLocalModelLoading()}
              disabled={isCheckingModelStatus}
            >
              {isCheckingModelStatus ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <RotateCwIcon aria-hidden />}
              Retry local loading
            </Button>
          </div>
          {modelStatus?.message ? <p className="text-muted-foreground">{modelStatus.message}</p> : null}
          {modelStatus ? (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {([
                ["Project context", "project_context", "project_context_model"],
                ["User stories", "user_stories", "flan_t5_user_story_model"],
                ["Acceptance criteria · Qwen + LoRA", "acceptance_criteria", "acceptance-criteria-qwen"],
              ] as const).map(([label, key, detailKey]) => {
                const detail = modelStatus.model_details?.[detailKey];
                return (
                  <li key={key} className="break-all">
                    {label}: {detail?.loading ? "Loading" : modelStatus.models[key] ? "Ready" : "Not ready"}
                    {detail?.architecture ? ` · ${detail.architecture}` : ""}
                    {detail?.base_model ? ` · base ${detail.base_model}` : ""}
                    {detailKey === "acceptance-criteria-qwen"
                      ? ` · local base ${detail?.base_checkpoint_available ? "available" : "missing"}`
                      : ""}
                    {detailKey === "acceptance-criteria-qwen"
                      ? ` · adapter ${detail?.adapter_available ? "available" : "missing"}`
                      : ""}
                    {detail?.error ? ` · ${detail.error}` : ""}
                    {(detail?.adapter_directory || detail?.model_path)
                      ? ` · ${detail.adapter_directory || detail.model_path}`
                      : ""}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}

      <nav aria-label="Refinement progress">
        <ol className="grid gap-2 sm:grid-cols-3">
          {["Project context", "User story candidates", "Acceptance criteria"].map((stage, index) => (
            <li
              key={stage}
              aria-current={index === activeStage ? "step" : undefined}
              className={`rounded-md border px-3 py-2 text-sm ${
                index === activeStage ? "border-primary bg-primary/5 font-medium text-foreground" : "text-muted-foreground"
              }`}
            >
              <span className="mr-2 text-xs">Stage {index + 1}</span>
              {stage}
              {index < activeStage ? <span className="sr-only">, completed</span> : null}
            </li>
          ))}
        </ol>
      </nav>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Choose a validated requirement</CardTitle>
          <CardDescription>Generation uses the saved requirement text and only documents from its project.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoadingRequirements ? (
            <p className="text-sm text-muted-foreground">Loading validated requirements…</p>
          ) : requirements.length ? (
            <div className="space-y-3">
              <label htmlFor="ser-requirement-search" className="text-sm font-medium">Search requirements</label>
              <input
                id="ser-requirement-search"
                type="search"
                value={requirementSearch}
                onChange={(event) => setRequirementSearch(event.target.value)}
                placeholder="Search title, description, or ID"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
              <label htmlFor="ser-requirement" className="text-sm font-medium">Requirement</label>
              <select
                id="ser-requirement"
                value={selectedRequirementId}
                onChange={(event) => selectRequirement(event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {visibleRequirements.map((item) => (
                  <option key={item.requirement_id} value={item.requirement_id}>
                    {item.title} — {item.requirement_id}
                  </option>
                ))}
              </select>
              {!filteredRequirements.length ? (
                <p className="text-sm text-muted-foreground">No requirements match this search.</p>
              ) : null}
              {selectedRequirement ? (
                <div className="space-y-2 rounded-md bg-muted/40 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{selectedRequirement.validation_status}</Badge>
                    <span className="text-xs text-muted-foreground">Requirement ID: {selectedRequirement.requirement_id}</span>
                  </div>
                  <p className="text-sm">{selectedRequirement.description}</p>
                </div>
              ) : null}
              <label htmlFor="ser-domain" className="block space-y-1.5 text-sm font-medium">
                Domain (optional)
                <input
                  id="ser-domain"
                  value={domain}
                  onChange={(event) => setDomain(event.target.value)}
                  maxLength={500}
                  placeholder="For example, education or banking"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                />
              </label>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No validated requirements are available.</p>
          )}
        </CardContent>
      </Card>

      {selectedRequirement ? (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">2. Generate and confirm project context</CardTitle>
                  <CardDescription>
                    {isLoadingDocuments
                      ? "Loading project documents…"
                      : documentsFailedFor === selectedRequirement.project_id
                        ? "Project documents could not be loaded."
                        : `${documents.length} project document${documents.length === 1 ? "" : "s"} available`}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {documentsFailedFor === selectedRequirement.project_id ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setError("");
                        setDocumentsFailedFor("");
                      }}
                      disabled={Boolean(busy)}
                    >
                      Retry document loading
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    onClick={generateContext}
                    disabled={Boolean(busy) || isLoadingDocuments || documentsFailedFor === selectedRequirement.project_id
                      || modelStatus?.models.project_context !== true}
                  >
                    {busy === "context" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
                    Generate context
                  </Button>
                </div>
              </div>
            </CardHeader>
            {(contextDraft || busy === "context") ? (
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="ser-context" className="text-sm font-medium">Project context (editable)</label>
                  <Badge variant="outline">AI-generated</Badge>
                  {generatedContext && contextDraft !== generatedContext ? (
                    <Badge variant="secondary">Edited by reviewer</Badge>
                  ) : null}
                </div>
                <Textarea
                  id="ser-context"
                  value={contextDraft}
                  onChange={(event) => setContextDraft(event.target.value)}
                  rows={7}
                  maxLength={20_000}
                  placeholder="Generated project context appears here."
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={confirmContext}
                    disabled={Boolean(busy) || !sessionId || !contextDraft.trim()}
                  >
                    {busy === "confirm-context" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
                    Confirm this context version
                  </Button>
                  {confirmedContext ? <Badge variant="secondary">Confirmed</Badge> : null}
                  {confirmedContext && contextDraft !== confirmedContext ? (
                    <span className="text-xs text-muted-foreground">Unconfirmed edits do not affect story generation.</span>
                  ) : null}
                </div>
                <div className="space-y-3 rounded-md border p-3">
                  <h3 className="text-sm font-semibold">Review and approval</h3>
                  {criteriaApproved ? (
                    <p role="status" className="text-sm text-success">This saved criteria version is approved.</p>
                  ) : (
                    <>
                      <label className="block space-y-1.5 text-sm font-medium">
                        Reviewer
                        <input
                          value={reviewer}
                          onChange={(event) => setReviewer(event.target.value)}
                          maxLength={200}
                          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                          placeholder="Reviewer name"
                        />
                      </label>
                      <label className="block space-y-1.5 text-sm font-medium">
                        Approval notes (optional)
                        <Textarea
                          value={approvalNotes}
                          onChange={(event) => setApprovalNotes(event.target.value)}
                          maxLength={4_000}
                          rows={2}
                        />
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={approveCriteria}
                        disabled={Boolean(busy) || !criteriaVersionId || !reviewer.trim() || criteriaDirty}
                      >
                        {busy === "approve-criteria" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
                        Approve saved criteria
                      </Button>
                      {criteriaDirty ? (
                        <p className="text-xs text-muted-foreground">Save the current edits as a new version before approval.</p>
                      ) : null}
                    </>
                  )}
                </div>
              </CardContent>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">3. Generate or regenerate three user stories</CardTitle>
                  <CardDescription>Regeneration reuses the same requirement and confirmed context.</CardDescription>
                </div>
                <Button
                  type="button"
                  onClick={generateStories}
                  disabled={Boolean(busy) || !confirmedContext || modelStatus?.models.user_stories !== true}
                >
                  {busy === "stories" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <RotateCwIcon aria-hidden />}
                  {candidates.length ? "Regenerate 3 stories" : "Generate 3 stories"}
                </Button>
              </div>
            </CardHeader>
            {candidates.length ? (
              <CardContent className="space-y-3">
                {candidates.map((candidate) => (
                  <section key={candidate.candidate_id} className="space-y-2 rounded-md border p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                      <input
                        type="radio"
                        name="selected-ser-candidate"
                        value={candidate.candidate_id}
                        checked={selectedCandidateId === candidate.candidate_id}
                        onChange={() => selectCandidate(candidate.candidate_id)}
                        disabled={Boolean(busy)}
                      />
                      Candidate {candidate.candidate_number} · {candidate.focus}
                    </label>
                    <Textarea
                      aria-label={`Edit candidate ${candidate.candidate_number}`}
                      value={editedStories[candidate.candidate_id] ?? candidate.user_story}
                      onChange={(event) => {
                        const value = event.target.value;
                        setEditedStories((current) => ({
                          ...current,
                          [candidate.candidate_id]: value,
                        }));
                        if (selectedCandidateId === candidate.candidate_id && value !== selectedStory) {
                          setSelectedCandidateId("");
                          setCriteria([]);
                          setCriteriaVersionId("");
                          setCriteriaWarnings([]);
                          setCriteriaApproved(false);
                          setCriteriaDirty(false);
                        }
                      }}
                      rows={3}
                      maxLength={5_000}
                    />
                    {candidate.unsupported_assumptions.length ? (
                      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                        {candidate.unsupported_assumptions.map((assumption, index) => (
                          <li key={`${candidate.candidate_id}-${index}`}>{assumption}</li>
                        ))}
                      </ul>
                    ) : null}
                  </section>
                ))}
              </CardContent>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">4. Generate criteria for the selected story</CardTitle>
                  <CardDescription>Criteria regeneration keeps the selected candidate, edited story, and confirmed context.</CardDescription>
                </div>
                <Button
                  type="button"
                  onClick={generateCriteria}
                  disabled={Boolean(busy) || !selectedCandidate
                    || modelStatus?.models.acceptance_criteria !== true}
                >
                  {busy === "criteria" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <RotateCwIcon aria-hidden />}
                  {criteria.length ? "Regenerate criteria" : "Generate criteria"}
                </Button>
              </div>
            </CardHeader>
            {criteria.length || criteriaVersionId ? (
              <CardContent className="space-y-4">
                <p className="rounded-md bg-muted/40 p-3 text-sm">
                  Selected story: {selectedStory}
                </p>
                {CRITERIA_CATEGORIES.map((category) => (
                    <details key={category} open className="rounded-md border p-3">
                      <summary className="cursor-pointer text-sm font-medium">
                          {CRITERIA_CATEGORY_LABELS[category]} · {criteria.filter((item) => item.category === category).length}
                      </summary>
                      <div className="mt-3 space-y-3">
                          {criteria.map((criterion, index) => criterion.category === category ? (
                          <section key={`${criteriaVersionId}-${criterion.criteria_id}`} className="space-y-2 rounded-md border p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline">{criterion.criteria_id}</Badge>
                                {criterion.criteria_id.startsWith("AC-MANUAL-") ? (
                                  <label className="flex items-center gap-2 text-xs">
                                    Category
                                    <select
                                      aria-label={`Category for ${criterion.criteria_id}`}
                                      value={criterion.category}
                                      onChange={(event) => {
                                        const selectedCategory = CRITERIA_CATEGORIES.find(
                                          (item) => item === event.target.value,
                                        );
                                        if (!selectedCategory) return;
                                        setCriteriaDirty(true);
                                        setCriteriaApproved(false);
                                        setCriteria((current) => current.map((item, position) => (
                                          position === index ? { ...item, category: selectedCategory } : item
                                        )));
                                      }}
                                      className="rounded border bg-background px-2 py-1"
                                    >
                                      {CRITERIA_CATEGORIES.map((item) => (
                                        <option key={item} value={item}>{item.replaceAll("_", " ")}</option>
                                      ))}
                                    </select>
                                  </label>
                                ) : null}
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${criterion.criteria_id}`}
                                onClick={() => removeCriterion(index)}
                              >
                                <Trash2Icon aria-hidden /> Delete
                              </Button>
                            </div>
                            {(["given", "when", "then"] as const).map((field) => (
                              <div key={field} className="space-y-1">
                                <label htmlFor={`criterion-${index}-${field}`} className="text-xs font-medium uppercase">{field}</label>
                                <Textarea
                                  id={`criterion-${index}-${field}`}
                                  value={criterion[field]}
                                  onChange={(event) => updateCriterion(index, field, event.target.value)}
                                  rows={2}
                                />
                              </div>
                            ))}
                            {criterion.unsupported_assumptions.length ? (
                              <p className="text-xs text-muted-foreground">
                                Assumptions requiring review: {criterion.unsupported_assumptions.join("; ")}
                              </p>
                            ) : null}
                          </section>
                        ) : null)}
                        {!criteria.some((item) => item.category === category) ? (
                          <p className="text-sm text-muted-foreground">No criteria in this category yet.</p>
                        ) : null}
                      </div>
                    </details>
              ))}
                {criteriaWarnings.length ? (
                  <ul aria-label="Validation warnings" className="list-disc space-y-1 rounded-md border border-warning/40 bg-warning/5 p-3 pl-7 text-sm">
                    {criteriaWarnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
                  </ul>
                ) : null}
                <Button type="button" variant="outline" onClick={addCriterion}>
                  <PlusIcon aria-hidden /> Add criterion
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={saveCriteriaEdits}
                    disabled={Boolean(busy) || !criteriaReady}
                  >
                    {busy === "save-criteria" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
                    Save changes as a new version
                  </Button>
                  {criteriaVersionId ? (
                    <span className="text-xs text-muted-foreground">Saved version {criteriaVersionId}</span>
                  ) : null}
                </div>
              </CardContent>
            ) : null}
          </Card>
        </>
      ) : null}
      {history.length ? (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer font-medium">
            Saved generation history · {history.length} session{history.length === 1 ? "" : "s"}
          </summary>
          <div className="mt-4 space-y-4">
            {history.map((saved) => (
              <section key={saved.session_id} className="space-y-2 border-l-2 pl-3">
                <h2 className="text-sm font-semibold">Session {saved.session_id}</h2>
                <p className="text-xs text-muted-foreground">
                  {saved.contexts.length} context version{saved.contexts.length === 1 ? "" : "s"} · {saved.status}
                </p>
                {saved.generations.map((generation) => (
                  <details key={generation.generation_run_id} className="rounded border p-2">
                    <summary className="cursor-pointer text-sm">
                      {generation.model_name} · {generation.status} · {generation.candidates.length} candidate version
                      {generation.candidates.length === 1 ? "" : "s"}
                    </summary>
                    {generation.error_message ? (
                      <p className="mt-2 text-xs text-danger">{generation.error_message}</p>
                    ) : null}
                    {approvalSummary(generation.generation_parameters) ? (
                      <p className="mt-2 text-xs text-success">
                        {approvalSummary(generation.generation_parameters)}
                      </p>
                    ) : null}
                    <ul className="mt-2 space-y-2 text-sm">
                      {generation.candidates.map((candidate) => (
                        <li key={candidate.candidate_id} className="rounded bg-muted/40 p-2">
                          <p>Candidate {candidate.candidate_number}{candidate.selected ? " · selected" : ""} · {candidate.candidate_status}: {candidate.user_story}</p>
                          {candidate.acceptance_criteria.length ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {candidate.acceptance_criteria.length} acceptance criterion versions saved
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </section>
            ))}
          </div>
        </details>
      ) : null}
    </PageContainer>
  );
}
