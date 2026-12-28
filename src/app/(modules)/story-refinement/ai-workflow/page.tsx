import type { Metadata } from "next";

import { DeveloperWorkflowView } from "../_components/DeveloperWorkflowView";

export const metadata: Metadata = { title: "SER AI Workflow · Story Refinement" };

export default async function SERModelWorkflowPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[] }>;
}) {
  const { requirementId } = await searchParams;
  const initialRequirementId = Array.isArray(requirementId) ? requirementId[0] : requirementId;
  return <DeveloperWorkflowView initialRequirementId={initialRequirementId} initialStep={2} />;
}
