"use client";

import { ArrowLeftIcon, CheckIcon, LoaderCircleIcon, PencilIcon, RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

import { PageHeader } from "@/shared/components/PageHeader";
import { PageContainer } from "@/shared/components/PageContainer";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/shared/ui/card";
import { Textarea } from "@/shared/ui/textarea";

import { QualityScore, StatusBadge, UserStoryCard } from "./StoryComponents";
import { GenerationProgress, GenerationWorkflowIndicator } from "./WorkflowComponents";
import {
  EMPTY_PROJECT_CONTEXT,
  generateCandidates,
  getServerGenerationHistory,
  MOCK_REQUIREMENTS,
  readGenerationHistory,
  saveGeneration,
  subscribeToGenerationHistory,
} from "../_lib/mock-service";
import type { GenerationRecord, StoryCandidate, ValidatedRequirement } from "../_lib/types";

function overallScore(candidate: StoryCandidate): number | undefined {
  if (!candidate.assessment.length) return undefined;
  return candidate.assessment.reduce((total, item) => total + item.score, 0) / candidate.assessment.length;
}

export function UserStoryCandidatesView({
  initialRequirementId,
  initialResumeId,
}: {
  initialRequirementId?: string;
  initialResumeId?: string;
}) {
  const history = useSyncExternalStore(subscribeToGenerationHistory, readGenerationHistory, getServerGenerationHistory);
  const restoredGeneration = history.find((record) => record.id === initialResumeId);
  return (
    <UserStoryCandidatesContent
      key={`${initialResumeId ?? ""}:${restoredGeneration?.id ?? ""}`}
      initialRequirementId={initialRequirementId}
      initialResumeId={initialResumeId}
      initialGeneration={restoredGeneration}
    />
  );
}

function UserStoryCandidatesContent({
  initialRequirementId,
  initialResumeId,
  initialGeneration,
}: {
  initialRequirementId?: string;
  initialResumeId?: string;
  initialGeneration?: GenerationRecord;
}) {
  const router = useRouter();
  const initialRequirement = MOCK_REQUIREMENTS.find((item) => item.id === initialRequirementId) ?? MOCK_REQUIREMENTS[0];
  const [requirement, setRequirement] = useState<ValidatedRequirement>(initialRequirement);
  const [activeResumeId, setActiveResumeId] = useState(initialResumeId);
  const [generation, setGeneration] = useState<GenerationRecord | null>(initialGeneration ?? null);
  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(null);
  const [editedStories, setEditedStories] = useState<Record<string, string>>({});
  const [isRegenerating, setIsRegenerating] = useState(!initialGeneration && !initialResumeId);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const candidates = generation?.candidates ?? [];
  const lastGeneratedRequirementId = useRef<string | null>(initialGeneration ? requirement.id : null);

  const runGeneration = useCallback(async (selectedRequirement: ValidatedRequirement, candidateIndex?: number, quiet = false, candidateId?: string) => {
    if (!quiet) setIsRegenerating(true);
    setError(null);
    if (!quiet) setNotice(null);
    try {
      const generated = await generateCandidates({
        requirement: selectedRequirement,
        context: { ...EMPTY_PROJECT_CONTEXT, actor: selectedRequirement.actor },
        projectId: null,
      });
      if (candidateIndex === undefined) {
        setGeneration(generated);
        setEditedStories({});
      } else {
        if (!generated.candidates[candidateIndex]) {
          setError(`User Story ${candidateIndex + 1} could not be regenerated because the service returned fewer candidates.`);
          return;
        }
        setGeneration((current) => {
          if (!current) return generated;
          const replacement = generated.candidates[candidateIndex];
          return {
            ...current,
            candidates: current.candidates.map((candidate, index) => index === candidateIndex ? replacement : candidate),
          };
        });
        setEditedStories((current) => {
          const next = { ...current };
          if (candidateId) delete next[candidateId];
          return next;
        });
      }
      if (!quiet) {
        setNotice(candidateIndex === undefined
          ? "User stories generated. Review and edit a story before continuing."
          : `Candidate ${candidateIndex + 1} regenerated.`);
      }
    } catch {
      setError("User stories could not be generated. Try again; your current results are unchanged.");
    } finally {
      setIsRegenerating(false);
    }
  }, []);

  useEffect(() => {
    if (activeResumeId) return;
    if (lastGeneratedRequirementId.current === requirement.id) return;
    lastGeneratedRequirementId.current = requirement.id;
    void runGeneration(requirement, undefined, true);
  }, [activeResumeId, requirement, runGeneration]);

  const ranked = candidates
    .map((candidate) => ({ candidate, score: overallScore(candidate) }))
    .filter((item): item is { candidate: StoryCandidate; score: number } => item.score !== undefined)
    .sort((left, right) => right.score - left.score);
  const recommendedId = ranked[0]?.candidate.id;

  function updateRequirement(id: string) {
    const selected = MOCK_REQUIREMENTS.find((item) => item.id === id);
    if (!selected) return;
    setRequirement(selected);
    setActiveResumeId(undefined);
    setGeneration(null);
    setEditingCandidateId(null);
    setError(null);
    setNotice(null);
    setIsRegenerating(true);
  }

  function editStory(candidate: StoryCandidate, value: string) {
    setEditedStories((current) => ({ ...current, [candidate.id]: value }));
  }

  function openQualityPage(candidate: StoryCandidate) {
    if (!generation) return;
    const userStory = editedStories[candidate.id] ?? candidate.userStory;
    const updatedCandidate = { ...candidate, userStory };
    const updatedGeneration: GenerationRecord = {
      ...generation,
      candidates: generation.candidates.map((item) => item.id === candidate.id ? updatedCandidate : item),
      selectedCandidateId: candidate.id,
      draft: {
        userStory,
        acceptanceCriteria: candidate.acceptanceCriteria.map((criterion) => ({ ...criterion })),
      },
    };
    saveGeneration(updatedGeneration);
    router.push(`/story-refinement/evaluation?requirementId=${encodeURIComponent(requirement.id)}&candidateId=${encodeURIComponent(candidate.storyId)}&resumeId=${encodeURIComponent(generation.id)}`);
  }

  return (
    <PageContainer>
      <PageHeader
        title="User Story Generation"
        description="Generate and refine story options for one validated requirement."
        actions={
          <Button asChild variant="outline">
            <Link href={`/story-refinement/requirements?requirementId=${encodeURIComponent(requirement.id)}`}><ArrowLeftIcon aria-hidden /> Requirements</Link>
          </Button>
        }
      />

      <GenerationWorkflowIndicator
        currentStep="generation"
        requirementId={requirement.id}
        candidateId={generation?.candidates.find((item) => item.id === generation.selectedCandidateId)?.storyId}
        resumeId={generation?.id ?? activeResumeId}
      />
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase text-primary">Selected requirement · {requirement.id}</p>
              <CardTitle className="mt-1 text-base">{requirement.title}</CardTitle>
              <CardDescription className="mt-2 max-w-4xl text-sm leading-relaxed text-foreground">{requirement.text}</CardDescription>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="candidate-requirement" className="text-xs font-medium text-muted-foreground">Change requirement</label>
              <select
                id="candidate-requirement"
                value={requirement.id}
                onChange={(event) => updateRequirement(event.target.value)}
                className="h-9 min-w-56 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {MOCK_REQUIREMENTS.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.title}</option>)}
              </select>
            </div>
          </div>
        </CardHeader>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Quality metrics are guidance, not proof of correctness. Human review is still required.</p>
        <Button type="button" variant="outline" onClick={() => void runGeneration(requirement)} disabled={isRegenerating}>
          {isRegenerating ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : <RotateCwIcon aria-hidden />}
          {isRegenerating ? "Generating user stories…" : "Regenerate user stories"}
        </Button>
      </div>

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" /> {error}
        </div>
      ) : null}
      {initialResumeId && !initialGeneration && activeResumeId && !generation ? (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          The saved generation could not be restored. Choose a requirement above to generate new stories.
        </div>
      ) : null}
      {notice ? <p role="status" className="rounded-md border border-success/30 bg-success-soft px-3 py-2 text-sm text-success">{notice}</p> : null}

      {isRegenerating && !candidates.length ? (
        <GenerationProgress label="Generating user stories…" rows={3} />
      ) : (
        <div className="grid items-stretch gap-4 lg:grid-cols-3">
          {candidates.map((candidate, index) => {
            const score = overallScore(candidate);
            const recommended = candidate.id === recommendedId;
            const isEditing = editingCandidateId === candidate.id;
            const story = editedStories[candidate.id] ?? candidate.userStory;
            return (
              <Card key={candidate.id} className={`flex flex-col ${recommended ? "border-primary ring-1 ring-primary/35" : ""}`}>
                <CardHeader className="border-b bg-muted/15 pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted-foreground">{candidate.storyId}</p>
                      <CardTitle className="mt-1 text-base">User Story {index + 1}</CardTitle>
                      <CardDescription className="mt-1">{candidate.label}</CardDescription>
                    </div>
                    {recommended ? <StatusBadge status="Recommended" /> : null}
                  </div>
                  {score === undefined
                    ? <p className="text-xs text-muted-foreground">Quality score not supplied</p>
                    : <QualityScore label="Overall quality" score={score} overall />}
                </CardHeader>

                <CardContent className="flex-1 pt-4">
                  <section aria-label={`User story ${index + 1}`} className="space-y-2">
                    {isEditing ? (
                      <Textarea
                        aria-label={`Edit User Story ${index + 1}`}
                        value={story}
                        onChange={(event) => editStory(candidate, event.target.value)}
                        rows={4}
                        className="min-h-28 resize-y text-sm leading-relaxed"
                      />
                    ) : <UserStoryCard story={{ storyId: candidate.storyId, requirementId: requirement.id, text: story }} title="Generated user story" />}
                    {editedStories[candidate.id] ? <p className="text-xs text-muted-foreground">Edit will be carried to quality review. Generated scores remain unchanged.</p> : null}
                  </section>
                </CardContent>

                <CardFooter className="flex flex-wrap gap-2 border-t pt-4">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditingCandidateId(isEditing ? null : candidate.id)}
                  >
                    <PencilIcon aria-hidden /> {isEditing ? "Save Edit" : "Edit"}
                  </Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Regenerate User Story ${index + 1}`} title={`Regenerate User Story ${index + 1}`} onClick={() => void runGeneration(requirement, index, false, candidate.id)} disabled={isRegenerating}>
                    <RotateCwIcon aria-hidden />
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => {
                    if (!generation) return;
                    const selected = { ...candidate, userStory: story };
                    const updated: GenerationRecord = {
                      ...generation,
                      candidates: generation.candidates.map((item) => item.id === candidate.id ? selected : item),
                      selectedCandidateId: candidate.id,
                      draft: { userStory: story, acceptanceCriteria: selected.acceptanceCriteria.map((criterion) => ({ ...criterion })) },
                    };
                    saveGeneration(updated);
                    router.push(`${candidateRefinementUrl(requirement.id, candidate.storyId)}&resumeId=${encodeURIComponent(generation.id)}`);
                  }}>
                    <CheckIcon aria-hidden /> Select
                  </Button>
                  <Button type="button" className="w-full" onClick={() => openQualityPage(candidate)}>
                    View Quality Score &amp; Acceptance Criteria
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}

function candidateRefinementUrl(requirementId: string, candidateId: string): string {
  return `/story-refinement?requirementId=${encodeURIComponent(requirementId)}&candidateId=${encodeURIComponent(candidateId)}`;
}
