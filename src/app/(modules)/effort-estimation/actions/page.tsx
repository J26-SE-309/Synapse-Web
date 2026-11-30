import type { Metadata } from "next";

import { ActionResultsView } from "../_components/ActionResultsView";

export const metadata: Metadata = { title: "Suggested actions · Effort & Sprint Risk" };

export default function SuggestedActionsPage() {
  return <ActionResultsView />;
}
