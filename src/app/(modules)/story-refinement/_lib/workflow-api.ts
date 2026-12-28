import { gatewayFetch } from "@/shared/api/gateway";

const API = "api/v1/story-refinement";

export interface Requirement {
  requirement_id: string;
  project_id: string;
  title: string;
  description: string;
  priority: string;
  validation_status: "validated";
  project_domain: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectDocument {
  document_id: string | null;
  title: string | null;
  content: string;
  source_reference: string | null;
}

export interface ActorSuggestion {
  name: string;
  actor_type: "direct_user" | "indirect_stakeholder";
  explanation: string;
  evidence: string[];
}

export interface ProjectContext {
  actor: string;
  feature: string;
  business_goal: string;
  existing_system_context: string;
  additional_constraints: string[];
  known_facts: string[];
  missing_information: string[];
  assumptions: string[];
}

export interface StoryCandidate {
  candidate_id: string;
  story_id: string;
  candidate_number: number;
  user_story: string;
  focus: string;
  unsupported_assumptions: string[];
}

export interface AcceptanceCriterion {
  criteria_id: string;
  category: "happy_path" | "negative" | "edge_case" | "security_concurrency_error" | "failure_exception_handling";
  given: string;
  when: string;
  then: string;
  unsupported_assumptions: string[];
}

export interface CandidateEvaluation {
  candidate_id: string;
  candidate_number: number;
  user_story: string;
  rule: EvaluationResult;
  llm: EvaluationResult;
  combined_scores: EvaluationScores;
  combined_score: number;
  rank: number;
  ranking_rationale: string;
  selected: boolean;
}

export interface EvaluationScores {
  invest: number;
  completeness: number;
  clarity: number;
  testability: number;
  requirement_consistency: number;
  context_relevance: number;
}

export interface EvaluationResult {
  candidate_id: string;
  scores: EvaluationScores;
  strengths: string[];
  weaknesses: string[];
  explanation: string;
}

export interface AssumptionWarning {
  category: "unsupported_assumption" | "missing_information" | "requirement_conflict";
  assumption: string;
  reason: string;
  risk: string;
  recommendation: string;
}

export interface CriteriaVersion {
  candidate_id: string;
  criteria_version_id: string;
  generation_run_id: string;
  acceptance_criteria: AcceptanceCriterion[];
  validation_warnings: string[];
  status: "completed";
}

export interface RequirementHistory {
  requirement_id: string;
  project_id: string;
  sessions: SavedSession[];
}

export interface SavedSession {
  session_id: string;
  project_context: string | null;
  selected_actor: string | null;
  context_confirmation_status: "pending" | "confirmed";
  context_confirmed_at: string | null;
  ai_context_id: string | null;
  confirmed_context_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  contexts: SavedContext[];
  generations: SavedGeneration[];
}

export interface SavedContext {
  context_id: string;
  title: string;
  content: string;
  source_type: string;
  created_at: string;
}

export interface SavedGeneration {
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

export interface SavedCandidate {
  candidate_id: string;
  candidate_number: number;
  user_story: string;
  candidate_rank: number;
  selected: boolean;
  candidate_status: string;
  focus: string;
  unsupported_assumptions: string[];
  acceptance_criteria: SavedAcceptanceCriterion[];
}

export interface SavedAcceptanceCriterion {
  criteria_id: string;
  category: string;
  given: string;
  when: string;
  then: string;
  criterion_order: number;
}

export interface RevisionResponse {
  candidate_id: string;
  revision_id: string;
  revision_type: "story_edit" | "story_regeneration" | "criteria_edit" | "criteria_regeneration";
  user_story: string;
  acceptance_criteria: AcceptanceCriterion[];
  warnings: AssumptionWarning[];
}

export async function getRequirements(): Promise<Requirement[]> {
  return gatewayFetch(`${API}/requirements?validation_status=validated`);
}

export async function getRequirement(requirementId: string): Promise<Requirement> {
  return gatewayFetch(`${API}/requirements/${encodeURIComponent(requirementId)}`);
}

export async function getContextDocuments(projectId: string): Promise<ProjectDocument[]> {
  const response = await gatewayFetch<{ project_id: string; documents: ProjectDocument[] }>(
    `${API}/projects/${encodeURIComponent(projectId)}/ai/context-documents`,
  );
  return response.documents;
}

export async function getRequirementHistory(
  requirementId: string,
  projectId: string,
): Promise<RequirementHistory> {
  return gatewayFetch(
    `${API}/ai/requirements/${encodeURIComponent(requirementId)}/history?project_id=${encodeURIComponent(projectId)}`,
  );
}

function post<T>(path: string, body: unknown): Promise<T> {
  return gatewayFetch(`${API}/${path}`, { method: "POST", body: JSON.stringify(body) });
}

export function generateActors(body: {
  requirement: string;
  requirement_id: string;
  project_id: string;
  project_domain: string | null;
  available_project_information: string[];
  custom_actor?: string;
}): Promise<{ suggestions: ActorSuggestion[] }> {
  return post("actors/generate", body);
}

export function generateContext(body: {
  requirement_id: string;
  project_id: string;
  requirement: string;
  project_documents: ProjectDocument[];
  selected_actor: string;
  project_domain: string | null;
}): Promise<{
  session_id: string;
  context_id: string;
  generated_context: string;
}> {
  return post("ai/generate-context", body);
}

export function confirmContext(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  confirmed_context: string;
  selected_actor: string;
  structured_context: ProjectContext;
}): Promise<{ context_id: string; confirmed_context: string; status: "confirmed" }> {
  return post("ai/confirm-context", body);
}

export function generateCandidates(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  requirement: string;
  confirmed_context: string;
  selected_actor: string;
  project_domain: string | null;
}): Promise<{ candidates: StoryCandidate[]; status: "completed" }> {
  return post("candidates/generate", body);
}

export function selectCandidate(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  confirmed_context: string;
  selected_user_story: string;
  focus: string;
  unsupported_assumptions: string[];
}): Promise<{ candidate_id: string; candidate_number: number; user_story: string }> {
  return post("ai/select-story", body);
}

export function evaluateCandidates(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  confirmed_context: string;
  selected_actor: string;
  candidate_ids: string[];
}): Promise<{ evaluations: CandidateEvaluation[]; status: "completed" }> {
  return post("candidates/evaluate", body);
}

export function generateCriteria(candidateId: string, body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  requirement: string;
  confirmed_context: string;
  selected_user_story: string;
  selected_actor: string;
  project_domain: string | null;
}): Promise<CriteriaVersion> {
  return post(`candidates/${encodeURIComponent(candidateId)}/generate-criteria`, body);
}

export function detectAssumptions(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  requirement: string;
  confirmed_context: string;
  selected_actor: string;
  user_story: string;
  acceptance_criteria: AcceptanceCriterion[];
}): Promise<{ warnings: AssumptionWarning[] }> {
  return post("candidates/detect-assumptions", body);
}

export function editStory(candidateId: string, body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  confirmed_context: string;
  selected_actor: string;
  user_story: string;
  feedback: string;
}): Promise<RevisionResponse> {
  return post(`candidates/${encodeURIComponent(candidateId)}/edit-story`, body);
}

export function regenerateStory(candidateId: string, body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  confirmed_context: string;
  selected_actor: string;
  user_story: string;
  feedback: string;
}): Promise<RevisionResponse> {
  return post(`candidates/${encodeURIComponent(candidateId)}/regenerate-story`, body);
}

export function editCriteria(candidateId: string, body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  confirmed_context: string;
  selected_actor: string;
  selected_user_story: string;
  acceptance_criteria: AcceptanceCriterion[];
  feedback: string;
}): Promise<RevisionResponse> {
  return post(`candidates/${encodeURIComponent(candidateId)}/edit-criteria`, body);
}

export function regenerateCriteria(candidateId: string, body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  context_id: string;
  candidate_id: string;
  confirmed_context: string;
  selected_actor: string;
  selected_user_story: string;
  acceptance_criteria: AcceptanceCriterion[];
  feedback: string;
}): Promise<RevisionResponse> {
  return post(`candidates/${encodeURIComponent(candidateId)}/regenerate-criteria`, body);
}

export function approveCandidate(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  criteria_version_id: string;
  reviewer: string;
  notes: string;
}): Promise<{ criteria_version_id: string; reviewer: string; status: "approved" }> {
  return post("ai/approve-acceptance-criteria", body);
}

export function rejectCandidate(body: {
  requirement_id: string;
  project_id: string;
  session_id: string;
  criteria_version_id: string;
  reviewer: string;
  notes: string;
}): Promise<{ criteria_version_id: string; reviewer: string; status: "rejected" }> {
  return post("ai/reject-candidate", body);
}
