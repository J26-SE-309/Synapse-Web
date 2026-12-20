import type { Metadata } from "next";

import { SERModelWorkflow } from "../_components/SERModelWorkflow";

export const metadata: Metadata = { title: "SER AI Workflow · Story Refinement" };

export default async function SERModelWorkflowPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[] }>;
}) {
  const { requirementId } = await searchParams;
  const initialRequirementId = Array.isArray(requirementId) ? requirementId[0] : requirementId;
  return <SERModelWorkflow initialRequirementId={initialRequirementId} />;
}
