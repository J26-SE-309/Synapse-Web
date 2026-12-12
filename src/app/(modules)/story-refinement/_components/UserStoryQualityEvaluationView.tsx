"use client";

import { ArrowLeftIcon, ArrowRightIcon, LightbulbIcon, TriangleAlertIcon, UserRoundCheckIcon } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

import { PageHeader } from "@/shared/components/PageHeader";
import { PageContainer } from "@/shared/components/PageContainer";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Progress } from "@/shared/ui/progress";
import { Textarea } from "@/shared/ui/textarea";

import { AssumptionList, INVESTChecklist, QualityEvaluation, UserStoryCard } from "./StoryComponents";
import { GenerationWorkflowIndicator } from "./WorkflowComponents";
import {
  createDemoGeneration,
  evaluateInvestLocally,
  getMockImprovementRecommendations,
  getServerGenerationHistory,
  MOCK_REQUIREMENTS,
  optimizeUserStoryLocally,
  readGenerationHistory,
  saveGeneration,
  subscribeToGenerationHistory,
} from "../_lib/mock-service";
import type { AcceptanceCriterion, GenerationRecord, StoryCandidate, ValidatedRequirement } from "../_lib/types";

function selectedCandidate(requirement: ValidatedRequirement, candidateId?: string): StoryCandidate {
  const candidates = createDemoGeneration(requirement).candidates;
  return candidates.find((candidate) => candidate.storyId === candidateId) ?? candidates[0];
}

export function UserStoryQualityEvaluationView({
  initialRequirementId,
  initialCandidateId,
  initialResumeId,
}: {
  initialRequirementId?: string;
  initialCandidateId?: string;
  initialResumeId?: string;
}) {
  const requirement = MOCK_REQUIREMENTS.find((item) => item.id === initialRequirementId) ?? MOCK_REQUIREMENTS[0];
  const history = useSyncExternalStore(subscribeToGenerationHistory, readGenerationHistory, getServerGenerationHistory);
  const record = history.find((item) => item.id === initialResumeId);
  const candidate = record?.candidates.find((item) => item.storyId === initialCandidateId)
    ?? record?.candidates.find((item) => item.id === record.selectedCandidateId)
    ?? selectedCandidate(requirement, initialCandidateId);
  const resumeError = initialResumeId && record && !record.candidates.some((item) => item.storyId === initialCandidateId)
    ? "The selected story could not be found in this generation. Return to generation and try again."
    : initialResumeId && !record
      ? "The generated story could not be restored from browser history. Return to generation and try again."
      : null;

  return (
    <UserStoryQualityEvaluationContent
      key={`${initialResumeId ?? ""}:${record?.id ?? ""}`}
      requirement={requirement}
      candidate={candidate}
      record={record}
      resumeError={resumeError}
      initialResumeId={initialResumeId}
    />
  );
}

function UserStoryQualityEvaluationContent({
  requirement,
  candidate,
  record,
  resumeError,
  initialResumeId,
}: {
  requirement: ValidatedRequirement;
  candidate: StoryCandidate;
  record?: GenerationRecord;
  resumeError: string | null;
  initialResumeId?: string;
}) {
  const [userStory, setUserStory] = useState(record?.draft.userStory ?? candidate.userStory);
  const [editingStory, setEditingStory] = useState(false);
  const [optimizationNotice, setOptimizationNotice] = useState("");

  const criteria: AcceptanceCriterion[] = record?.draft.acceptanceCriteria ?? candidate.acceptanceCriteria;
  const investAssessment = evaluateInvestLocally(userStory, criteria);
  const hasQualityScores = candidate.assessment.length > 0;
  const overall = hasQualityScores
    ? Math.round(candidate.assessment.reduce((total, dimension) => total + dimension.score, 0) / candidate.assessment.length * 100)
    : null;
  const recommendations = getMockImprovementRecommendations(candidate);
  const criteriaUrl = `/story-refinement/acceptance-criteria?requirementId=${encodeURIComponent(requirement.id)}&candidateId=${encodeURIComponent(candidate.storyId)}${initialResumeId ? `&resumeId=${encodeURIComponent(initialResumeId)}` : ""}`;
  const generationUrl = `/story-refinement/candidates?requirementId=${encodeURIComponent(requirement.id)}${initialResumeId ? `&resumeId=${encodeURIComponent(initialResumeId)}` : ""}`;

  function persistReviewState() {
    if (!record) return;
    const updatedCandidate = { ...candidate, userStory };
    saveGeneration({
      ...record,
      candidates: record.candidates.map((item) => item.id === candidate.id ? updatedCandidate : item),
      selectedCandidateId: candidate.id,
      draft: { userStory, acceptanceCriteria: criteria.map((criterion) => ({ ...criterion })) },
    });
  }

  return (
    <PageContainer>
      <PageHeader
        title="Quality Score & Acceptance Criteria"
        description="Review the generated story, its available quality evidence, and testable acceptance criteria."
        actions={
          <Button asChild variant="outline">
            <Link href={generationUrl} onClick={persistReviewState}><ArrowLeftIcon aria-hidden /> Back to User Story Generation</Link>
          </Button>
        }
      />

      <GenerationWorkflowIndicator
        currentStep="quality"
        requirementId={requirement.id}
        candidateId={candidate.storyId}
        resumeId={initialResumeId}
      />

      {resumeError ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" /> {resumeError}
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <Card className="border-primary/25">
            <CardContent className="pt-5">
              <UserStoryCard
                story={{ storyId: candidate.storyId, requirementId: requirement.id, text: userStory }}
                title="Generated user story"
                actions={<span className="rounded-sm border bg-muted px-2.5 py-1.5 text-xs font-medium">{candidate.label}</span>}
              />
              {editingStory ? (
                <Textarea className="mt-4" aria-label="Edit selected user story" value={userStory} onChange={(event) => setUserStory(event.target.value)} rows={3} />
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setEditingStory((editing) => !editing)}>{editingStory ? "Done Editing" : "Edit User Story"}</Button>
                <Button type="button" onClick={() => {
                  const result = optimizeUserStoryLocally(userStory, requirement);
                  setUserStory(result.optimizedStory);
                  setOptimizationNotice(`${result.explanation} Prototype formatting only; no LLM or semantic optimizer is running.`);
                }}>Optimize User Story</Button>
              </div>
              {optimizationNotice ? <p role="status" className="mt-3 text-sm text-muted-foreground">{optimizationNotice}</p> : null}
            </CardContent>
          </Card>

          <Card className="border-primary/30 bg-primary/5">
            <CardHeader className="pb-3">
              <CardDescription>Overall quality score</CardDescription>
              <CardTitle className="font-mono text-4xl tabular-nums">{overall === null ? "Not assessed" : `${overall}%`}</CardTitle>
            </CardHeader>
            {overall !== null ? (
              <CardContent>
                <Progress value={overall} aria-label="Overall quality score" className="h-2" />
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Mean of the supplied quality dimensions. Scores are guidance, not proof of correctness.</p>
              </CardContent>
            ) : (
              <CardContent><p className="text-xs leading-relaxed text-muted-foreground">This generation did not include quality metrics. Review the story and criteria with your team.</p></CardContent>
            )}
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quality metrics</CardTitle>
            <CardDescription>Dimension scores and their supporting rationale.</CardDescription>
          </CardHeader>
          <CardContent>
            {hasQualityScores
              ? <QualityEvaluation scores={candidate.assessment} />
              : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No quality dimension data was returned for this story.</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Acceptance criteria</CardTitle>
            <CardDescription>Review the expected behavior in Given–When–Then form.</CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href={criteriaUrl}>Edit acceptance criteria</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {criteria.length ? (
            <ol className="grid gap-3 md:grid-cols-2">
              {criteria.map((criterion, index) => (
                <li key={criterion.id} className="rounded-md border bg-card p-3">
                  <p className="mb-2 text-xs font-semibold uppercase text-primary">{criterion.id || `AC${index + 1}`}{criterion.title ? ` · ${criterion.title}` : ""}</p>
                  <dl className="grid gap-2 text-sm sm:grid-cols-3">
                    <div><dt className="text-xs font-medium text-muted-foreground">Given</dt><dd className="mt-0.5 leading-relaxed">{criterion.given}</dd></div>
                    <div><dt className="text-xs font-medium text-muted-foreground">When</dt><dd className="mt-0.5 leading-relaxed">{criterion.when}</dd></div>
                    <div><dt className="text-xs font-medium text-muted-foreground">Then</dt><dd className="mt-0.5 leading-relaxed">{criterion.then}</dd></div>
                  </dl>
                </li>
              ))}
            </ol>
          ) : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No acceptance criteria are available for this story yet.</p>}
        </CardContent>
      </Card>

      <details className="rounded-md border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium">Additional assessment details</summary>
        <div className="mt-4 space-y-5">
          <INVESTChecklist criteria={investAssessment} />
          <div className="grid gap-4 lg:grid-cols-2">
            <AssumptionList assumptions={candidate.unsupportedAssumptions} />
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base"><LightbulbIcon aria-hidden className="size-4 text-primary" /> Improvement recommendations</CardTitle>
                <CardDescription>Suggestions to discuss with the Product Owner.</CardDescription>
              </CardHeader>
              <CardContent>
                {recommendations.length ? (
                  <ul className="space-y-2">
                    {recommendations.map((recommendation) => <li key={recommendation} className="flex gap-2 text-sm leading-relaxed"><ArrowRightIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />{recommendation}</li>)}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No recommendations are available. Review the requirement and criteria manually.</p>}
              </CardContent>
            </Card>
          </div>
          <Alert className="border-primary/25 bg-primary/5">
            <UserRoundCheckIcon aria-hidden />
            <AlertTitle>Human decision required</AlertTitle>
            <AlertDescription>Scores and recommendations can be wrong or incomplete; the final decision belongs to the human reviewer.</AlertDescription>
          </Alert>
        </div>
      </details>

      <div className="flex justify-start border-t pt-4">
        <Button asChild variant="outline">
          <Link href={generationUrl} onClick={persistReviewState}><ArrowLeftIcon aria-hidden /> Back to User Story Generation</Link>
        </Button>
      </div>
    </PageContainer>
  );
}
