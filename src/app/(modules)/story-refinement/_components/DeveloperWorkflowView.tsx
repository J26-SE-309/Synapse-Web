"use client";

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  LoaderCircleIcon,
  RefreshCwIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { describeError } from "@/shared/api/gateway";
import { PageContainer } from "@/shared/components/PageContainer";
import { PageHeader } from "@/shared/components/PageHeader";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";

import {
  approveCandidate,
  confirmContext,
  detectAssumptions,
  editCriteria,
  editStory,
  evaluateCandidates,
  generateActors,
  generateCandidates,
  generateContext,
  generateCriteria,
  getContextDocuments,
  getRequirement,
  getRequirementHistory,
  getRequirements,
  regenerateCriteria,
  regenerateStory,
  rejectCandidate,
  selectCandidate as saveCandidateSelection,
  type AcceptanceCriterion,
  type ActorSuggestion,
  type AssumptionWarning,
  type CandidateEvaluation,
  type ProjectContext,
  type ProjectDocument,
  type Requirement,
  type SavedCandidate,
  type SavedSession,
  type StoryCandidate,
} from "../_lib/workflow-api";

const CRITERIA_CATEGORIES: AcceptanceCriterion["category"][] = [
  "happy_path",
  "negative",
  "edge_case",
  "security_concurrency_error",
  "failure_exception_handling",
];

const CATEGORY_LABELS: Record<AcceptanceCriterion["category"], string> = {
  happy_path: "Positive scenario",
  negative: "Negative scenario",
  edge_case: "Boundary scenario",
  security_concurrency_error: "Security / concurrency / error",
  failure_exception_handling: "Failure / exception",
};

const WARNING_LABELS: Record<AssumptionWarning["category"], string> = {
  unsupported_assumption: "Unsupported assumption",
  missing_information: "Missing information",
  requirement_conflict: "Requirement conflict",
};

interface SavedApprovedResult {
  candidateId: string;
  userStory: string;
  acceptanceCriteria: AcceptanceCriterion[];
  reviewer: string;
  notes: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseProjectContext(value: unknown): ProjectContext {
  if (!isRecord(value)) throw new Error("The generated context is not a JSON object.");
  const textField = (field: string): string => {
    const item = value[field];
    if (typeof item !== "string" || !item.trim()) {
      throw new Error(`The generated context is missing a valid ${field.replaceAll("_", " ")}.`);
    }
    return item;
  };
  const listField = (field: string): string[] => {
    const item = value[field];
    if (!Array.isArray(item) || !item.every((entry) => typeof entry === "string")) {
      throw new Error(`The generated context has an invalid ${field.replaceAll("_", " ")} list.`);
    }
    return item;
  };
  return {
    actor: textField("actor"),
    feature: textField("feature"),
    business_goal: textField("business_goal"),
    existing_system_context: textField("existing_system_context"),
    additional_constraints: listField("additional_constraints"),
    known_facts: listField("known_facts"),
    missing_information: listField("missing_information"),
    assumptions: listField("assumptions"),
  };
}

function parseContextText(value: string): ProjectContext {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("The saved context is not valid JSON and cannot be restored.");
  }
  return parseProjectContext(parsed);
}

function isCriteriaCategory(value: string): value is AcceptanceCriterion["category"] {
  return CRITERIA_CATEGORIES.some((category) => category === value);
}

function savedCriteria(candidate: SavedCandidate): AcceptanceCriterion[] {
  return candidate.acceptance_criteria.map((criterion) => {
    if (!isCriteriaCategory(criterion.category)) {
      throw new Error(`Saved criteria contain an unsupported category: ${criterion.category}.`);
    }
    return {
      criteria_id: criterion.criteria_id,
      category: criterion.category,
      given: criterion.given,
      when: criterion.when,
      then: criterion.then,
      unsupported_assumptions: [],
    };
  });
}

function toStoryCandidate(candidate: SavedCandidate): StoryCandidate {
  return {
    candidate_id: candidate.candidate_id,
    story_id: candidate.candidate_id,
    candidate_number: candidate.candidate_number,
    user_story: candidate.user_story,
    focus: candidate.focus,
    unsupported_assumptions: candidate.unsupported_assumptions,
  };
}

function evaluationCandidateIds(
  candidates: StoryCandidate[],
  criteriaVersions: Record<string, string>,
): string[] {
  return candidates.map((candidate) => (
    criteriaVersions[candidate.candidate_id] ?? candidate.candidate_id
  ));
}

function normalizeEvaluations(
  evaluations: CandidateEvaluation[],
  candidates: StoryCandidate[],
  criteriaVersions: Record<string, string>,
): CandidateEvaluation[] {
  return evaluations.map((evaluation) => {
    const candidate = candidates.find((item) => (
      item.candidate_id === evaluation.candidate_id
      || criteriaVersions[item.candidate_id] === evaluation.candidate_id
    ));
    return candidate ? { ...evaluation, candidate_id: candidate.candidate_id } : evaluation;
  });
}

function multiline(values: string[]): string {
  return values.join("\n");
}

function lines(value: string): string[] {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

function runApprovalReviewer(parameters: Record<string, unknown>): string | null {
  const approval = parameters.approval;
  if (!isRecord(approval) || typeof approval.reviewer !== "string") return null;
  return approval.reviewer;
}

export function DeveloperWorkflowView({
  initialRequirementId,
  initialStep = 1,
  initialCandidateId,
}: {
  initialRequirementId?: string;
  initialStep?: number;
  initialCandidateId?: string;
}) {
  const router = useRouter();
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [requirementsLoading, setRequirementsLoading] = useState(true);
  const [requirementsError, setRequirementsError] = useState("");
  const [requirementsReload, setRequirementsReload] = useState(0);
  const [requirementId, setRequirementId] = useState(initialRequirementId ?? "");
  const [requirement, setRequirement] = useState<Requirement | null>(null);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [documentsError, setDocumentsError] = useState("");
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [actors, setActors] = useState<ActorSuggestion[]>([]);
  const [selectedActor, setSelectedActor] = useState("");
  const [customActor, setCustomActor] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [aiContextId, setAiContextId] = useState("");
  const [confirmedContextId, setConfirmedContextId] = useState("");
  const [contextDraft, setContextDraft] = useState<ProjectContext | null>(null);
  const [confirmedContext, setConfirmedContext] = useState("");
  const [contextIsConfirmed, setContextIsConfirmed] = useState(false);
  const [candidates, setCandidates] = useState<StoryCandidate[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState(initialCandidateId ?? "");
  const [evaluations, setEvaluations] = useState<CandidateEvaluation[]>([]);
  const [criteriaByCandidate, setCriteriaByCandidate] = useState<Record<string, AcceptanceCriterion[]>>({});
  const [criteriaVersionByCandidate, setCriteriaVersionByCandidate] = useState<Record<string, string>>({});
  const [warningsByCandidate, setWarningsByCandidate] = useState<Record<string, AssumptionWarning[]>>({});
  const [storyDrafts, setStoryDrafts] = useState<Record<string, string>>({});
  const [storyFeedback, setStoryFeedback] = useState<Record<string, string>>({});
  const [criteriaFeedback, setCriteriaFeedback] = useState<Record<string, string>>({});
  const [editingCriteriaIds, setEditingCriteriaIds] = useState<Record<string, boolean>>({});
  const [editingStoryId, setEditingStoryId] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [decisionNotice, setDecisionNotice] = useState("");
  const [savedResult, setSavedResult] = useState<SavedApprovedResult | null>(null);
  const [step, setStep] = useState(Math.min(10, Math.max(1, initialStep)));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const autoActorRequirementId = useRef("");
  const autoCandidatesSessionId = useRef("");
  const autoCandidateEvaluationSessionId = useRef("");
  const autoCriteriaCandidateId = useRef("");
  const autoEvaluatedCandidateId = useRef("");
  const autoReviewEvaluationCandidateId = useRef("");

  const selectedCandidate = candidates.find((candidate) => candidate.candidate_id === selectedCandidateId) ?? null;
  const focusedCandidate = candidates.find((candidate) => candidate.candidate_id === initialCandidateId) ?? selectedCandidate;
  const selectedCriteria = selectedCandidate
    ? criteriaByCandidate[selectedCandidate.candidate_id] ?? []
    : [];
  const allCriteriaAvailable = candidates.length === 3
    && candidates.every((candidate) => Boolean(criteriaVersionByCandidate[candidate.candidate_id]));
  const allWarningsAvailable = allCriteriaAvailable
    && candidates.every((candidate) => warningsByCandidate[candidate.candidate_id] !== undefined);
  const currentEvaluation = useMemo(
    () => new Map(evaluations.map((evaluation) => [evaluation.candidate_id, evaluation])),
    [evaluations],
  );
  const focusedEvaluation = focusedCandidate
    ? currentEvaluation.get(focusedCandidate.candidate_id)
      ?? currentEvaluation.get(criteriaVersionByCandidate[focusedCandidate.candidate_id] ?? "")
    : undefined;

  const restoreSession = useCallback((sessions: SavedSession[]) => {
    const saved = sessions[0];
    if (!saved) {
      setStep(initialStep);
      return;
    }
    setSessionId(saved.session_id);
    setSelectedActor(saved.selected_actor ?? "");
    setContextIsConfirmed(saved.context_confirmation_status === "confirmed");
    setConfirmedContextId(saved.confirmed_context_id ?? "");
    setAiContextId(saved.ai_context_id ?? saved.contexts[0]?.context_id ?? "");
    const savedContext = saved.project_context ?? saved.contexts[saved.contexts.length - 1]?.content;
    if (savedContext) {
      try {
        const restored = parseContextText(savedContext);
        setContextDraft(restored);
        setConfirmedContext(saved.context_confirmation_status === "confirmed" ? savedContext : "");
      } catch (cause) {
        setError(describeError(cause));
      }
    }

    const candidatesByNumber = new Map<number, SavedCandidate[]>();
    for (const generation of saved.generations) {
      for (const candidate of generation.candidates) {
        if (candidate.candidate_status === "outdated" || candidate.candidate_status === "approved_outdated") continue;
        const versions = candidatesByNumber.get(candidate.candidate_number) ?? [];
        versions.push(candidate);
        candidatesByNumber.set(candidate.candidate_number, versions);
      }
    }
    const restoredCandidates: StoryCandidate[] = [];
    const restoredCriteria: Record<string, AcceptanceCriterion[]> = {};
    const restoredVersions: Record<string, string> = {};
    let hasApprovedCandidate = false;
    for (const number of [1, 2, 3]) {
      const versions = candidatesByNumber.get(number) ?? [];
      const latest = versions[versions.length - 1];
      if (!latest) continue;
      restoredCandidates.push(toStoryCandidate(latest));
      const matchingCriteria = [...versions].reverse().find(
        (candidate) => candidate.user_story === latest.user_story && candidate.acceptance_criteria.length > 0,
      );
      if (matchingCriteria) {
        restoredCriteria[latest.candidate_id] = savedCriteria(matchingCriteria);
        restoredVersions[latest.candidate_id] = matchingCriteria.candidate_id;
      }
      if (latest.selected) setSelectedCandidateId(latest.candidate_id);
      if (latest.candidate_status === "approved") {
        hasApprovedCandidate = true;
        const approval = [...saved.generations]
          .reverse()
          .map((generation) => runApprovalReviewer(generation.generation_parameters))
          .find((value) => value !== null);
        setSavedResult({
          candidateId: latest.candidate_id,
          userStory: latest.user_story,
          acceptanceCriteria: savedCriteria(latest),
          reviewer: approval ?? "Reviewer not recorded",
          notes: "",
        });
      }
    }
    setCandidates(restoredCandidates);
    setCriteriaByCandidate(restoredCriteria);
    setCriteriaVersionByCandidate(restoredVersions);
    if (initialCandidateId) setSelectedCandidateId(initialCandidateId);
    if (saved.context_confirmation_status !== "confirmed") setStep(2);
    else if (restoredCandidates.length !== 3) setStep(3);
    else setStep(hasApprovedCandidate ? 10 : Math.max(3, Math.min(9, initialStep)));
  }, [initialCandidateId, initialStep]);

  useEffect(() => {
    let active = true;
    void getRequirements()
      .then((items) => {
        if (!active) return;
        setRequirements(items);
        const preferred = items.find((item) => item.requirement_id === initialRequirementId);
        setRequirementId(preferred?.requirement_id ?? items[0]?.requirement_id ?? "");
        if (!items.length) setStep(1);
      })
      .catch((cause: unknown) => {
        if (active) setRequirementsError(describeError(cause));
      })
      .finally(() => {
        if (active) setRequirementsLoading(false);
      });
    return () => { active = false; };
  }, [initialRequirementId, requirementsReload]);

  useEffect(() => {
    if (!requirementId) return;
    let active = true;
    void getRequirement(requirementId)
      .then(async (item) => {
        if (!active) return;
        setRequirement(item);
        setDocumentsLoading(true);
        try {
          setDocuments(await getContextDocuments(item.project_id));
          setDocumentsError("");
        } catch (cause) {
          if (active) setDocumentsError(describeError(cause));
        } finally {
          if (active) setDocumentsLoading(false);
        }

        try {
          const history = await getRequirementHistory(item.requirement_id, item.project_id);
          if (active) restoreSession(history.sessions);
        } catch (cause) {
          if (active) setError(`Saved workflow history could not be loaded: ${describeError(cause)}`);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(`Requirement details could not be loaded: ${describeError(cause)}`);
      });
    return () => { active = false; };
  }, [requirementId, restoreSession]);

  function changeContextField(
    field: keyof ProjectContext,
    value: string,
  ) {
    setContextDraft((current) => {
      if (!current) return current;
      if (field === "additional_constraints" || field === "known_facts"
        || field === "missing_information" || field === "assumptions") {
        return { ...current, [field]: lines(value) };
      }
      return { ...current, [field]: value };
    });
  }

  async function perform(task: string, operation: () => Promise<void>) {
    setBusy(task);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy("");
    }
  }

  const requireWorkflow = useCallback((): {
    requirement: Requirement;
    context: string;
    actor: string;
    session: string;
    contextId: string;
  } => {
    if (!requirement) throw new Error("Select a validated requirement before continuing.");
    if (!sessionId || !confirmedContextId || !contextIsConfirmed || !confirmedContext) {
      throw new Error("Generate and confirm the project context before continuing.");
    }
    if (!selectedActor) throw new Error("Select an actor before continuing.");
    return {
      requirement,
      context: confirmedContext,
      actor: selectedActor,
      session: sessionId,
      contextId: confirmedContextId,
    };
  }, [confirmedContext, confirmedContextId, contextIsConfirmed, requirement, selectedActor, sessionId]);

  const makeCandidates = useCallback(async () => {
    const current = requireWorkflow();
    const response = await generateCandidates({
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      requirement: current.requirement.description,
      confirmed_context: current.context,
      selected_actor: current.actor,
      project_domain: current.requirement.project_domain,
    });
    if (response.candidates.length !== 3) {
      throw new Error("The service did not return exactly three story candidates.");
    }
    autoCandidateEvaluationSessionId.current = "";
    setCandidates(response.candidates);
    setSelectedCandidateId(response.candidates[0]?.candidate_id ?? "");
    setEvaluations([]);
    setCriteriaByCandidate({});
    setCriteriaVersionByCandidate({});
    setWarningsByCandidate({});
    setNotice("Three story candidates were generated and saved.");
  }, [requireWorkflow]);

  const suggestActors = useCallback(async (custom?: string) => {
    if (!requirement) throw new Error("Select a validated requirement first.");
    if (documentsError) throw new Error("Retry loading project information before generating actors.");
    const response = await generateActors({
      requirement: requirement.description,
      requirement_id: requirement.requirement_id,
      project_id: requirement.project_id,
      project_domain: requirement.project_domain,
      available_project_information: documents.map((document) => document.content),
      ...(custom ? { custom_actor: custom } : {}),
    });
    setActors(response.suggestions);
    setNotice(`${response.suggestions.length} actor suggestion${response.suggestions.length === 1 ? "" : "s"} loaded.`);
  }, [documents, documentsError, requirement]);

  useEffect(() => {
    if (
      step !== 2
      || !requirement
      || documentsLoading
      || documentsError
      || actors.length
      || busy
      || autoActorRequirementId.current === requirement.requirement_id
    ) return;
    autoActorRequirementId.current = requirement.requirement_id;
    setBusy("actors");
    setError("");
    setNotice("");
    void suggestActors()
      .catch((cause: unknown) => setError(describeError(cause)))
      .finally(() => setBusy(""));
  }, [actors.length, busy, documentsError, documentsLoading, requirement, step, suggestActors]);

  useEffect(() => {
    if (
      step !== 3
      || !contextIsConfirmed
      || !sessionId
      || candidates.length
      || busy
      || autoCandidatesSessionId.current === sessionId
    ) return;
    autoCandidatesSessionId.current = sessionId;
    setBusy("candidates");
    setError("");
    setNotice("");
    void makeCandidates()
      .catch((cause: unknown) => setError(describeError(cause)))
      .finally(() => setBusy(""));
  }, [busy, candidates.length, contextIsConfirmed, makeCandidates, sessionId, step]);

  useEffect(() => {
    if (
      step !== 3
      || candidates.length !== 3
      || evaluations.length
      || !sessionId
      || busy
      || autoCandidateEvaluationSessionId.current === sessionId
    ) return;
    autoCandidateEvaluationSessionId.current = sessionId;
    setBusy("evaluation");
    setError("");
    void Promise.resolve().then(() => {
      const current = requireWorkflow();
      return evaluateCandidates({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        confirmed_context: current.context,
        selected_actor: current.actor,
        candidate_ids: evaluationCandidateIds(candidates, criteriaVersionByCandidate),
      });
    })
      .then((response) => setEvaluations(normalizeEvaluations(response.evaluations, candidates, criteriaVersionByCandidate)))
      .catch((cause: unknown) => setError(`Stories were generated, but their quality scores could not be loaded: ${describeError(cause)}`))
      .finally(() => setBusy(""));
  }, [busy, candidates, criteriaVersionByCandidate, evaluations.length, requireWorkflow, sessionId, step]);

  async function makeContext() {
    if (!requirement) throw new Error("Select a validated requirement first.");
    if (!selectedActor) throw new Error("Select or enter an actor before generating context.");
    if (documentsError) throw new Error("Retry loading project information before generating context.");
    const response = await generateContext({
      requirement_id: requirement.requirement_id,
      project_id: requirement.project_id,
      requirement: requirement.description,
      project_documents: documents,
      selected_actor: selectedActor,
      project_domain: requirement.project_domain,
    });
    const parsed = parseContextText(response.generated_context);
    setSessionId(response.session_id);
    setAiContextId(response.context_id);
    setConfirmedContextId("");
    setContextDraft(parsed);
    setConfirmedContext("");
    setContextIsConfirmed(false);
    setNotice("AI context generated. Review and edit every field before confirming it.");
  }

  async function confirmProjectContext() {
    if (!requirement || !sessionId || !aiContextId || !contextDraft || !selectedActor) {
      throw new Error("Generate context and choose an actor before confirming.");
    }
    if (contextDraft.actor !== selectedActor) {
      throw new Error("The context actor must match the selected actor.");
    }
    const serialized = JSON.stringify(contextDraft);
    const response = await confirmContext({
      requirement_id: requirement.requirement_id,
      project_id: requirement.project_id,
      session_id: sessionId,
      context_id: aiContextId,
      confirmed_context: serialized,
      selected_actor: selectedActor,
      structured_context: contextDraft,
    });
    setConfirmedContext(response.confirmed_context);
    setConfirmedContextId(response.context_id);
    setContextIsConfirmed(true);
    setNotice("Developer-confirmed context saved as a separate version.");
  }

  async function runEvaluation() {
    const current = requireWorkflow();
    if (candidates.length !== 3) throw new Error("Generate exactly three candidates first.");
    const response = await evaluateCandidates({
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      confirmed_context: current.context,
      selected_actor: current.actor,
      candidate_ids: evaluationCandidateIds(candidates, criteriaVersionByCandidate),
    });
    setEvaluations(normalizeEvaluations(response.evaluations, candidates, criteriaVersionByCandidate));
    setStep(4);
    setNotice("Rule-based and semantic scores were saved. Ranking does not approve a candidate.");
  }

  useEffect(() => {
    if (
      step !== 4
      || !initialCandidateId
      || !focusedCandidate
      || currentEvaluation.has(focusedCandidate.candidate_id)
      || currentEvaluation.has(criteriaVersionByCandidate[focusedCandidate.candidate_id] ?? "")
      || busy
      || autoEvaluatedCandidateId.current === focusedCandidate.candidate_id
    ) return;
    autoEvaluatedCandidateId.current = focusedCandidate.candidate_id;
    setBusy("evaluation");
    setError("");
    setNotice("");
    void Promise.resolve().then(() => {
      const current = requireWorkflow();
      return evaluateCandidates({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        confirmed_context: current.context,
        selected_actor: current.actor,
        candidate_ids: evaluationCandidateIds(candidates, criteriaVersionByCandidate),
      });
    })
      .then((response) => {
        setEvaluations(normalizeEvaluations(response.evaluations, candidates, criteriaVersionByCandidate));
        setNotice("The selected story's quality score is ready.");
      })
      .catch((cause: unknown) => setError(describeError(cause)))
      .finally(() => setBusy(""));
  }, [busy, candidates, currentEvaluation, criteriaVersionByCandidate, focusedCandidate, initialCandidateId, requireWorkflow, step]);

  useEffect(() => {
    if (
      (step !== 9 && step !== 10)
      || candidates.length !== 3
      || !selectedCandidate
      || currentEvaluation.has(selectedCandidate.candidate_id)
      || currentEvaluation.has(criteriaVersionByCandidate[selectedCandidate.candidate_id] ?? "")
      || busy
      || autoReviewEvaluationCandidateId.current === selectedCandidate.candidate_id
    ) return;
    autoReviewEvaluationCandidateId.current = selectedCandidate.candidate_id;
    setBusy("evaluation");
    setError("");
    void Promise.resolve().then(() => {
      const current = requireWorkflow();
      return evaluateCandidates({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        confirmed_context: current.context,
        selected_actor: current.actor,
        candidate_ids: evaluationCandidateIds(candidates, criteriaVersionByCandidate),
      });
    })
      .then((response) => setEvaluations(normalizeEvaluations(response.evaluations, candidates, criteriaVersionByCandidate)))
      .catch((cause: unknown) => setError(`The selected story's quality score could not be loaded: ${describeError(cause)}`))
      .finally(() => setBusy(""));
  }, [busy, candidates, criteriaVersionByCandidate, currentEvaluation, requireWorkflow, selectedCandidate, step]);

  const selectPersistedCandidate = useCallback(async (candidate: StoryCandidate) => {
    const current = requireWorkflow();
    return saveCandidateSelection({
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      candidate_id: candidate.candidate_id,
      confirmed_context: current.context,
      selected_user_story: candidate.user_story,
      focus: candidate.focus || "developer-selected candidate",
      unsupported_assumptions: candidate.unsupported_assumptions,
    });
  }, [requireWorkflow]);

  async function makeCriteriaForAll() {
    const current = requireWorkflow();
    if (candidates.length !== 3) throw new Error("Generate exactly three candidates first.");
    const latestCriteriaVersions = { ...criteriaVersionByCandidate };
    for (const candidate of candidates) {
      if (latestCriteriaVersions[candidate.candidate_id]) continue;
      const selected = await selectPersistedCandidate(candidate);
      const result = await generateCriteria(selected.candidate_id, {
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        candidate_id: selected.candidate_id,
        requirement: current.requirement.description,
        confirmed_context: current.context,
        selected_user_story: candidate.user_story,
        selected_actor: current.actor,
        project_domain: current.requirement.project_domain,
      });
      setCriteriaByCandidate((value) => ({
        ...value,
        [candidate.candidate_id]: result.acceptance_criteria,
      }));
      setCriteriaVersionByCandidate((value) => ({
        ...value,
        [candidate.candidate_id]: result.criteria_version_id,
      }));
      latestCriteriaVersions[candidate.candidate_id] = result.criteria_version_id;
    }
    let evaluationNotice = "";
    try {
      const evaluation = await evaluateCandidates({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        confirmed_context: current.context,
        selected_actor: current.actor,
        candidate_ids: evaluationCandidateIds(candidates, latestCriteriaVersions),
      });
      setEvaluations(evaluation.evaluations);
    } catch (cause) {
      evaluationNotice = `Criteria were saved, but quality scores could not be refreshed: ${describeError(cause)}`;
    }
    setStep(5);
    setNotice(evaluationNotice || "Acceptance criteria were generated independently for each candidate.");
  }

  const makeCriteriaForCandidate = useCallback(async (candidate: StoryCandidate) => {
    const current = requireWorkflow();
    const selected = await selectPersistedCandidate(candidate);
    const result = await generateCriteria(selected.candidate_id, {
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      candidate_id: selected.candidate_id,
      requirement: current.requirement.description,
      confirmed_context: current.context,
      selected_user_story: candidate.user_story,
      selected_actor: current.actor,
      project_domain: current.requirement.project_domain,
    });
    const versions = {
      ...criteriaVersionByCandidate,
      [candidate.candidate_id]: result.criteria_version_id,
    };
    setCriteriaByCandidate((value) => ({ ...value, [candidate.candidate_id]: result.acceptance_criteria }));
    setCriteriaVersionByCandidate(versions);
    setNotice(`Acceptance criteria for candidate ${candidate.candidate_number} were saved.`);
  }, [criteriaVersionByCandidate, requireWorkflow, selectPersistedCandidate]);

  useEffect(() => {
    if (
      step !== 5
      || !initialCandidateId
      || !focusedCandidate
      || (criteriaByCandidate[focusedCandidate.candidate_id]?.length ?? 0) > 0
      || busy
      || autoCriteriaCandidateId.current === focusedCandidate.candidate_id
    ) return;
    autoCriteriaCandidateId.current = focusedCandidate.candidate_id;
    setBusy(`criteria-${focusedCandidate.candidate_number}`);
    setError("");
    setNotice("");
    void makeCriteriaForCandidate(focusedCandidate)
      .catch((cause: unknown) => setError(describeError(cause)))
      .finally(() => setBusy(""));
  }, [busy, criteriaByCandidate, focusedCandidate, initialCandidateId, makeCriteriaForCandidate, step]);

  async function generateCriteriaAndOpen(candidate: StoryCandidate) {
    await makeCriteriaForCandidate(candidate);
    router.push(
      `/story-refinement/acceptance-criteria?requirementId=${encodeURIComponent(requirementId)}&candidateId=${encodeURIComponent(candidate.candidate_id)}`,
    );
  }

  async function showCandidateWarnings(candidate: StoryCandidate) {
    const current = requireWorkflow();
    const versionId = criteriaVersionByCandidate[candidate.candidate_id];
    const criteria = criteriaByCandidate[candidate.candidate_id] ?? [];
    if (!versionId || !criteria.length) throw new Error("Generate acceptance criteria for this candidate first.");
    const response = await detectAssumptions({
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      candidate_id: versionId,
      requirement: current.requirement.description,
      confirmed_context: current.context,
      selected_actor: current.actor,
      user_story: candidate.user_story,
      acceptance_criteria: criteria,
    });
    setWarningsByCandidate((value) => ({ ...value, [candidate.candidate_id]: response.warnings }));
    setStep(6);
    setNotice("Assumption warnings were loaded for the selected story.");
  }

  async function runAssumptionDetection() {
    const current = requireWorkflow();
    for (const candidate of candidates) {
      const versionId = criteriaVersionByCandidate[candidate.candidate_id];
      const criteria = criteriaByCandidate[candidate.candidate_id] ?? [];
      if (!versionId || !criteria.length) {
        throw new Error(`Generate acceptance criteria for candidate ${candidate.candidate_number} first.`);
      }
      const response = await detectAssumptions({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        candidate_id: versionId,
        requirement: current.requirement.description,
        confirmed_context: current.context,
        selected_actor: current.actor,
        user_story: candidate.user_story,
        acceptance_criteria: criteria,
      });
      setWarningsByCandidate((value) => ({ ...value, [candidate.candidate_id]: response.warnings }));
    }
    setStep(6);
    setNotice("Assumption warnings were saved for each candidate.");
  }

  function resetRequirementWorkflow() {
    setRequirement(null);
    setStep(1);
    autoActorRequirementId.current = "";
    autoCandidatesSessionId.current = "";
    autoCandidateEvaluationSessionId.current = "";
    autoCriteriaCandidateId.current = "";
    autoEvaluatedCandidateId.current = "";
    autoReviewEvaluationCandidateId.current = "";
    setError("");
    setNotice("");
    setActors([]);
    setSelectedActor("");
    setSessionId("");
    setAiContextId("");
    setConfirmedContextId("");
    setContextDraft(null);
    setConfirmedContext("");
    setContextIsConfirmed(false);
    setCandidates([]);
    setSelectedCandidateId("");
    setEvaluations([]);
    setCriteriaByCandidate({});
    setCriteriaVersionByCandidate({});
    setWarningsByCandidate({});
    setStoryDrafts({});
    setStoryFeedback({});
    setCriteriaFeedback({});
    setReviewer("");
    setReviewNotes("");
    setSavedResult(null);
    setDecisionNotice("");
    setDocuments([]);
    setDocumentsError("");
    setDocumentsLoading(false);
  }

  async function saveStoryRevision(candidate: StoryCandidate, regenerate: boolean) {
    const current = requireWorkflow();
    const story = storyDrafts[candidate.candidate_id] ?? candidate.user_story;
    const feedback = storyFeedback[candidate.candidate_id] ?? "";
    if (regenerate && !feedback.trim()) throw new Error("Enter developer feedback before regenerating this story.");
    const body = {
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      candidate_id: candidate.candidate_id,
      confirmed_context: current.context,
      selected_actor: current.actor,
      user_story: story,
      feedback,
    };
    const response = regenerate
      ? await regenerateStory(candidate.candidate_id, body)
      : await editStory(candidate.candidate_id, body);
    const revised: StoryCandidate = { ...candidate, candidate_id: response.candidate_id, story_id: response.candidate_id, user_story: response.user_story };
    const nextCandidates = candidates.map((item) => (
      item.candidate_id === candidate.candidate_id ? revised : item
    ));
    setCandidates(nextCandidates);
    setSelectedCandidateId(response.candidate_id);
    setStoryDrafts((value) => {
      const next = { ...value };
      delete next[candidate.candidate_id];
      return next;
    });
    setCriteriaByCandidate((value) => {
      const next = { ...value };
      delete next[candidate.candidate_id];
      return next;
    });
    setCriteriaVersionByCandidate((value) => {
      const next = { ...value };
      delete next[candidate.candidate_id];
      return next;
    });
    setWarningsByCandidate((value) => {
      const next = { ...value };
      delete next[candidate.candidate_id];
      next[response.candidate_id] = response.warnings;
      return next;
    });
    try {
      const evaluation = await evaluateCandidates({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        confirmed_context: current.context,
        selected_actor: current.actor,
        candidate_ids: evaluationCandidateIds(nextCandidates, {}),
      });
      setEvaluations(evaluation.evaluations);
      setNotice("Story revision saved, quality was re-evaluated, and assumption detection was rerun.");
    } catch (cause) {
      setNotice(`Story revision saved, but the updated quality ranking could not be loaded: ${describeError(cause)}`);
    }
  }

  async function saveCriteriaRevision(candidate: StoryCandidate, regenerate: boolean) {
    const current = requireWorkflow();
    const criteria = criteriaByCandidate[candidate.candidate_id] ?? [];
    const feedback = criteriaFeedback[candidate.candidate_id] ?? "";
    if (!criteria.length) throw new Error("Generate acceptance criteria for this candidate first.");
    if (regenerate && !feedback.trim()) throw new Error("Enter developer feedback before regenerating criteria.");
    const selected = await selectPersistedCandidate(candidate);
    const body = {
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      context_id: current.contextId,
      candidate_id: selected.candidate_id,
      confirmed_context: current.context,
      selected_actor: current.actor,
      selected_user_story: candidate.user_story,
      acceptance_criteria: criteria,
      feedback,
    };
    const response = regenerate
      ? await regenerateCriteria(selected.candidate_id, body)
      : await editCriteria(selected.candidate_id, body);
    setCriteriaByCandidate((value) => ({ ...value, [candidate.candidate_id]: response.acceptance_criteria }));
    setCriteriaVersionByCandidate((value) => ({ ...value, [candidate.candidate_id]: response.candidate_id }));
    setWarningsByCandidate((value) => ({ ...value, [candidate.candidate_id]: response.warnings }));
    try {
      const evaluation = await evaluateCandidates({
        requirement_id: current.requirement.requirement_id,
        project_id: current.requirement.project_id,
        session_id: current.session,
        context_id: current.contextId,
        confirmed_context: current.context,
        selected_actor: current.actor,
        candidate_ids: evaluationCandidateIds(candidates, {
          ...criteriaVersionByCandidate,
          [candidate.candidate_id]: response.candidate_id,
        }),
      });
      setEvaluations(evaluation.evaluations);
      setNotice(regenerate
        ? "Acceptance criteria regenerated, saved as a new version, and candidate quality was re-evaluated."
        : "Acceptance-criteria edits saved as a new version, and candidate quality was re-evaluated.");
    } catch (cause) {
      setNotice(`Criteria revision saved, but the updated quality ranking could not be loaded: ${describeError(cause)}`);
    }
  }

  async function makeReviewDecision(decision: "approved" | "rejected") {
    const current = requireWorkflow();
    if (!selectedCandidate) throw new Error("Select a candidate to review.");
    const criteriaVersionId = criteriaVersionByCandidate[selectedCandidate.candidate_id];
    if (!criteriaVersionId) throw new Error("Generate and save acceptance criteria before review.");
    if (!reviewer.trim()) throw new Error("Enter the developer or reviewer name.");
    const request = {
      requirement_id: current.requirement.requirement_id,
      project_id: current.requirement.project_id,
      session_id: current.session,
      criteria_version_id: criteriaVersionId,
      reviewer: reviewer.trim(),
      notes: reviewNotes,
    };
    if (decision === "rejected") {
      const result = await rejectCandidate(request);
      setDecisionNotice(`Candidate rejected and recorded by ${result.reviewer}.`);
      return;
    }
    const result = await approveCandidate(request);
    const localSaved: SavedApprovedResult = {
      candidateId: result.criteria_version_id,
      userStory: selectedCandidate.user_story,
      acceptanceCriteria: selectedCriteria,
      reviewer: result.reviewer,
      notes: reviewNotes,
    };
    setSavedResult(localSaved);
    setStep(10);
    try {
      const history = await getRequirementHistory(
        current.requirement.requirement_id,
        current.requirement.project_id,
      );
      const savedCandidate = history.sessions
        .flatMap((session) => session.generations)
        .flatMap((generation) => generation.candidates)
        .find((candidate) => (
          candidate.candidate_id === result.criteria_version_id
          && candidate.candidate_status === "approved"
        ));
      if (savedCandidate) {
        setSavedResult({
          candidateId: savedCandidate.candidate_id,
          userStory: savedCandidate.user_story,
          acceptanceCriteria: savedCriteria(savedCandidate),
          reviewer: result.reviewer,
          notes: reviewNotes,
        });
        setNotice("Approved story and acceptance criteria were reloaded from saved workflow history.");
      } else {
        setNotice("Approval was recorded. The saved version will appear in workflow history after refresh.");
      }
    } catch (cause) {
      setNotice(`Approval was recorded; history could not be refreshed: ${describeError(cause)}`);
    }
  }

  async function reloadDocuments() {
    if (!requirement) return;
    setDocumentsLoading(true);
    setDocumentsError("");
    try {
      setDocuments(await getContextDocuments(requirement.project_id));
    } catch (cause) {
      setDocumentsError(describeError(cause));
    } finally {
      setDocumentsLoading(false);
    }
  }

  function renderCriteria(candidate: StoryCandidate, disabled = false, editable = false) {
    const criteria = criteriaByCandidate[candidate.candidate_id] ?? [];
    return (
      <div className="space-y-3">
        {criteria.length ? criteria.map((criterion, index) => (
          <section key={`${candidate.candidate_id}-${criterion.criteria_id}`} className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{CATEGORY_LABELS[criterion.category]}</Badge>
                <span className="text-xs text-muted-foreground">{criterion.criteria_id}</span>
              </div>
              {editable ? (() => {
                const editKey = `${candidate.candidate_id}:${criterion.criteria_id}`;
                const isEditing = Boolean(editingCriteriaIds[editKey]);
                return (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      if (!isEditing) {
                        setEditingCriteriaIds((value) => ({ ...value, [editKey]: true }));
                        return;
                      }
                      void perform(`save-criteria-${candidate.candidate_number}`, async () => {
                        await saveCriteriaRevision(candidate, false);
                        setEditingCriteriaIds((value) => ({ ...value, [editKey]: false }));
                      });
                    }}
                  >
                    {isEditing ? "Save criterion" : "Edit"}
                  </Button>
                );
              })() : null}
            </div>
            {(["given", "when", "then"] as const).map((field) => (
              <div key={field} className="space-y-1">
                <label className="text-xs font-medium uppercase" htmlFor={`${candidate.candidate_id}-${index}-${field}`}>
                  {field}
                </label>
                <Textarea
                  id={`${candidate.candidate_id}-${index}-${field}`}
                  value={criterion[field]}
                  disabled={disabled && !editingCriteriaIds[`${candidate.candidate_id}:${criterion.criteria_id}`]}
                  rows={2}
                  onChange={(event) => {
                    setCriteriaByCandidate((value) => ({
                      ...value,
                      [candidate.candidate_id]: criteria.map((item, position) => (
                        position === index ? { ...item, [field]: event.target.value } : item
                      )),
                    }));
                  }}
                />
              </div>
            ))}
          </section>
        )) : (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            No saved acceptance criteria for this candidate yet.
          </p>
        )}
      </div>
    );
  }

  function renderCandidateSelector() {
    return (
      <fieldset className="grid gap-3 md:grid-cols-3">
        <legend className="mb-2 text-sm font-medium">Choose a candidate; ranking never approves automatically.</legend>
        {candidates.map((candidate) => (
          <label key={candidate.candidate_id} className="flex cursor-pointer gap-3 rounded-md border p-3 hover:bg-muted/30">
            <input
              type="radio"
              name="selected-story-candidate"
              checked={selectedCandidateId === candidate.candidate_id}
              onChange={() => setSelectedCandidateId(candidate.candidate_id)}
              aria-label={`Select candidate ${candidate.candidate_number}`}
              className="mt-1 size-4 accent-primary"
            />
            <span className="min-w-0 text-sm">
              <span className="font-semibold">Candidate {candidate.candidate_number}</span>
              <span className="mt-1 block">{candidate.user_story}</span>
            </span>
          </label>
        ))}
      </fieldset>
    );
  }

  function stepContent() {
    if (step === 1) {
      return (
        <Card>
          <CardHeader>
            <CardTitle>1. Select a validated requirement</CardTitle>
            <CardDescription>Only requirements validated by the existing requirements API are listed.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {requirementsLoading ? <p role="status">Loading validated requirements…</p> : null}
            {requirementsError ? (
              <div role="alert" className="space-y-2 text-sm text-danger">
                <p>Validated requirements could not be loaded: {requirementsError}</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setRequirementsLoading(true);
                    setRequirementsError("");
                    setRequirementsReload((value) => value + 1);
                  }}
                >
                  Retry
                </Button>
              </div>
            ) : null}
            {!requirementsLoading && !requirementsError && !requirements.length ? (
              <div className="rounded-md border border-dashed p-5 text-sm text-muted-foreground">
                No validated requirements are available. Add or validate a real requirement before using AI generation.
              </div>
            ) : null}
            {requirements.length ? (
              <div className="space-y-2">
                <label htmlFor="validated-requirement" className="text-sm font-medium">Validated requirement</label>
                <select
                  id="validated-requirement"
                  value={requirementId}
                  onChange={(event) => {
                    resetRequirementWorkflow();
                    setRequirementId(event.target.value);
                  }}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {requirements.map((item) => (
                    <option key={item.requirement_id} value={item.requirement_id}>
                      {item.title} — {item.requirement_id}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {requirement ? (
              <section className="space-y-2 rounded-md border bg-muted/20 p-4" aria-label="Requirement details">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-base font-semibold">{requirement.title}</h2>
                  <Badge variant="secondary">{requirement.validation_status}</Badge>
                </div>
                <p className="whitespace-pre-wrap text-sm">{requirement.description}</p>
                <dl className="grid gap-2 text-xs sm:grid-cols-2">
                  <div><dt className="font-medium">Requirement ID</dt><dd className="break-all font-mono">{requirement.requirement_id}</dd></div>
                  <div><dt className="font-medium">Project domain</dt><dd>{requirement.project_domain || "Not provided"}</dd></div>
                </dl>
              </section>
            ) : null}
            <div className="flex justify-end">
              <Button type="button" onClick={() => setStep(2)} disabled={!requirement || Boolean(error)}>
                Actor and context <ArrowRightIcon aria-hidden />
              </Button>
            </div>
          </CardContent>
        </Card>
      );
    }

    if (step === 2) {
      return (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Selected validated requirement</CardTitle>
              <CardDescription>Actors and project context are grounded in this requirement and the project information below.</CardDescription>
            </CardHeader>
            <CardContent>
              {requirement ? (
                <section className="rounded-lg border bg-muted/20 p-4" aria-label="Requirement details">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-muted-foreground">{requirement.requirement_id}</p>
                      <h2 className="mt-1 text-base font-semibold">{requirement.title}</h2>
                    </div>
                    <Badge variant="secondary">{requirement.validation_status}</Badge>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{requirement.description}</p>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Project domain: {requirement.project_domain || "Not provided"}
                  </p>
                </section>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid items-stretch gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>1. Choose a related actor</CardTitle>
                <CardDescription>Suggestions are generated automatically when this page opens. Select one or use a custom actor.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {documentsError ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p role="alert" className="text-sm text-danger">Project information could not be loaded: {documentsError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => void reloadDocuments()}>
                      Retry project information
                    </Button>
                  </div>
                ) : null}
                {actors.length ? (
                  <div className="grid gap-3">
                  {actors.map((actor) => (
                    <label key={`${actor.actor_type}-${actor.name}`} className={`cursor-pointer rounded-md border p-3 ${selectedActor === actor.name ? "border-primary bg-primary/5" : ""}`}>
                      <span className="flex gap-3">
                        <input
                          type="radio"
                          name="selected-actor"
                          checked={selectedActor === actor.name}
                          onChange={() => {
                            setSelectedActor(actor.name);
                            setContextDraft(null);
                            setContextIsConfirmed(false);
                            setConfirmedContext("");
                          }}
                          className="mt-1 size-4 accent-primary"
                        />
                        <span className="space-y-1 text-sm">
                          <span className="block font-semibold">{actor.name}</span>
                          <Badge variant="outline">{actor.actor_type === "direct_user" ? "Direct user" : "Indirect stakeholder"}</Badge>
                          <span className="block text-muted-foreground">{actor.explanation}</span>
                          {actor.evidence.length ? <span className="block text-xs">Evidence: {actor.evidence.join("; ")}</span> : null}
                        </span>
                      </span>
                    </label>
                  ))}
                  </div>
                ) : (
                  <p role={busy === "actors" ? "status" : undefined} className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                    {busy === "actors"
                      ? "Generating actors from the selected requirement…"
                      : "No actor suggestions are available yet. Check the error message above or retry project information."}
                  </p>
                )}
                {selectedActor ? (
                  <p className="rounded-md bg-primary/5 p-3 text-sm">Selected actor: <strong>{selectedActor}</strong></p>
                ) : null}
                <div className="space-y-2 border-t pt-4">
                  <label htmlFor="custom-actor" className="text-sm font-medium">Add a custom actor</label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      id="custom-actor"
                      value={customActor}
                      maxLength={200}
                      onChange={(event) => setCustomActor(event.target.value)}
                      placeholder="Actor named by the product team"
                      className="min-w-48 flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!customActor.trim()}
                      onClick={() => {
                        setSelectedActor(customActor.trim());
                        setContextDraft(null);
                        setContextIsConfirmed(false);
                        setConfirmedContext("");
                      }}
                    >
                      Use custom actor
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>2. Generate and review project context</CardTitle>
                <CardDescription>Context appears here after an actor is selected. Review and confirm it before continuing.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {documentsLoading ? "Loading project information…" : `${documents.length} project document${documents.length === 1 ? "" : "s"} available`}
                  </p>
                  {documentsError ? <Badge variant="outline">Project information unavailable</Badge> : null}
                </div>
                <Button
                  type="button"
                  className="w-full"
                  disabled={Boolean(busy) || !selectedActor || Boolean(documentsError)}
                  onClick={() => void perform("context", makeContext)}
                >
                  {busy === "context" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
                  Generate project context
                </Button>
                {contextDraft ? (
                  <div className="space-y-3 border-t pt-4">
                    <p className="text-sm font-medium">Review and edit generated context</p>
                    {([
                      ["actor", "User / Actor", contextDraft.actor],
                      ["feature", "Feature / Module", contextDraft.feature],
                      ["business_goal", "Business Goal", contextDraft.business_goal],
                      ["existing_system_context", "Existing System Context", contextDraft.existing_system_context],
                      ["additional_constraints", "Additional Constraints", multiline(contextDraft.additional_constraints)],
                      ["known_facts", "Known Facts", multiline(contextDraft.known_facts)],
                      ["missing_information", "Missing Information", multiline(contextDraft.missing_information)],
                      ["assumptions", "Assumptions", multiline(contextDraft.assumptions)],
                    ] as const).map(([field, label, value]) => (
                      <div key={field} className="space-y-1">
                        <label htmlFor={`context-${field}`} className="text-xs font-medium">{label}</label>
                        <Textarea
                          id={`context-${field}`}
                          value={value}
                          disabled={contextIsConfirmed}
                          rows={field === "existing_system_context" ? 4 : 2}
                          onChange={(event) => changeContextField(field, event.target.value)}
                        />
                      </div>
                    ))}
                    {contextIsConfirmed ? (
                      <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2Icon aria-hidden /> Context confirmed and versioned.</p>
                    ) : (
                      <Button type="button" disabled={Boolean(busy)} onClick={() => void perform("confirm-context", confirmProjectContext)}>
                        Confirm project context
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                    {selectedActor
                      ? "Generate project context to see the requirement details in context."
                      : "Select or add an actor to generate project context."}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={() => setStep(1)}><ArrowLeftIcon aria-hidden /> Requirements</Button>
            <Button
              type="button"
              onClick={() => router.push(`/story-refinement/candidates?requirementId=${encodeURIComponent(requirementId)}`)}
              disabled={!contextIsConfirmed}
            >
              Confirm and continue <ArrowRightIcon aria-hidden />
            </Button>
          </div>
        </div>
      );
    }

    if (step === 3) {
      return (
        <Card>
          <CardHeader>
            <CardTitle>{candidates.length ? "Generated three story candidates" : "3. Generate three story candidates"}</CardTitle>
            <CardDescription>Generation uses only the confirmed context and selected actor. No candidate is automatically selected for approval.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!contextIsConfirmed ? <p className="text-sm text-warning">Confirm project context before generating candidates.</p> : null}
            {candidates.length ? (
              <>
                <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {candidates.map((candidate) => {
                    const evaluation = currentEvaluation.get(candidate.candidate_id);
                    const scorePercent = evaluation ? Math.round(evaluation.combined_score * 100) : null;
                    return (
                      <section key={candidate.candidate_id} className="flex h-full flex-col gap-4 rounded-lg border p-4">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h2 className="text-sm font-semibold">Candidate {candidate.candidate_number}</h2>
                            <Badge variant={evaluation ? "secondary" : "outline"}>
                              {evaluation
                                ? `Rank ${evaluation.rank} of 3`
                                : busy === "evaluation" ? "Scoring" : "Not evaluated"}
                            </Badge>
                          </div>
                          {editingStoryId === candidate.candidate_id ? (
                            <Textarea
                              className="mt-3"
                              aria-label={`Edit candidate ${candidate.candidate_number}`}
                              value={storyDrafts[candidate.candidate_id] ?? candidate.user_story}
                              rows={5}
                              onChange={(event) => setStoryDrafts((value) => ({
                                ...value,
                                [candidate.candidate_id]: event.target.value,
                              }))}
                            />
                          ) : (
                            <p className="mt-3 text-sm leading-relaxed">{candidate.user_story}</p>
                          )}
                        </div>
                        <div className="space-y-2 border-t pt-3">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="font-medium">Mean quality score</span>
                            <span className="font-semibold tabular-nums">
                              {scorePercent === null ? (busy === "evaluation" ? "Calculating…" : "Not evaluated") : `${scorePercent}%`}
                            </span>
                          </div>
                          {scorePercent !== null ? (
                            <div
                              role="progressbar"
                              aria-label={`Candidate ${candidate.candidate_number} mean quality score`}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={scorePercent}
                              className="h-2 overflow-hidden rounded-full bg-muted"
                            >
                              <div className="h-full rounded-full bg-primary" style={{ width: `${scorePercent}%` }} />
                            </div>
                          ) : null}
                        </div>
                        <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">
                          {editingStoryId === candidate.candidate_id ? (
                            <>
                              <Button
                                type="button"
                                disabled={Boolean(busy) || !(storyDrafts[candidate.candidate_id] ?? candidate.user_story).trim()}
                                onClick={() => void perform(`edit-story-${candidate.candidate_number}`, async () => {
                                  await saveStoryRevision(candidate, false);
                                  setEditingStoryId("");
                                })}
                              >
                                Save edit
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                disabled={Boolean(busy)}
                                onClick={() => {
                                  setEditingStoryId("");
                                  setStoryDrafts((value) => {
                                    const next = { ...value };
                                    delete next[candidate.candidate_id];
                                    return next;
                                  });
                                }}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() => setEditingStoryId(candidate.candidate_id)}
                            >
                              Edit story
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            disabled={Boolean(busy)}
                            onClick={() => router.push(
                              `/story-refinement/evaluation?requirementId=${encodeURIComponent(requirementId)}&candidateId=${encodeURIComponent(candidate.candidate_id)}`,
                            )}
                          >
                            Quality evaluation
                          </Button>
                          <Button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => void perform(`criteria-${candidate.candidate_number}`, () => generateCriteriaAndOpen(candidate))}
                          >
                            Generate acceptance criteria
                          </Button>
                        </div>
                      </section>
                    );
                  })}
                </div>
                <div className="flex justify-end border-t pt-4">
                  <Button type="button" variant="outline" disabled={Boolean(busy) || !contextIsConfirmed} onClick={() => void perform("candidates", makeCandidates)}>
                    {busy === "candidates" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
                    Regenerate three candidates
                  </Button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">No story candidates are saved yet.</p>
                <Button type="button" disabled={Boolean(busy) || !contextIsConfirmed} onClick={() => void perform("candidates", makeCandidates)}>
                  {busy === "candidates" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
                  Generate three candidates
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (step === 4) {
      return (
        <Card>
          <CardHeader>
            <CardTitle>{focusedCandidate ? `Quality score · Candidate ${focusedCandidate.candidate_number}` : "4. Quality scores and ranking"}</CardTitle>
            <CardDescription>
              {focusedCandidate
                ? "Review the selected requirement, story, and quality dimensions."
                : "Equal-weight hybrid scores combine deterministic checks and semantic evaluation across six dimensions."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {focusedCandidate ? (
              <section className="space-y-4">
                {requirement ? (
                  <div className="rounded-md border bg-muted/20 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Requirement</p>
                    <h2 className="mt-1 font-semibold">{requirement.title}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{requirement.description}</p>
                  </div>
                ) : null}
                <div className="rounded-md border p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Selected user story</p>
                  <p className="mt-2 text-sm leading-relaxed">{focusedCandidate.user_story}</p>
                </div>
                <section className="space-y-2 rounded-lg border border-warning/30 bg-warning/5 p-4">
                  <h2 className="text-sm font-semibold">Unsupported assumptions</h2>
                  {focusedCandidate.unsupported_assumptions.length ? (
                    <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                      {focusedCandidate.unsupported_assumptions.map((assumption, index) => (
                        <li key={`${index}-${assumption}`}>{assumption}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No unsupported assumptions were returned for this story.</p>
                  )}
                </section>
                {focusedEvaluation ? (() => {
                  const evaluation = focusedEvaluation;
                  const scorePercent = Math.round(evaluation.combined_score * 100);
                  return (
                    <div className="space-y-4 rounded-lg border border-primary/30 bg-primary/5 p-5">
                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-muted-foreground">Overall quality score</p>
                          <p className="mt-1 text-4xl font-semibold tabular-nums text-primary">{scorePercent}<span className="text-xl">%</span></p>
                        </div>
                        <Badge variant="secondary">Rank {evaluation.rank} of 3</Badge>
                      </div>
                      <div
                        role="progressbar"
                        aria-label="Overall quality score"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={scorePercent}
                        className="h-2 overflow-hidden rounded-full bg-muted"
                      >
                        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${scorePercent}%` }} />
                      </div>
                      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {Object.entries(evaluation.combined_scores).map(([dimension, score]) => (
                          <div key={dimension} className="rounded-md border bg-background/80 p-3">
                            <dt className="text-xs capitalize text-muted-foreground">{dimension.replaceAll("_", " ")}</dt>
                            <dd className="mt-1 text-lg font-semibold tabular-nums">{Math.round(score * 100)}%</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="text-sm text-muted-foreground">{evaluation.ranking_rationale}</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <h3 className="text-sm font-medium">Strengths</h3>
                          <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">{evaluation.llm.strengths.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium">Areas to review</h3>
                          <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">{evaluation.llm.weaknesses.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
                        </div>
                      </div>
                    </div>
                  );
                })() : (
                  <p role="status" className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground">
                    {busy === "evaluation" ? "Calculating the selected story’s quality score…" : "The quality score could not be loaded. Try again."}
                  </p>
                )}
                <div className="flex flex-wrap justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => router.push(`/story-refinement/candidates?requirementId=${encodeURIComponent(requirementId)}`)}
                  >
                    <ArrowLeftIcon aria-hidden /> Candidates
                  </Button>
                  <Button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void perform(`criteria-${focusedCandidate.candidate_number}`, () => generateCriteriaAndOpen(focusedCandidate))}
                  >
                    Generate acceptance criteria <ArrowRightIcon aria-hidden />
                  </Button>
                </div>
              </section>
            ) : evaluations.length ? (
              [...evaluations].sort((a, b) => a.rank - b.rank || a.candidate_number - b.candidate_number).map((evaluation) => (
                <section key={evaluation.candidate_id} className="space-y-3 rounded-md border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">Rank {evaluation.rank} · Candidate {evaluation.candidate_number}</h2>
                    <Badge variant="secondary">Combined {evaluation.combined_score.toFixed(2)} / 1</Badge>
                  </div>
                  <p className="text-sm">{evaluation.user_story}</p>
                  <dl className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3">
                    {Object.entries(evaluation.combined_scores).map(([dimension, score]) => (
                      <div key={dimension} className="rounded bg-muted/30 p-2">
                        <dt className="capitalize text-muted-foreground">{dimension.replaceAll("_", " ")}</dt>
                        <dd className="font-semibold tabular-nums">{score.toFixed(2)} / 1</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-muted-foreground">{evaluation.ranking_rationale}</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div><h3 className="text-sm font-medium">Strengths</h3><ul className="list-disc pl-5 text-sm">{evaluation.llm.strengths.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
                    <div><h3 className="text-sm font-medium">Weaknesses</h3><ul className="list-disc pl-5 text-sm">{evaluation.llm.weaknesses.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
                  </div>
                  <p className="text-xs text-muted-foreground">{evaluation.llm.explanation}</p>
                </section>
              ))
            ) : (
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>Quality evaluation has not been run for the current candidate versions.</p>
                <Button type="button" disabled={Boolean(busy) || candidates.length !== 3} onClick={() => void perform("evaluation", runEvaluation)}>
                  Evaluate all three candidates
                </Button>
              </div>
            )}
            {!focusedCandidate ? <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(3)}><ArrowLeftIcon aria-hidden /> Candidates</Button>
              <Button type="button" disabled={Boolean(busy) || candidates.length !== 3} onClick={() => {
                if (allCriteriaAvailable) setStep(5);
                else void perform("criteria", makeCriteriaForAll);
              }}>
                {allCriteriaAvailable ? "Acceptance criteria" : "Generate criteria"} <ArrowRightIcon aria-hidden />
              </Button>
            </div> : null}
          </CardContent>
        </Card>
      );
    }

    if (step === 5) {
      if (focusedCandidate) {
        return (
          <Card>
            <CardHeader>
              <CardTitle>Acceptance criteria · Candidate {focusedCandidate.candidate_number}</CardTitle>
              <CardDescription>Review the selected story and its saved Given–When–Then criteria.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {requirement ? (
                <section className="rounded-md border bg-muted/20 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Requirement</p>
                  <h2 className="mt-1 font-semibold">{requirement.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{requirement.description}</p>
                </section>
              ) : null}
              <section className="rounded-md border p-4">
                <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Selected user story</h2>
                <p className="mt-2 text-sm leading-relaxed">{focusedCandidate.user_story}</p>
              </section>
              <section className="space-y-3">
                <h2 className="font-semibold">Acceptance criteria</h2>
                {criteriaByCandidate[focusedCandidate.candidate_id]?.length
                  ? renderCriteria(focusedCandidate, true, true)
                  : (
                    <p role="status" className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                      {busy === `criteria-${focusedCandidate.candidate_number}`
                        ? "Generating acceptance criteria…"
                        : "No acceptance criteria are available yet. Use Generate acceptance criteria to try again."}
                    </p>
                  )}
              </section>
              <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(busy) || !criteriaVersionByCandidate[focusedCandidate.candidate_id]}
                    onClick={() => void perform("assumptions", () => showCandidateWarnings(focusedCandidate))}
                  >
                    View assumption warnings
                  </Button>
                  <Button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void perform(`criteria-${focusedCandidate.candidate_number}`, () => makeCriteriaForCandidate(focusedCandidate))}
                  >
                    {criteriaVersionByCandidate[focusedCandidate.candidate_id] ? "Regenerate criteria" : "Generate acceptance criteria"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(busy) || !criteriaVersionByCandidate[focusedCandidate.candidate_id]}
                    onClick={() => router.push(
                      `/story-refinement/review?requirementId=${encodeURIComponent(requirementId)}&candidateId=${encodeURIComponent(focusedCandidate.candidate_id)}`,
                    )}
                  >
                    Human review and approve <ArrowRightIcon aria-hidden />
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => router.push(`/story-refinement/evaluation?requirementId=${encodeURIComponent(requirementId)}&candidateId=${encodeURIComponent(focusedCandidate.candidate_id)}`)}
                >
                  Back to quality evaluation
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      }
      return (
        <Card>
          <CardHeader>
            <CardTitle>5. Acceptance criteria for each candidate</CardTitle>
            <CardDescription>Criteria are generated independently and saved as versions for each story.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!candidates.length ? <p className="text-sm text-muted-foreground">Generate story candidates first.</p> : null}
            {candidates.map((candidate) => (
              <section key={candidate.candidate_id} className="space-y-3 rounded-md border p-4">
                <h2 className="font-semibold">Candidate {candidate.candidate_number}</h2>
                <p className="text-sm">{candidate.user_story}</p>
                {renderCriteria(candidate, true, true)}
              </section>
            ))}
            {candidates.length ? renderCandidateSelector() : null}
            <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setStep(3)}><ArrowLeftIcon aria-hidden /> User stories</Button>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(busy) || !selectedCandidate}
                  onClick={() => selectedCandidate && void perform(
                    `criteria-${selectedCandidate.candidate_number}`,
                    () => makeCriteriaForCandidate(selectedCandidate),
                  )}
                >
                  Regenerate selected criteria
                </Button>
                <Button
                  type="button"
                  disabled={Boolean(busy) || !selectedCandidate || !criteriaVersionByCandidate[selectedCandidate.candidate_id]}
                  onClick={() => selectedCandidate && router.push(
                    `/story-refinement/review?requirementId=${encodeURIComponent(requirementId)}&candidateId=${encodeURIComponent(selectedCandidate.candidate_id)}`,
                  )}
                >
                  Human review and approve <ArrowRightIcon aria-hidden />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      );
    }

    if (step === 6) {
      if (focusedCandidate) {
        const warnings = warningsByCandidate[focusedCandidate.candidate_id];
        return (
          <Card>
            <CardHeader>
              <CardTitle>Assumption warnings · Candidate {focusedCandidate.candidate_number}</CardTitle>
              <CardDescription>Review unsupported assumptions, missing information, and requirement conflicts for this story.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <section className="rounded-md border p-4">
                <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Selected user story</h2>
                <p className="mt-2 text-sm leading-relaxed">{focusedCandidate.user_story}</p>
              </section>
              {warnings?.length ? warnings.map((warning, index) => (
                <article key={`${focusedCandidate.candidate_id}-${index}`} className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
                  <Badge variant="outline">{WARNING_LABELS[warning.category]}</Badge>
                  <p><strong>Warning:</strong> {warning.assumption}</p>
                  <p><strong>Reason:</strong> {warning.reason}</p>
                  <p><strong>Risk:</strong> {warning.risk}</p>
                  <p><strong>Recommendation:</strong> {warning.recommendation}</p>
                </article>
              )) : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No assumption warnings were returned for this story.</p>}
              <div className="flex justify-between gap-2 border-t pt-4">
                <Button type="button" variant="outline" onClick={() => setStep(5)}><ArrowLeftIcon aria-hidden /> Acceptance criteria</Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(busy)}
                  onClick={() => void perform(`criteria-${focusedCandidate.candidate_number}`, () => makeCriteriaForCandidate(focusedCandidate))}
                >
                  Regenerate criteria
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      }
      return (
        <Card>
          <CardHeader>
            <CardTitle>6. Unsupported assumptions and clarification warnings</CardTitle>
            <CardDescription>Warnings are separated into unsupported assumptions, missing information, and requirement conflicts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {allWarningsAvailable ? candidates.map((candidate) => {
              const warnings = warningsByCandidate[candidate.candidate_id] ?? [];
              return (
                <section key={candidate.candidate_id} className="space-y-3 rounded-md border p-4">
                  <h2 className="font-semibold">Candidate {candidate.candidate_number}</h2>
                  {warnings.length ? warnings.map((warning, index) => (
                    <article key={`${candidate.candidate_id}-${index}`} className="space-y-1 rounded bg-muted/30 p-3 text-sm">
                      <Badge variant="outline">{WARNING_LABELS[warning.category]}</Badge>
                      <p><strong>Warning:</strong> {warning.assumption}</p>
                      <p><strong>Reason:</strong> {warning.reason}</p>
                      <p><strong>Risk:</strong> {warning.risk}</p>
                      <p><strong>Recommendation:</strong> {warning.recommendation}</p>
                    </article>
                  )) : <p className="text-sm text-muted-foreground">No warnings were returned for this candidate.</p>}
                </section>
              );
            }) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Assumption detection has not completed for all candidate versions.</p>
                <Button type="button" disabled={Boolean(busy) || !allCriteriaAvailable} onClick={() => void perform("assumptions", runAssumptionDetection)}>
                  Run assumption detection
                </Button>
              </div>
            )}
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(5)}><ArrowLeftIcon aria-hidden /> Criteria</Button>
              <Button type="button" disabled={candidates.length !== 3} onClick={() => setStep(7)}>Edit or regenerate stories <ArrowRightIcon aria-hidden /></Button>
            </div>
          </CardContent>
        </Card>
      );
    }

    if (step === 7) {
      return (
        <Card>
          <CardHeader>
            <CardTitle>7. Edit or regenerate user stories</CardTitle>
            <CardDescription>Each operation saves a new revision, preserves the requirement and confirmed context, and re-evaluates the candidates.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {candidates.map((candidate) => (
              <section key={candidate.candidate_id} className="space-y-3 rounded-md border p-4">
                <h2 className="font-semibold">Candidate {candidate.candidate_number}</h2>
                <label htmlFor={`story-draft-${candidate.candidate_number}`} className="text-sm font-medium">User story</label>
                <Textarea
                  id={`story-draft-${candidate.candidate_number}`}
                  value={storyDrafts[candidate.candidate_id] ?? candidate.user_story}
                  rows={4}
                  onChange={(event) => setStoryDrafts((value) => ({ ...value, [candidate.candidate_id]: event.target.value }))}
                />
                <label htmlFor={`story-feedback-${candidate.candidate_number}`} className="text-sm font-medium">Developer feedback for regeneration</label>
                <Textarea
                  id={`story-feedback-${candidate.candidate_number}`}
                  value={storyFeedback[candidate.candidate_id] ?? ""}
                  rows={2}
                  onChange={(event) => setStoryFeedback((value) => ({ ...value, [candidate.candidate_id]: event.target.value }))}
                  placeholder="What should change in this story?"
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => void perform(`edit-story-${candidate.candidate_number}`, () => saveStoryRevision(candidate, false))}>Save story edit</Button>
                  <Button type="button" disabled={Boolean(busy)} onClick={() => void perform(`regenerate-story-${candidate.candidate_number}`, () => saveStoryRevision(candidate, true))}>
                    {busy === `regenerate-story-${candidate.candidate_number}` ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <RefreshCwIcon aria-hidden />}
                    Regenerate this story
                  </Button>
                </div>
              </section>
            ))}
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(6)}><ArrowLeftIcon aria-hidden /> Warnings</Button>
              <Button type="button" disabled={candidates.length !== 3} onClick={() => setStep(8)}>Edit acceptance criteria <ArrowRightIcon aria-hidden /></Button>
            </div>
          </CardContent>
        </Card>
      );
    }

    if (step === 8) {
      return (
        <Card>
          <CardHeader>
            <CardTitle>8. Edit or regenerate acceptance criteria</CardTitle>
            <CardDescription>Criteria edits create a new saved version. Regeneration is limited to the selected candidate.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {candidates.map((candidate) => (
              <section key={candidate.candidate_id} className="space-y-3 rounded-md border p-4">
                <h2 className="font-semibold">Candidate {candidate.candidate_number}</h2>
                <p className="text-sm">{candidate.user_story}</p>
                {renderCriteria(candidate)}
                <label htmlFor={`criteria-feedback-${candidate.candidate_number}`} className="text-sm font-medium">Developer feedback for criteria regeneration</label>
                <Textarea
                  id={`criteria-feedback-${candidate.candidate_number}`}
                  value={criteriaFeedback[candidate.candidate_id] ?? ""}
                  rows={2}
                  onChange={(event) => setCriteriaFeedback((value) => ({ ...value, [candidate.candidate_id]: event.target.value }))}
                  placeholder="What should change in these criteria?"
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={Boolean(busy) || !(criteriaByCandidate[candidate.candidate_id]?.length)} onClick={() => void perform(`edit-criteria-${candidate.candidate_number}`, () => saveCriteriaRevision(candidate, false))}>Save criteria edits</Button>
                  <Button type="button" disabled={Boolean(busy) || !(criteriaByCandidate[candidate.candidate_id]?.length)} onClick={() => void perform(`regenerate-criteria-${candidate.candidate_number}`, () => saveCriteriaRevision(candidate, true))}>
                    {busy === `regenerate-criteria-${candidate.candidate_number}` ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <RefreshCwIcon aria-hidden />}
                    Regenerate criteria
                  </Button>
                </div>
              </section>
            ))}
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(7)}><ArrowLeftIcon aria-hidden /> Story revisions</Button>
              <Button type="button" disabled={candidates.length !== 3} onClick={() => setStep(9)}>Review and decide <ArrowRightIcon aria-hidden /></Button>
            </div>
          </CardContent>
        </Card>
      );
    }

    if (step === 9) {
      const selectedEvaluation = selectedCandidate
        ? currentEvaluation.get(selectedCandidate.candidate_id)
        : undefined;
      const selectedWarnings = selectedCandidate
        ? warningsByCandidate[selectedCandidate.candidate_id] ?? []
        : [];
      return (
        <Card>
          <CardHeader>
            <CardTitle>6. Human review and approval</CardTitle>
            <CardDescription>Review the complete selected result, its quality evaluation, and unsupported assumptions before approving.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {renderCandidateSelector()}
            {selectedCandidate ? (
              <>
                {requirement ? (
                  <section className="rounded-lg border bg-muted/20 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Validated requirement</p>
                    <h2 className="mt-1 font-semibold">{requirement.title}</h2>
                    <p className="mt-2 text-sm leading-relaxed">{requirement.description}</p>
                  </section>
                ) : null}
                <section className="rounded-lg border p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Confirmed project context</p>
                  <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div><dt className="text-xs text-muted-foreground">Actor</dt><dd className="mt-1 text-sm font-medium">{selectedActor || "Not recorded"}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Feature</dt><dd className="mt-1 text-sm font-medium">{contextDraft?.feature || "Not recorded"}</dd></div>
                    <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Business goal</dt><dd className="mt-1 text-sm">{contextDraft?.business_goal || "Not recorded"}</dd></div>
                    <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Existing system context</dt><dd className="mt-1 whitespace-pre-wrap text-sm">{contextDraft?.existing_system_context || "Not recorded"}</dd></div>
                  </dl>
                </section>
                <section className="space-y-3 rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">Selected user story · Candidate {selectedCandidate.candidate_number}</h2>
                    {selectedEvaluation ? <Badge variant="secondary">Rank {selectedEvaluation.rank} of 3</Badge> : null}
                  </div>
                  <p className="text-sm leading-relaxed">{selectedCandidate.user_story}</p>
                  <div className="rounded-md border border-warning/30 bg-warning/5 p-3">
                    <h3 className="text-sm font-semibold">Unsupported assumptions</h3>
                    {selectedCandidate.unsupported_assumptions.length ? (
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                        {selectedCandidate.unsupported_assumptions.map((assumption, index) => <li key={`${index}-${assumption}`}>{assumption}</li>)}
                      </ul>
                    ) : <p className="mt-2 text-sm text-muted-foreground">No unsupported assumptions were returned for this story.</p>}
                    {selectedWarnings.length ? (
                      <ul className="mt-3 space-y-2 border-t border-warning/20 pt-3 text-sm">
                        {selectedWarnings.map((warning, index) => (
                          <li key={`${index}-${warning.assumption}`}>
                            <Badge variant="outline">{WARNING_LABELS[warning.category]}</Badge>
                            <p className="mt-1">{warning.assumption}</p>
                            <p className="text-xs text-muted-foreground">{warning.recommendation}</p>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </section>
                {selectedEvaluation ? (
                  <section className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <p className="text-sm text-muted-foreground">Mean quality evaluation</p>
                        <p className="mt-1 text-3xl font-semibold tabular-nums text-primary">
                          {Math.round(selectedEvaluation.combined_score * 100)}%
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">Hybrid evaluation · advisory, not an approval</p>
                    </div>
                    <dl className="grid gap-2 sm:grid-cols-3">
                      {Object.entries(selectedEvaluation.combined_scores).map(([dimension, score]) => (
                        <div key={dimension} className="rounded-md border bg-background/80 p-3">
                          <dt className="text-xs capitalize text-muted-foreground">{dimension.replaceAll("_", " ")}</dt>
                          <dd className="mt-1 font-semibold tabular-nums">{Math.round(score * 100)}%</dd>
                        </div>
                      ))}
                    </dl>
                    <p className="text-sm text-muted-foreground">{selectedEvaluation.ranking_rationale}</p>
                  </section>
                ) : (
                  <p role="status" className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                    Quality evaluation is not available for this candidate yet.
                  </p>
                )}
                <section className="space-y-3">
                  <h2 className="font-semibold">Acceptance criteria</h2>
                  {renderCriteria(selectedCandidate, true)}
                </section>
              </>
            ) : <p className="text-sm text-muted-foreground">Generate candidates before making a decision.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="reviewer-name" className="text-sm font-medium">Developer / reviewer</label>
                <Input id="reviewer-name" value={reviewer} onChange={(event) => setReviewer(event.target.value)} maxLength={200} required />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="review-notes" className="text-sm font-medium">Decision notes</label>
                <Textarea id="review-notes" value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} rows={3} maxLength={4_000} />
              </div>
            </div>
            {decisionNotice ? <p role="status" className="text-sm text-success">{decisionNotice}</p> : null}
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="outline" disabled={Boolean(busy) || !selectedCandidate} onClick={() => setStep(7)}>
                <RefreshCwIcon aria-hidden /> Re-optimize
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={Boolean(busy) || !selectedCandidate} onClick={() => void perform("reject", () => makeReviewDecision("rejected"))}>Reject</Button>
                <Button type="button" disabled={Boolean(busy) || !selectedCandidate || !criteriaVersionByCandidate[selectedCandidate.candidate_id]} onClick={() => void perform("approve", () => makeReviewDecision("approved"))}>
                  {busy === "approve" ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <CheckCircle2Icon aria-hidden />}
                  Approve and save all
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      );
    }

    return (
      <Card>
        <CardHeader>
          <CardTitle>6. Approved result saved</CardTitle>
          <CardDescription>The approved candidate and its acceptance criteria are stored in the Story Refinement database.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {savedResult ? (
            <>
              <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2Icon aria-hidden /> Approval recorded by {savedResult.reviewer}.</p>
              {requirement ? (
                <section className="rounded-lg border bg-muted/20 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Validated requirement</p>
                  <h2 className="mt-1 font-semibold">{requirement.title}</h2>
                  <p className="mt-2 text-sm">{requirement.description}</p>
                </section>
              ) : null}
              {selectedCandidate ? (
                <>
                  <section className="rounded-lg border p-4">
                    <h2 className="font-semibold">Confirmed project context</h2>
                    <p className="mt-2 text-sm"><strong>Actor:</strong> {selectedActor}</p>
                    <p className="mt-1 text-sm"><strong>Feature:</strong> {contextDraft?.feature || "Not recorded"}</p>
                    <p className="mt-1 text-sm"><strong>Business goal:</strong> {contextDraft?.business_goal || "Not recorded"}</p>
                  </section>
                  <section className="rounded-lg border border-warning/30 bg-warning/5 p-4">
                    <h2 className="font-semibold">Unsupported assumptions</h2>
                    {selectedCandidate.unsupported_assumptions.length
                      ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{selectedCandidate.unsupported_assumptions.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
                      : <p className="mt-2 text-sm text-muted-foreground">No unsupported assumptions were returned for this story.</p>}
                  </section>
                  {currentEvaluation.get(selectedCandidate.candidate_id) ? (
                    <section className="rounded-lg border border-primary/30 bg-primary/5 p-4">
                      <h2 className="font-semibold">Quality evaluation</h2>
                      <p className="mt-1 text-2xl font-semibold text-primary">
                        {Math.round((currentEvaluation.get(selectedCandidate.candidate_id)?.combined_score ?? 0) * 100)}%
                      </p>
                      <dl className="mt-3 grid gap-2 sm:grid-cols-3">
                        {Object.entries(currentEvaluation.get(selectedCandidate.candidate_id)?.combined_scores ?? {}).map(([dimension, score]) => (
                          <div key={dimension} className="rounded-md border bg-background/80 p-2">
                            <dt className="text-xs capitalize text-muted-foreground">{dimension.replaceAll("_", " ")}</dt>
                            <dd className="font-semibold tabular-nums">{Math.round(score * 100)}%</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  ) : null}
                </>
              ) : null}
              <section className="space-y-2 rounded-md border p-4">
                <h2 className="font-semibold">Approved user story</h2>
                <p className="text-sm">{savedResult.userStory}</p>
                <p className="break-all text-xs text-muted-foreground">Saved version: {savedResult.candidateId}</p>
              </section>
              <section className="space-y-3">
                <h2 className="font-semibold">Approved acceptance criteria</h2>
                {savedResult.acceptanceCriteria.map((criterion) => (
                  <article key={criterion.criteria_id} className="rounded-md border p-3 text-sm">
                    <Badge variant="outline">{CATEGORY_LABELS[criterion.category]}</Badge>
                    <p className="mt-2"><strong>Given</strong> {criterion.given}</p>
                    <p><strong>When</strong> {criterion.when}</p>
                    <p><strong>Then</strong> {criterion.then}</p>
                  </article>
                ))}
              </section>
              {savedResult.notes ? <p className="text-sm"><strong>Review notes:</strong> {savedResult.notes}</p> : null}
              <Button type="button" variant="outline" onClick={() => setStep(7)}><RefreshCwIcon aria-hidden /> Re-optimize</Button>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">No approved result is saved for this requirement yet.</p>
              <Button type="button" onClick={() => setStep(9)}>Return to review</Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Story Refinement Workflow"
        description="Refine a validated requirement through actor selection, confirmed context, AI candidates, quality review, criteria, revisions, and developer approval."
        actions={<Button asChild variant="outline"><Link href="/story-refinement/requirements"><ArrowLeftIcon aria-hidden /> Requirements</Link></Button>}
      />
      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>{error}</p>
        </div>
      ) : null}
      {notice ? <p role="status" className="rounded-md border border-success/30 bg-success/5 p-3 text-sm text-success">{notice}</p> : null}
      {busy ? <p role="status" className="sr-only">Processing {busy.replaceAll("-", " ")}…</p> : null}
      {stepContent()}
      <p className="text-xs text-muted-foreground">
        The frontend communicates through the Synapse API gateway. AI outputs are shown only after the backend returns and saves them.
      </p>
    </PageContainer>
  );
}
