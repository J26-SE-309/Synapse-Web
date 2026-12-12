import { ArrowRightIcon, ListTodoIcon } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";

import { PageContainer } from "@/shared/components/PageContainer";
import { PageHeader } from "@/shared/components/PageHeader";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";

export const metadata: Metadata = { title: "Backlog Integration · Story Refinement" };

export default function StoryRefinementSprintPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Backlog integration"
        description="Send an approved story to the selected project's backlog from its human review."
        icon={ListTodoIcon}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Approval comes first</CardTitle>
          <CardDescription>
            Review decisions stay explicit. A story is not added to a project or sprint until it is approved and you start the integration action.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ol className="list-inside list-decimal space-y-2 text-sm text-muted-foreground">
            <li>Select the project you want to work in from the project picker.</li>
            <li>Open Human Review and approve the story and its acceptance criteria.</li>
            <li>Use the integration action there, then follow the success message to the created backlog item or sprint.</li>
          </ol>
          <p className="text-xs text-muted-foreground">
            Only fields supported by the backlog are sent. Story points, dependencies, capacity, and sprint details are never filled in automatically.
          </p>
          <Button asChild>
            <Link href="/story-refinement/review">Go to Human Review <ArrowRightIcon aria-hidden /></Link>
          </Button>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
