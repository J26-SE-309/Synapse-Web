"use client";

import { ArrowRightIcon, PlusIcon, RotateCcwIcon, ScissorsIcon, TriangleAlertIcon, Undo2Icon, XIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { describeError } from "@/shared/api/gateway";
import { useStories } from "@/shared/backlog/api";
import type { Sprint, Story } from "@/shared/backlog/types";
import { cn } from "@/shared/lib/utils";
import type { Project } from "@/shared/projects/api";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Field, FieldLabel } from "@/shared/ui/field";
import { NativeSelect, NativeSelectOption } from "@/shared/ui/native-select";
import { Skeleton } from "@/shared/ui/skeleton";
import { Spinner } from "@/shared/ui/spinner";

import { useWhatIf } from "../_lib/api";
import { toAddedStory, toWhatIfRequest } from "../_lib/estimate";
import { number, percent, points } from "../_lib/format";
import type { PlanChange, PlannedStory, SprintRisk, WhatIfResponse } from "../_lib/types";
import { RiskBadge } from "./indicators";

/** "66% → 47%": a value before and after the changes. */
function Change({ from, to }: { from: string; to: string }) {
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      {from} <ArrowRightIcon aria-label="becomes" className="size-3.5 shrink-0" /> <span className="font-semibold">{to}</span>
    </span>
  );
}

function SprintFigure({ label, from, to, detail }: { label: string; from: string; to: string; detail?: string }) {
  return (
    <div className="space-y-1 py-3 first:pt-0 last:pb-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg">
        <Change from={from} to={to} />
      </dd>
      {detail ? <dd className="text-xs text-muted-foreground tabular-nums">{detail}</dd> : null}
    </div>
  );
}

/** The whole sprint before and after the changes (A1): over-commitment, committed points, spillovers. */
function SprintComparison({ before, after }: { before: SprintRisk; after: SprintRisk }) {
  const capacity = after.capacity_points;
  return (
    <dl className="divide-y divide-border/60">
      {before.overcommit_probability != null && after.overcommit_probability != null ? (
        <div className="space-y-2 pb-3">
          <dt className="text-xs text-muted-foreground">Chance of over-committing</dt>
          <dd className="flex flex-wrap items-center gap-2 text-2xl">
            <Change from={percent(before.overcommit_probability)} to={percent(after.overcommit_probability)} />
            <RiskBadge level={after.sprint_risk_level} />
          </dd>
        </div>
      ) : (
        <div className="pb-3">
          <dt className="text-xs text-muted-foreground">Chance of over-committing</dt>
          <dd className="text-sm text-muted-foreground">Not known: the sprint has no capacity and the team no history yet.</dd>
        </div>
      )}
      <SprintFigure
        label="Committed points (typical)"
        from={points(before.committed_points.p50)}
        to={points(after.committed_points.p50)}
        detail={capacity ? `The team usually manages about ${points(capacity.p50)}` : undefined}
      />
      {before.expected_overflow_points != null && after.expected_overflow_points != null ? (
        <SprintFigure
          label="Points expected not to fit"
          from={points(before.expected_overflow_points)}
          to={points(after.expected_overflow_points)}
        />
      ) : null}
      <SprintFigure
        label="Stories likely to spill over"
        from={number(before.expected_stories_at_risk, 1)}
        to={number(after.expected_stories_at_risk, 1)}
        detail={`of ${after.stories} ${after.stories === 1 ? "story" : "stories"}`}
      />
    </dl>
  );
}

/** One line of the plan: what the story risks now and with the changes. */
function StoryRisk({ before, after }: { before?: PlannedStory; after: PlannedStory }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      {before ? (
        <Change from={percent(before.spillover_probability)} to={percent(after.spillover_probability)} />
      ) : (
        <span className="tabular-nums">{percent(after.spillover_probability)}</span>
      )}
      <span className="text-muted-foreground">to spill over</span>
      <RiskBadge level={after.sprint_risk_level} variant="subtle" />
    </span>
  );
}

/**
 * What-if sprint planning (FR16): take stories out, split big ones or add backlog stories, and see what each change
 * does to the sprint's chance of over-committing and to each story's risk, before the team commits. The service
 * records none of it, and nothing changes in the sprint itself.
 */
export function WhatIfPlanner({
  project,
  sprint,
  stories,
  pinnedConfiguration,
}: {
  project: Project;
  sprint: Sprint;
  /** The sprint's stories still to do, as planned now. */
  stories: Story[];
  pinnedConfiguration: string | null;
}) {
  const ids = useId();
  const backlog = useStories(project.id);
  const { mutateAsync, isPending, isError, error } = useWhatIf();
  const [changes, setChanges] = useState<PlanChange[]>([]);
  const [plan, setPlan] = useState<WhatIfResponse | null>(null);
  const [candidate, setCandidate] = useState("");
  const latest = useRef(0);

  // Every change asks again; only the answer to the newest question is shown.
  useEffect(() => {
    const call = ++latest.current;
    const timer = window.setTimeout(() => {
      mutateAsync(toWhatIfRequest(sprint, stories, pinnedConfiguration, changes))
        .then((response) => {
          if (call === latest.current) setPlan(response);
        })
        .catch(() => undefined); // shown below
    }, changes.length > 0 ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [mutateAsync, sprint, stories, pinnedConfiguration, changes]);

  const removed = new Set(changes.flatMap((change) => (change.kind === "remove" ? [change.story_id] : [])));
  const split = new Set(changes.flatMap((change) => (change.kind === "split" ? [change.story_id] : [])));
  const added = changes.flatMap((change) => (change.kind === "add" ? [change.story] : []));
  const inSprint = useMemo(() => new Set(sprint.items.filter((item) => item.left_at === null).map((item) => item.story_id)), [sprint]);
  const candidates = (backlog.data ?? []).filter(
    (story) => story.status !== "done" && !inSprint.has(story.story_id) && !added.some((entry) => entry.story_id === story.story_id),
  );
  const titles = new Map([...stories, ...(backlog.data ?? [])].map((story) => [story.story_id, story.title]));
  const before = new Map((plan?.before.stories ?? []).map((story) => [story.story_id, story]));
  const after = plan?.after.stories ?? [];
  const partsOf = (storyId: string) => after.filter((story) => story.split_from === storyId);

  // A story has at most one change: its buttons offer one while it has none, and Undo takes it back.
  const make = (next: PlanChange) => setChanges((current) => [...current, next]);
  const undo = (storyId: string) =>
    setChanges((current) => current.filter((change) => (change.kind === "add" ? change.story.story_id : change.story_id) !== storyId));

  function add() {
    const story = candidates.find((entry) => entry.story_id === candidate);
    if (!story) return;
    setChanges((current) => [...current, { kind: "add", story: toAddedStory(story, sprint) }]);
    setCandidate("");
  }

  const summary =
    plan && plan.after.sprint.overcommit_probability != null && plan.before.sprint.overcommit_probability != null
      ? `Chance of over-committing ${percent(plan.before.sprint.overcommit_probability)}, with the changes ${percent(plan.after.sprint.overcommit_probability)}.`
      : "";

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>What if…</h3>
        </CardTitle>
        <CardDescription>
          Take stories out, split big ones or add stories from the backlog, and see what each change does to the
          sprint&apos;s risk before you commit. Nothing changes in the sprint until you change it yourself, and these
          plans are not kept in the prediction log.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {isError ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle>The plan could not be worked out</AlertTitle>
            <AlertDescription>{describeError(error)}</AlertDescription>
          </Alert>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {isPending ? "Working out the plan…" : summary}
        </p>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby={`${ids}-stories`} className="space-y-3">
            <h4 id={`${ids}-stories`} className="text-sm font-semibold">
              The sprint&apos;s stories
            </h4>
            <ul className="divide-y rounded-xl border">
              {stories.map((story) => {
                const out = removed.has(story.story_id);
                const parts = split.has(story.story_id) ? partsOf(story.story_id) : [];
                const now = after.find((entry) => entry.story_id === story.story_id);
                return (
                  <li key={story.story_id} className={cn("flex flex-col gap-2 p-3 sm:flex-row sm:items-start", out && "bg-muted/40")}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className={cn("text-sm font-medium", out && "text-muted-foreground line-through")}>{story.title}</p>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-mono">{story.story_id}</span>
                        {story.story_points != null ? <span>{points(story.story_points)} points (team)</span> : null}
                        {out ? <Badge variant="outline">Taken out</Badge> : null}
                        {parts.length > 0 ? <Badge variant="outline">Split into {parts.length}</Badge> : null}
                      </p>
                      {!out && now ? <StoryRisk before={before.get(story.story_id)} after={now} /> : null}
                      {parts.map((part, index) => (
                        <p key={part.story_id} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-muted-foreground">
                            Part {index + 1}: {points(part.predicted_story_points)} points,
                          </span>
                          <StoryRisk after={part} />
                        </p>
                      ))}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      {out || split.has(story.story_id) ? (
                        <Button size="xs" variant="outline" onClick={() => undo(story.story_id)} aria-label={`Undo the change to ${story.title}`}>
                          <Undo2Icon aria-hidden /> Undo
                        </Button>
                      ) : (
                        <>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => make({ kind: "remove", story_id: story.story_id })}
                            aria-label={`Take out ${story.title}`}
                          >
                            <XIcon aria-hidden /> Take out
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => make({ kind: "split", story_id: story.story_id, parts: 2 })}
                            aria-label={`Split ${story.title} in two`}
                          >
                            <ScissorsIcon aria-hidden /> Split
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
              {added.map((story) => {
                const now = after.find((entry) => entry.story_id === story.story_id);
                const title = titles.get(story.story_id) ?? story.title;
                return (
                  <li key={story.story_id} className="flex flex-col gap-2 bg-primary/5 p-3 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-medium">{title}</p>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-mono">{story.story_id}</span>
                        {story.story_points != null ? <span>{points(story.story_points)} points (team)</span> : null}
                        <Badge variant="outline">Added</Badge>
                      </p>
                      {now ? <StoryRisk after={now} /> : null}
                    </div>
                    <Button size="xs" variant="outline" onClick={() => undo(story.story_id)} aria-label={`Undo adding ${title}`}>
                      <Undo2Icon aria-hidden /> Undo
                    </Button>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field className="min-w-0 flex-1">
                <FieldLabel htmlFor={`${ids}-add`}>Add a story from the backlog</FieldLabel>
                <NativeSelect
                  id={`${ids}-add`}
                  className="w-full"
                  value={candidate}
                  onChange={(event) => setCandidate(event.target.value)}
                  disabled={candidates.length === 0}
                >
                  <NativeSelectOption value="">{candidates.length === 0 ? "No stories left to add" : "Choose a story"}</NativeSelectOption>
                  {candidates.map((story) => (
                    <NativeSelectOption key={story.story_id} value={story.story_id}>
                      {story.story_id} · {story.title}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Button variant="outline" onClick={add} disabled={!candidate}>
                <PlusIcon aria-hidden /> Add
              </Button>
            </div>
          </section>

          <section aria-labelledby={`${ids}-sprint`} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h4 id={`${ids}-sprint`} className="flex items-center gap-2 text-sm font-semibold">
                The sprint {isPending ? <Spinner aria-hidden className="size-3.5" /> : null}
              </h4>
              <Button size="xs" variant="ghost" onClick={() => setChanges([])} disabled={changes.length === 0}>
                <RotateCcwIcon aria-hidden /> Start again
              </Button>
            </div>
            <div className="rounded-xl bg-muted/40 p-4">
              {plan ? (
                <SprintComparison before={plan.before.sprint} after={plan.after.sprint} />
              ) : (
                <div className="space-y-3" aria-hidden>
                  <Skeleton className="h-8 w-40" />
                  <Skeleton className="h-6 w-32" />
                  <Skeleton className="h-6 w-28" />
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              A split story keeps its work: each part gets its share of the estimate, and the models judge each
              part&apos;s risk on its own.
            </p>
          </section>
        </div>
      </CardContent>
    </Card>
  );
}
