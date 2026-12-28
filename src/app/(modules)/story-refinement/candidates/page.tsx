import type { Metadata } from "next";

import { DeveloperWorkflowView } from "../_components/DeveloperWorkflowView";

export const metadata: Metadata = { title: "User Story Generation · Story Refinement" };

export default async function UserStoryCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[] }>;
}) {
  const { requirementId } = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
  return <DeveloperWorkflowView initialRequirementId={first(requirementId)} initialStep={3} />;
}