import type { Metadata } from "next";

import { DeveloperWorkflowView } from "../_components/DeveloperWorkflowView";

export const metadata: Metadata = { title: "Review & Approval · Story Refinement" };

export default async function ReviewApprovalPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[]; candidateId?: string | string[] }>;
}) {
  const { requirementId, candidateId } = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
  return (
    <DeveloperWorkflowView
      initialRequirementId={first(requirementId)}
      initialCandidateId={first(candidateId)}
      initialStep={9}
    />
  );
}