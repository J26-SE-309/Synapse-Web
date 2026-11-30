/**
 * The effort-estimation service's API, as contracts/effort-estimation/*.schema.json describe it (generated from
 * the service's Pydantic models). Only what the pages use is typed; the schemas are the reference.
 */

import type { UpstreamSignals } from "@/shared/backlog/types";

export type RiskLevel = "low" | "medium" | "high";
export type ConfidenceLevel = "high" | "medium" | "low";
export type EffortCategory = "small" | "medium" | "large" | "extra_large";
export type SelectionMode = "auto" | "pinned";
export type Decision = "accept" | "adjust" | "reject";
export type RecommendationAction =
  | "split_story"
  | "refine_requirement"
  | "add_acceptance_criteria"
  | "create_tests"
  | "resolve_dependency"
  | "reduce_sprint_scope"
  | "plan_buffer";

// ------------------------------------------------------------------------------------------- requests

export interface StoryInput {
  story_id: string;
  title: string;
  description?: string;
  acceptance_criteria?: string[];
  issue_type?: string | null;
  priority?: string | null;
  story_points?: number | null;
  blocker_count?: number;
  dep_in_degree?: number;
  dep_out_degree?: number;
  linked_issue_count?: number | null;
  has_epic?: boolean | null;
  in_progress?: boolean;
  added_mid_sprint?: boolean;
  days_into_sprint?: number;
  /** Components 1-3's signals; without them the service estimates those groups from the text (FR17). */
  upstream?: UpstreamSignals;
}

export interface SprintContextInput {
  length_days?: number | null;
  parallel_sprints?: number | null;
  wip?: number | null;
  capacity_points?: number | null;
}

export interface EstimateRequest {
  project_id: string;
  sprint_id?: string | null;
  stories: StoryInput[];
  sprint_context?: SprintContextInput | null;
  pinned_configuration?: string | null;
  /** Predict (and record) only these stories; the others count as the rest of the sprint's committed work. */
  focus_story_ids?: string[] | null;
}

export interface CompareRequest extends EstimateRequest {
  configurations?: string[] | null;
}

// ------------------------------------------------------------------------------------------- predictions

export interface RiskReason {
  factor: string;
  direction: "increases" | "decreases";
  weight: number;
}

/** The risk the models expect once an action is done (the story's inputs changed as the action would). */
export interface RiskEffect {
  spillover_probability: number;
  sprint_risk_level: RiskLevel;
}

export interface Recommendation {
  action: RecommendationAction;
  message: string;
  triggered_by: string;
  expected_effect?: RiskEffect | null;
}

export interface ModelConfiguration {
  encoder: string;
  learner: string;
  formulation: "single_task" | "multi_task" | "chained";
}

/** confidence_score = data_support x (effort_certainty + risk_certainty) / 2, and what lowered the support. */
export interface ConfidenceBreakdown {
  effort_certainty: number;
  risk_certainty: number;
  data_support: number;
  penalties: { reason: "cold_start" | "unseen_project" | "missing_group"; factor: number; detail: string }[];
}

export interface Prediction {
  story_id: string;
  project_id: string;
  predicted_story_points: number;
  effort_category: EffortCategory;
  prediction_interval: { lower: number; upper: number };
  sprint_risk_level: RiskLevel;
  spillover_probability: number;
  confidence_score: number;
  key_risk_reasons: RiskReason[];
  recommendations: Recommendation[];
  model_configuration: ModelConfiguration;
  selection_mode: SelectionMode;
  feature_groups_used: string[];
  model_version: string;
  generated_at: string;
  prediction_id?: string | null;
  interval_coverage?: number;
  at_risk?: boolean;
  confidence_level?: ConfidenceLevel;
  /** Added after the first predictions were recorded: older ones have none. */
  confidence_breakdown?: ConfidenceBreakdown | null;
  /** The risk once every suggested action is done (two or more actions). */
  risk_if_all_done?: RiskEffect | null;
  configuration_id?: string;
  selection_reason?: string;
  degraded_feature_groups?: string[];
  feature_sources?: Record<string, string>;
  explanation_method?: string;
  /** Whose calibration the risk has: the models' own, or the team's, learned from its outcomes. */
  risk_calibration?: "models" | "team";
  /** With the team's calibration: what the models said before it. */
  model_spillover_probability?: number | null;
}

export interface EstimateResponse {
  predictions: Prediction[];
  configuration_id?: string;
  selection_mode?: SelectionMode;
  selection_reason?: string;
}

export interface Quantiles {
  p10: number;
  p50: number;
  p90: number;
}

/** FR16: does the whole commitment fit the team's capacity? */
export interface SprintRisk {
  stories: number;
  runs: number;
  committed_points: Quantiles;
  capacity_points: Quantiles | null;
  overcommit_probability: number | null;
  sprint_risk_level: RiskLevel | null;
  expected_overflow_points: number | null;
  overflow_if_over_p50: number | null;
  expected_stories_at_risk: number;
  stories_at_risk_p90: number;
  recommendations: Recommendation[];
}

export interface SprintRiskResponse extends EstimateResponse {
  sprint: SprintRisk;
}

export interface CompareResponse {
  results: { configuration_id: string; predictions: Prediction[] }[];
}

// ------------------------------------------------------------------------------------------- what-if planning

/** One change to try on the sprint: take a story out, split it into parts, or add one. */
export type PlanChange =
  | { kind: "remove"; story_id: string }
  | { kind: "split"; story_id: string; parts?: number }
  | { kind: "add"; story: StoryInput };

export interface WhatIfRequest extends Omit<EstimateRequest, "focus_story_ids"> {
  changes: PlanChange[];
}

/** A story in a what-if plan; a split story's parts are "<id>/1", "<id>/2", ... */
export interface PlannedStory {
  story_id: string;
  change: "kept" | "split" | "added";
  split_from?: string | null;
  predicted_story_points: number;
  prediction_interval: { lower: number; upper: number };
  effort_category: EffortCategory;
  spillover_probability: number;
  sprint_risk_level: RiskLevel;
}

export interface PlanSide {
  stories: PlannedStory[];
  sprint: SprintRisk;
}

/** The sprint as planned (before) and with the changes (after), by the same configuration; not recorded. */
export interface WhatIfResponse {
  configuration_id: string;
  selection_mode: SelectionMode;
  selection_reason: string;
  before: PlanSide;
  after: PlanSide;
  removed: string[];
}

// ------------------------------------------------------------------------------------------- models and pins

export interface ModelSummary {
  configuration_id: string;
  label: string;
  role: string;
  configuration: ModelConfiguration;
  status: "available" | "not installed" | "planned";
  loaded: boolean;
  eligible?: boolean | null;
  failed_requirements?: string[];
  composite?: number | null;
  /** mae, sa (%), roc_auc, f1, ece, coverage_0.8, latency_p95 (seconds). */
  metrics: Record<string, number>;
}

export interface ModelsResponse {
  arena: string;
  pooled_winner: string;
  weights: Record<string, number>;
  configurations: ModelSummary[];
}

export interface Pin {
  project_id: string;
  configuration_id: string | null;
  pinned_at?: string | null;
}

// ------------------------------------------------------------------------------------------- feedback

export interface FeedbackInput {
  prediction_id: string;
  decision: Decision;
  target?: "estimate" | "risk" | "recommendation";
  recommendation_action?: RecommendationAction | null;
  adjusted_story_points?: number | null;
  reason?: string | null;
}

export interface Recorded {
  id: string;
  recorded: boolean;
}

// ------------------------------------------------------------------------------------------- sprint history

export interface TeamContext {
  velocity_mean?: number | null;
  velocity_variance?: number | null;
  closed_sprints?: number | null;
  mean_cycle_time_hours?: number | null;
  spillover_rate?: number | null;
  reopen_rate?: number | null;
}

export interface HistorySprint {
  sprint_id: string;
  name?: string | null;
  started_at: string;
  planned_end: string;
  closed_at?: string | null;
  stories: number;
  committed_points: number;
  completed_points?: number | null;
  spilled_over?: number | null;
}

export interface HistorySummary {
  project_id: string;
  as_of: string;
  sources: string[];
  closed_sprints: number;
  cold_start: boolean;
  sprints_needed: number;
  team_context: TeamContext;
  sprints: HistorySprint[];
}

export interface HistoryImport {
  project_id: string;
  source: string;
  sprints: number;
  stories: number;
  rows: number;
}

/** The import's 422 detail: nothing is imported while there are problems. */
export interface CsvProblems {
  message: string;
  problems: { row: number | null; column: string | null; problem: string }[];
}

// ------------------------------------------------------------------------------------------- reading back

export interface OutcomeBrief {
  completed_in_sprint: boolean;
  actual_story_points?: number | null;
  reopened?: boolean;
}

export interface PredictionBrief {
  prediction_id: string;
  created_at: string;
  story_id: string;
  sprint_id?: string | null;
  configuration_id: string;
  model_version: string;
  selection_mode: SelectionMode;
  predicted_story_points: number;
  prediction_interval: { lower: number; upper: number };
  effort_category: string;
  spillover_probability: number;
  sprint_risk_level: RiskLevel;
  confidence_score: number;
  confidence_level: string;
  feedback?: Decision | null;
  outcome?: OutcomeBrief | null;
}

export interface PredictionPage {
  project_id: string;
  predictions: PredictionBrief[];
  next_offset?: number | null;
}

export interface RecordedFeedback extends FeedbackInput {
  id: string;
  created_at: string;
}

export interface RecordedOutcome extends OutcomeBrief {
  id: string;
  prediction_id: string;
  created_at: string;
}

export interface PredictionDetail {
  prediction_id: string;
  project_id: string;
  sprint_id?: string | null;
  created_at: string;
  prediction: Prediction;
  features: Record<string, unknown>;
  feedback: RecordedFeedback[];
  outcomes: RecordedOutcome[];
}

export interface ProjectSummary {
  project_id: string;
  sprint_id?: string | null;
  predictions: number;
  stories: number;
  first_at?: string | null;
  last_at?: string | null;
  by_risk_level: Record<string, number>;
  by_configuration: Record<string, number>;
  pinned: number;
  /** Decisions on the estimates, the latest per prediction. */
  feedback: Record<string, number>;
  /** Decisions on the suggested actions, the latest per prediction and action. */
  recommendation_feedback?: Partial<Record<"accept" | "reject", number>>;
  outcomes: number;
  completed_share?: number | null;
  mean_spillover_probability?: number | null;
  effort_mae?: number | null;
}

// ------------------------------------------------------------------------------------------- learning from outcomes

export interface ReliabilityBin {
  low: number;
  high: number;
  count: number;
  /** Mean probability in the bin. */
  predicted: number;
  /** Share of those stories the platform saw at risk. */
  observed: number;
}

/**
 * How the risk probabilities fit the team's recorded outcomes (spilled over, re-estimated or reopened), and whether
 * the team's own calibration is in use (contracts/effort-estimation/calibration-report.schema.json).
 */
export interface CalibrationReport {
  project_id: string;
  status: "learning" | "active" | "not helping";
  outcomes: number;
  min_outcomes: number;
  observed_rate?: number | null;
  mean_model_probability?: number | null;
  /** The newest outcomes, with the models' probabilities and with the calibration fitted on the older ones. */
  check?: { outcomes: number; brier_models: number; brier_team: number; ece_models: number; ece_team: number } | null;
  newest?: { models: ReliabilityBin[]; team: ReliabilityBin[] } | null;
  calibration?: { slope: number; intercept: number; outcomes: number } | null;
  reliability: ReliabilityBin[];
  curve: { model: number; team: number }[];
  effort: { outcomes: number; mae?: number | null; interval_coverage?: number | null };
}

// ------------------------------------------------------------------------------------------- measuring the actions

export interface ActionResults {
  /** Stories whose outcome is known. */
  stories: number;
  risk_before?: number | null;
  /** What the models expected once the accepted action was done (the most effective accepted one per story). */
  expected_after?: number | null;
  /** Share that spilled over, were re-estimated or reopened. */
  at_risk?: number | null;
}

export interface ActionTypeResults {
  action: RecommendationAction;
  suggested: number;
  accepted: number;
  rejected: number;
  risk_before?: number | null;
  expected_after?: number | null;
  accepted_outcomes: number;
  accepted_at_risk?: number | null;
  other_outcomes: number;
  other_at_risk?: number | null;
}

/** What product owners accepted, and how those stories turned out (contracts/effort-estimation/recommendation-results). */
export interface RecommendationResults {
  project_id: string;
  stories: number;
  suggested: number;
  accepted: number;
  rejected: number;
  not_reviewed: number;
  acceptance_rate?: number | null;
  accepted_results: ActionResults;
  other_results: ActionResults;
  actions: ActionTypeResults[];
}
