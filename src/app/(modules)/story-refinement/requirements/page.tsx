import type { Metadata } from "next";

import { ValidatedRequirementsView } from "../_components/ValidatedRequirementsView";

export const metadata: Metadata = { title: "Requirements Selection · Story Refinement" };

export default async function ValidatedRequirementsPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[] }>;
}) {
  const { requirementId } = await searchParams;
  const initialRequirementId = (Array.isArray(requirementId) ? requirementId[0] : requirementId) || undefined;
  return <ValidatedRequirementsView initialRequirementId={initialRequirementId} />;
}