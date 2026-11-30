"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { GatewayError, gatewayFetch } from "@/shared/api/gateway";

import type {
  CalibrationReport,
  CompareRequest,
  CompareResponse,
  ConfidenceLevel,
  Decision,
  RiskLevel,
  EstimateRequest,
  EstimateResponse,
  FeedbackInput,
  HistoryImport,
  HistorySummary,
  ModelsResponse,
  Pin,
  PredictionDetail,
  PredictionPage,
  ProjectSummary,
  RecommendationResults,
  Recorded,
  SprintRiskResponse,
  WhatIfRequest,
  WhatIfResponse,
} from "./types";

/** This component's endpoints, through the gateway (contracts/effort-estimation). */
const BASE = "api/v1/effort-estimation";
const project = (id: string) => `${BASE}/projects/${encodeURIComponent(id)}`;
const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const effortKeys = {
  all: ["effort"] as const,
  models: () => [...effortKeys.all, "models"] as const,
  pin: (projectId: string) => [...effortKeys.all, projectId, "pin"] as const,
  history: (projectId: string) => [...effortKeys.all, projectId, "history"] as const,
  summary: (projectId: string) => [...effortKeys.all, projectId, "summary"] as const,
  calibration: (projectId: string) => [...effortKeys.all, projectId, "calibration"] as const,
  actionResults: (projectId: string) => [...effortKeys.all, projectId, "action-results"] as const,
  predictions: (projectId: string, filters: PredictionFilters) =>
    [...effortKeys.all, projectId, "predictions", filters] as const,
  prediction: (predictionId: string) => [...effortKeys.all, "prediction", predictionId] as const,
};

export function useModels() {
  return useQuery({
    queryKey: effortKeys.models(),
    queryFn: () => gatewayFetch<ModelsResponse>(`${BASE}/models`),
    staleTime: 5 * 60_000,
  });
}

export function usePin(projectId: string) {
  return useQuery({ queryKey: effortKeys.pin(projectId), queryFn: () => gatewayFetch<Pin>(`${project(projectId)}/pin`) });
}

/** Choose a configuration for the project (FR12), or null for automatic selection again (FR11). */
export function useChooseModel(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (configurationId: string | null) =>
      configurationId
        ? gatewayFetch<Pin>(`${project(projectId)}/pin`, { method: "PUT", ...json({ configuration_id: configurationId }) })
        : gatewayFetch<Pin>(`${project(projectId)}/pin`, { method: "DELETE" }),
    onSuccess: (pin) => queryClient.setQueryData(effortKeys.pin(projectId), pin),
  });
}

export function useHistory(projectId: string) {
  return useQuery({
    queryKey: effortKeys.history(projectId),
    queryFn: () => gatewayFetch<HistorySummary>(`${project(projectId)}/history`),
  });
}

/** Replace the project's sprint history with a CSV file's (the import's columns: contracts/effort-estimation). */
export function useImportHistory(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (csv: string) =>
      gatewayFetch<HistoryImport>(`${project(projectId)}/history`, {
        method: "POST",
        body: csv,
        headers: { "Content-Type": "text/csv" },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: effortKeys.history(projectId) }),
  });
}

export function useSummary(projectId: string) {
  return useQuery({
    queryKey: effortKeys.summary(projectId),
    queryFn: () => gatewayFetch<ProjectSummary>(`${project(projectId)}/summary`),
  });
}

/** Measuring the recommendations: what was accepted, and how those stories turned out. */
export function useActionResults(projectId: string) {
  return useQuery({
    queryKey: effortKeys.actionResults(projectId),
    queryFn: () => gatewayFetch<RecommendationResults>(`${project(projectId)}/recommendations`),
  });
}

/** Learning from outcomes: how the risk fits the team's outcomes, and whether its own calibration is in use. */
export function useCalibration(projectId: string) {
  return useQuery({
    queryKey: effortKeys.calibration(projectId),
    queryFn: () => gatewayFetch<CalibrationReport>(`${project(projectId)}/calibration`),
  });
}

export interface PredictionFilters {
  sprintId?: string;
  storyId?: string;
  /** ISO times: made at or after / at or before. */
  from?: string;
  to?: string;
  risk?: RiskLevel;
  confidence?: ConfidenceLevel;
  model?: string;
  /** The latest decision, or "none": not reviewed yet. */
  decision?: Decision | "none";
  outcome?: "pending" | "done" | "spilled";
}

const FILTER_PARAMS: Record<keyof PredictionFilters, string> = {
  sprintId: "sprint_id",
  storyId: "story_id",
  from: "created_from",
  to: "created_to",
  risk: "risk_level",
  confidence: "confidence_level",
  model: "configuration_id",
  decision: "decision",
  outcome: "outcome",
};

export function filterParams(filters: PredictionFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, param] of Object.entries(FILTER_PARAMS) as [keyof PredictionFilters, string][]) {
    const value = filters[name];
    if (value) params.set(param, value);
  }
  return params;
}

const PAGE_SIZE = 25;

export function usePredictionPages(projectId: string, filters: PredictionFilters) {
  return useInfiniteQuery({
    queryKey: effortKeys.predictions(projectId, filters),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const params = filterParams(filters);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(pageParam));
      return gatewayFetch<PredictionPage>(`${project(projectId)}/predictions?${params}`);
    },
    getNextPageParam: (page) => page.next_offset ?? undefined,
  });
}

/**
 * One recorded prediction. waitForRecord: the prediction was just made, and the service writes it to the log a
 * moment after answering, so "not found" is asked again for a few seconds before it counts.
 */
export function usePrediction(predictionId: string, { waitForRecord = false } = {}) {
  return useQuery({
    queryKey: effortKeys.prediction(predictionId),
    queryFn: () => gatewayFetch<PredictionDetail>(`${BASE}/predictions/${encodeURIComponent(predictionId)}`),
    ...(waitForRecord
      ? {
          retry: (failures: number, error: Error) =>
            failures < 12 && error instanceof GatewayError && (error.status === 404 || error.status === 503),
          retryDelay: 750,
        }
      : {}),
  });
}

/** Story estimates without the sprint-level simulation (/estimate): one story's full prediction, recorded. */
export function useEstimate(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: EstimateRequest) =>
      gatewayFetch<EstimateResponse>(`${BASE}/estimate`, { method: "POST", ...json(request) }),
    onSuccess: () => {
      window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: [...effortKeys.all, projectId] });
      }, 1500);
    },
  });
}

/**
 * Story estimates and the sprint-level risk of committing to them (/risk: FR8, FR13-FR17). The service writes
 * its audit log just after answering, so the read-back views refresh a moment later.
 */
export function useSprintRisk(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: EstimateRequest) =>
      gatewayFetch<SprintRiskResponse>(`${BASE}/risk`, { method: "POST", ...json(request) }),
    onSuccess: () => {
      window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: [...effortKeys.all, projectId] });
      }, 1500);
    },
  });
}

/** What-if sprint planning (FR16): the sprint as planned and with the changes tried on it; not recorded. */
export function useWhatIf() {
  return useMutation({
    mutationFn: (request: WhatIfRequest) =>
      gatewayFetch<WhatIfResponse>(`${BASE}/whatif`, { method: "POST", ...json(request) }),
  });
}

/** The same stories through several configurations side by side (FR12); not recorded. */
export function useCompare() {
  return useMutation({
    mutationFn: (request: CompareRequest) =>
      gatewayFetch<CompareResponse>(`${BASE}/compare`, { method: "POST", ...json(request) }),
  });
}

/** Remove predictions from the log (the given ones, or all of the project's), with their decisions and outcomes. */
export function useDeletePredictions(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (predictionIds: string[] | null) => {
      const params = new URLSearchParams();
      for (const id of predictionIds ?? []) params.append("prediction_id", id);
      const query = predictionIds ? `?${params}` : "";
      return gatewayFetch<{ project_id: string; deleted: number }>(`${project(projectId)}/predictions${query}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: [...effortKeys.all, projectId] }),
  });
}

/** Accept, adjust or reject an estimate (FR19). */
export function useFeedback(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feedback: FeedbackInput) =>
      gatewayFetch<Recorded>(`${BASE}/feedback`, { method: "POST", ...json(feedback) }),
    onSuccess: (_recorded, feedback) => {
      void queryClient.invalidateQueries({ queryKey: [...effortKeys.all, projectId] });
      void queryClient.invalidateQueries({ queryKey: effortKeys.prediction(feedback.prediction_id) });
    },
  });
}

/**
 * The latest estimate of each story in a sprint, for the platform's story cards (one request per sprint, shared by
 * every card). Newest first from the service, so the first one seen for a story is its latest.
 */
export function useLatestSprintEstimates(projectId: string, sprintId: string | null) {
  return useQuery({
    queryKey: [...effortKeys.all, projectId, "latest", sprintId] as const,
    enabled: sprintId !== null,
    staleTime: 60_000,
    queryFn: async () => {
      const params = new URLSearchParams({ sprint_id: sprintId!, limit: "200", offset: "0" });
      const page = await gatewayFetch<PredictionPage>(`${project(projectId)}/predictions?${params}`);
      const latest = new Map<string, PredictionPage["predictions"][number]>();
      for (const prediction of page.predictions) if (!latest.has(prediction.story_id)) latest.set(prediction.story_id, prediction);
      return latest;
    },
  });
}

/** A story's latest estimate, in any sprint. */
export function useLatestStoryEstimate(projectId: string, storyId: string) {
  return useQuery({
    queryKey: [...effortKeys.all, projectId, "latest-story", storyId] as const,
    queryFn: async () => {
      const params = new URLSearchParams({ story_id: storyId, limit: "1", offset: "0" });
      const page = await gatewayFetch<PredictionPage>(`${project(projectId)}/predictions?${params}`);
      return page.predictions[0] ?? null;
    },
  });
}
