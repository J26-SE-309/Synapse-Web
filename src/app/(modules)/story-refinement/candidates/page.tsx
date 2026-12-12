import type { Metadata } from "next";

import { UserStoryCandidatesView } from "../_components/UserStoryCandidatesView";

export const metadata: Metadata = { title: "User Story Generation · Story Refinement" };

export default async function UserStoryCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ requirementId?: string | string[]; resumeId?: string | string[] }>;
}) {
  const { requirementId, resumeId } = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
  return <UserStoryCandidatesView initialRequirementId={first(requirementId)} initialResumeId={first(resumeId)} />;
}