import type { Metadata } from "next";

import { DeveloperWorkflowView } from "../_components/DeveloperWorkflowView";

export const metadata: Metadata = { title: "Acceptance Criteria Generator · Story Refinement" };

export default async function AcceptanceCriteriaPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[]; candidateId?: string | string[] }>;
}) {
  const { requirementId, candidateId } = await searchParams;
  const initialRequirementId = Array.isArray(requirementId) ? requirementId[0] : requirementId;
  const initialCandidateId = Array.isArray(candidateId) ? candidateId[0] : candidateId;
  return (
    <DeveloperWorkflowView
      initialRequirementId={initialRequirementId}
      initialCandidateId={initialCandidateId}
      initialStep={5}
    />
  );
}