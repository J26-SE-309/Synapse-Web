import type { Metadata } from "next";

import { UserStoryQualityEvaluationView } from "../_components/UserStoryQualityEvaluationView";

export const metadata: Metadata = { title: "Quality Score & Acceptance Criteria · Story Refinement" };

export default async function UserStoryQualityEvaluationPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[]; candidateId?: string | string[]; resumeId?: string | string[] }>;
}) {
  const { requirementId, candidateId, resumeId } = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
  return (
    <UserStoryQualityEvaluationView
      initialRequirementId={first(requirementId)}
      initialCandidateId={first(candidateId)}
      initialResumeId={first(resumeId)}
    />
  );
}