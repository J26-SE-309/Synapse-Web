import type { Metadata } from "next";

import { NewRequirementView } from "../../_components/NewRequirementView";

export const metadata: Metadata = { title: "Add a requirement · Story Refinement" };

export default function NewRequirementPage() {
  return <NewRequirementView />;
}
