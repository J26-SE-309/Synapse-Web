"use client";

import { ListChecksIcon, TriangleAlertIcon } from "lucide-react";

import { describeError } from "@/shared/api/gateway";
import { EmptyState } from "@/shared/components/EmptyState";
import { PageHeader } from "@/shared/components/PageHeader";
import { InsightsIllustration } from "@/shared/illustrations";
import type { Project } from "@/shared/projects/api";
import { ProjectGate } from "@/shared/projects/ProjectGate";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Skeleton } from "@/shared/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/table";

import { useActionResults } from "../_lib/api";
import { ACTION_LABELS, label, percent } from "../_lib/format";
import type { ActionResults, RecommendationResults } from "../_lib/types";

function Figure({ title, value, detail }: { title: string; value: string; detail?: string }) {
  return (
    <div className="space-y-1 rounded-xl bg-muted/50 p-4">
      <dt className="text-xs text-muted-foreground">{title}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {detail ? <dd className="text-xs text-muted-foreground">{detail}</dd> : null}
    </div>
  );
}

const outcome = (results: ActionResults) => (results.stories === 0 ? "—" : percent(results.at_risk));

/** Stories with an accepted action against the others: the risk then, what was expected, what happened. */
function Comparison({ data }: { data: RecommendationResults }) {
  const rows: [string, ActionResults][] = [
    ["With an accepted action", data.accepted_results],
    ["None accepted", data.other_results],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Did the accepted actions help?</h2>
        </CardTitle>
        <CardDescription>
          Stories whose sprint has closed. &quot;What happened&quot; is the share that spilled over, had their points changed during the
          sprint, or were reopened.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Stories</TableHead>
              <TableHead className="text-right">Known outcomes</TableHead>
              <TableHead className="text-right">Risk when predicted</TableHead>
              <TableHead className="text-right">Expected once done</TableHead>
              <TableHead className="text-right">What happened</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([name, results]) => (
              <TableRow key={name}>
                <TableCell className="font-medium">{name}</TableCell>
                <TableCell className="text-right tabular-nums">{results.stories}</TableCell>
                <TableCell className="text-right tabular-nums">{percent(results.risk_before)}</TableCell>
                <TableCell className="text-right tabular-nums">{percent(results.expected_after)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{outcome(results)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">
          These are observations, not an experiment: accepting an action says the team meant to act, and the stories it was accepted
          for differ from the others, so the difference is not the action&apos;s effect alone.
        </p>
      </CardContent>
    </Card>
  );
}

function PerAction({ data }: { data: RecommendationResults }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>By action</h2>
        </CardTitle>
        <CardDescription>How often each action was suggested and accepted, and how its stories turned out.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Action</TableHead>
              <TableHead className="text-right">Suggested</TableHead>
              <TableHead className="text-right">Accepted</TableHead>
              <TableHead className="text-right">Rejected</TableHead>
              <TableHead className="text-right">Risk then → expected once done</TableHead>
              <TableHead className="text-right">What happened: accepted</TableHead>
              <TableHead className="text-right">What happened: the others</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.actions.map((action) => (
              <TableRow key={action.action}>
                <TableCell className="font-medium">{label(ACTION_LABELS, action.action)}</TableCell>
                <TableCell className="text-right tabular-nums">{action.suggested}</TableCell>
                <TableCell className="text-right tabular-nums">{action.accepted}</TableCell>
                <TableCell className="text-right tabular-nums">{action.rejected}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {percent(action.risk_before)} → {percent(action.expected_after)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {action.accepted_outcomes ? `${percent(action.accepted_at_risk)} of ${action.accepted_outcomes}` : "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {action.other_outcomes ? `${percent(action.other_at_risk)} of ${action.other_outcomes}` : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Results({ project }: { project: Project }) {
  const results = useActionResults(project.id);
  const data = results.data;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ListChecksIcon}
        eyebrow="Effort & Sprint Risk"
        title="Suggested actions"
        description="What the product owners did with the suggested actions, and how the stories turned out against the risk the models expected once an action was done."
      />
      {results.isPending ? (
        <Skeleton className="h-48 w-full rounded-2xl" />
      ) : results.isError ? (
        <Alert variant="destructive">
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>The suggested actions could not be loaded</AlertTitle>
          <AlertDescription>{describeError(results.error)}</AlertDescription>
        </Alert>
      ) : data && data.suggested === 0 ? (
        <EmptyState
          illustration={InsightsIllustration}
          title="No suggested actions yet"
          description="Actions are suggested with predictions of medium or high risk. Accept or reject them on a prediction's page."
        />
      ) : data ? (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            <Figure title="Suggested" value={`${data.suggested}`} detail={`For ${data.stories} ${data.stories === 1 ? "story" : "stories"}`} />
            <Figure
              title="Accepted"
              value={`${data.accepted}`}
              detail={data.acceptance_rate == null ? "None decided yet" : `${percent(data.acceptance_rate)} of those decided; ${data.rejected} rejected`}
            />
            <Figure title="Not reviewed" value={`${data.not_reviewed}`} detail="Neither accepted nor rejected" />
          </dl>
          <Comparison data={data} />
          <PerAction data={data} />
        </>
      ) : null}
    </div>
  );
}

/** Measuring the recommendations: what product owners accepted, and how those stories turned out (PP2). */
export function ActionResultsView() {
  return <ProjectGate>{(project) => <Results key={project.id} project={project} />}</ProjectGate>;
}
