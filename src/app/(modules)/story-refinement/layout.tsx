import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";

export default function StoryRefinementLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-5">
      <Alert className="mx-auto max-w-7xl border-primary/25 bg-primary/5">
        <InfoIcon aria-hidden />
        <AlertTitle>Prototype data and persistence</AlertTitle>
        <AlertDescription>
          Validated requirements are sample records. Refinement history and review decisions are saved in this browser;
          approved stories reach a project backlog only when you choose the integration action in Human Review.
        </AlertDescription>
      </Alert>
      {children}
    </div>
  );
}
