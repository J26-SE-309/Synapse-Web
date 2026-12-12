"use client";

import { ArrowRightIcon, ClipboardCheckIcon, HistoryIcon, ListChecksIcon, ListTodoIcon } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";

import { PageContainer } from "@/shared/components/PageContainer";
import { PageHeader } from "@/shared/components/PageHeader";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";

import { getServerGenerationHistory, readGenerationHistory, subscribeToGenerationHistory } from "../_lib/mock-service";
import type { GenerationRecord } from "../_lib/types";

const HISTORY_URL = "/story-refinement/history";

function statusOf(record: GenerationRecord): NonNullable<GenerationRecord["status"]> {
  return record.status ?? (record.approvedAt ? "Approved" : "Draft");
}

function reviewUrl(record: GenerationRecord): string {
  const candidate = record.candidates.find((item) => item.id === record.selectedCandidateId);
  const query = new URLSearchParams({
    requirementId: record.requirementId,
    candidateId: candidate?.storyId ?? record.requirementId,
    resumeId: record.id,
  });
  return `/story-refinement/review?${query.toString()}`;
}

const WORKFLOW = [
  {
    step: "1",
    title: "Choose a validated requirement",
    description: "Start from an accepted requirement and keep its source visible throughout refinement.",
    href: "/story-refinement/requirements",
    action: "Browse requirements",
    icon: ListTodoIcon,
  },
  {
    step: "2",
    title: "Generate and refine the story",
    description: "Add only relevant project context, compare candidates, and keep the requirement as the source of truth.",
    href: "/story-refinement/refine",
    action: "Open refinement",
    icon: ListChecksIcon,
  },
  {
    step: "3",
    title: "Prepare testable acceptance criteria",
    description: "Review quality findings and criteria before handing the draft to a human reviewer.",
    href: "/story-refinement/acceptance-criteria",
    action: "Review criteria",
    icon: ClipboardCheckIcon,
  },
  {
    step: "4",
    title: "Review and decide",
    description: "Approve or request changes. Backlog integration is an explicit next action, not an automatic side effect.",
    href: "/story-refinement/review",
    action: "Open human review",
    icon: HistoryIcon,
  },
] as const;

export function StoryRefinementDashboard() {
  const history = useSyncExternalStore(
    subscribeToGenerationHistory,
    readGenerationHistory,
    getServerGenerationHistory,
  );
  const drafts = history.filter((record) => statusOf(record) === "Draft");
  const approved = history.filter((record) => statusOf(record) === "Approved");
  const nextDraft = drafts[0];

  return (
    <PageContainer>
      <PageHeader
        title="Story refinement"
        description="Move validated requirements through story drafting, quality checks, acceptance criteria, and a human decision."
        actions={
          <Button asChild>
            <Link href="/story-refinement/requirements">
              Choose a requirement <ArrowRightIcon aria-hidden />
            </Link>
          </Button>
        }
      />

      <section aria-labelledby="refinement-status-heading" className="space-y-3">
        <div>
          <h2 id="refinement-status-heading" className="text-lg font-semibold">Your saved work</h2>
          <p className="text-sm text-muted-foreground">Counts reflect the refinement history saved in this browser.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Drafts to review</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{drafts.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">Generated versions not yet approved or rejected.</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Approved versions</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{approved.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">Approval is separate from adding a story to a project backlog.</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Saved generations</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{history.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">Up to 20 recent versions are kept on this device.</CardContent>
          </Card>
        </div>
      </section>

      {nextDraft ? (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base">Next action: review a saved draft</CardTitle>
            <CardDescription>
              {nextDraft.requirementId} is waiting for a human decision. Review the story and criteria before approving or requesting changes.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href={reviewUrl(nextDraft)}>Continue review <ArrowRightIcon aria-hidden /></Link>
            </Button>
            <Button asChild variant="outline"><Link href={HISTORY_URL}>View all saved work</Link></Button>
          </CardContent>
        </Card>
      ) : history.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No saved refinement work yet</CardTitle>
            <CardDescription>
              Start with a validated requirement. Once you generate and save a draft, pending review work will appear here.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline"><Link href="/story-refinement/requirements">Browse validated requirements</Link></Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No drafts waiting for review</CardTitle>
            <CardDescription>
              Your saved versions have been reviewed. Open history to compare or restore a version.
            </CardDescription>
          </CardHeader>
          <CardContent><Button asChild variant="outline"><Link href={HISTORY_URL}>Open generation history</Link></Button></CardContent>
        </Card>
      )}

      <section aria-labelledby="refinement-workflow-heading" className="space-y-3">
        <div>
          <h2 id="refinement-workflow-heading" className="text-lg font-semibold">Refinement workflow</h2>
          <p className="text-sm text-muted-foreground">Follow the sequence, or return to any step to continue existing work.</p>
        </div>
        <ol className="grid gap-3 md:grid-cols-2">
          {WORKFLOW.map(({ step, title, description, href, action, icon: Icon }) => (
            <li key={step}>
              <Card className="h-full">
                <CardHeader className="flex-row items-start gap-3 space-y-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Icon aria-hidden className="size-4" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">Step {step}</p>
                    <CardTitle className="text-base">{title}</CardTitle>
                    <CardDescription>{description}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <Button asChild size="sm" variant="outline"><Link href={href}>{action} <ArrowRightIcon aria-hidden /></Link></Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </PageContainer>
  );
}
