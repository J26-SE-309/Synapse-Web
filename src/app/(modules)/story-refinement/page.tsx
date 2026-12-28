import type { Metadata } from "next";

import { StoryRefinementDashboard } from "./_components/StoryRefinementDashboard";

export const metadata: Metadata = { title: "Story Refinement" };

export default function StoryRefinementPage() {
  return <StoryRefinementDashboard />;
}
