"use client";

import { TriangleAlertIcon } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";

import { describeError } from "@/shared/api/gateway";
import type { Project } from "@/shared/projects/api";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, type ChartConfig } from "@/shared/ui/chart";
import { Skeleton } from "@/shared/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/table";

import { useCalibration } from "../_lib/api";
import { number, percent, points } from "../_lib/format";
import type { CalibrationReport, ReliabilityBin } from "../_lib/types";

const chartConfig = {
  models: { label: "The models' risk", color: "var(--chart-4)" },
  team: { label: "With the team's calibration", color: "var(--chart-1)" },
} satisfies ChartConfig;

const STATUS: Record<CalibrationReport["status"], { label: string; variant: "secondary" | "default" | "outline" }> = {
  learning: { label: "Learning", variant: "secondary" },
  active: { label: "In use", variant: "default" },
  "not helping": { label: "Not in use", variant: "outline" },
};

function explanation(report: CalibrationReport): string {
  if (report.status === "learning") {
    return `${report.outcomes} of the ${report.min_outcomes} outcomes it needs so far. Until then this team gets the models' own risk.`;
  }
  if (report.status === "active") {
    return `The risk shown for this team is adjusted with what its ${report.outcomes} outcomes taught: it predicted the newest of them better than the models alone.`;
  }
  return `Adjusting the risk with this team's ${report.outcomes} outcomes did not predict the newest of them better, so the team gets the models' own risk.`;
}

function Figure({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="space-y-1 rounded-xl bg-muted/50 p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {detail ? <dd className="text-xs text-muted-foreground">{detail}</dd> : null}
    </div>
  );
}

const range = (bin: ReliabilityBin) => `${percent(bin.low)}–${percent(bin.high)}`;
const said = (bin?: ReliabilityBin) => (bin ? `${bin.count}: ${percent(bin.predicted)} said, ${percent(bin.observed)} happened` : "—");

/** The newest outcomes, before and after: how far each risk band's prediction was from what happened. */
function NewestReliability({ newest }: { newest: NonNullable<CalibrationReport["newest"]> }) {
  const key = (bin: ReliabilityBin) => `${bin.low}`;
  const team = new Map(newest.team.map((bin) => [key(bin), bin]));
  const models = new Map(newest.models.map((bin) => [key(bin), bin]));
  const ranges = [...new Map([...newest.models, ...newest.team].map((bin) => [key(bin), bin])).values()].sort((a, b) => a.low - b.low);
  return (
    <div className="space-y-3">
      <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full" aria-hidden>
        <LineChart margin={{ left: -12, right: 12, top: 8 }} accessibilityLayer={false}>
          <CartesianGrid />
          <XAxis type="number" dataKey="predicted" domain={[0, 1]} tickFormatter={(value: number) => percent(value)} tickLine={false} axisLine={false} />
          <YAxis type="number" domain={[0, 1]} tickFormatter={(value: number) => percent(value)} tickLine={false} axisLine={false} width={48} />
          <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
          <ChartLegend content={<ChartLegendContent />} />
          {/* each line its own key, so the legend can name it: the risk said (x) against what happened (y) */}
          <Line
            data={newest.models.map((bin) => ({ predicted: bin.predicted, models: bin.observed }))}
            dataKey="models"
            stroke="var(--color-models)"
            strokeWidth={2}
            isAnimationActive={false}
          />
          <Line
            data={newest.team.map((bin) => ({ predicted: bin.predicted, team: bin.observed }))}
            dataKey="team"
            stroke="var(--color-team)"
            strokeWidth={2.5}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      <p className="text-xs text-muted-foreground">
        The closer a line is to the dashed one, the better the risk matched what happened. The table has the same numbers.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Risk band</TableHead>
            <TableHead>The models: stories, risk said, what happened</TableHead>
            <TableHead>With the team&apos;s calibration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ranges.map((bin) => (
            <TableRow key={key(bin)}>
              <TableCell className="tabular-nums">{range(bin)}</TableCell>
              <TableCell className="tabular-nums">{said(models.get(key(bin)))}</TableCell>
              <TableCell className="tabular-nums">{said(team.get(key(bin)))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Learning from outcomes (PP2): how well the risk matched what happened to this team's stories, and whether its own
 * calibration, learned from those outcomes, is in use; with how the effort estimates fared.
 */
export function OutcomeLearning({ project }: { project: Project }) {
  const calibration = useCalibration(project.id);

  if (calibration.isPending) return <Skeleton className="h-64 rounded-2xl" />;
  if (calibration.isError) {
    return (
      <Alert variant="destructive">
        <TriangleAlertIcon aria-hidden />
        <AlertTitle>What the outcomes taught could not be loaded</AlertTitle>
        <AlertDescription>{describeError(calibration.error)}</AlertDescription>
      </Alert>
    );
  }

  const report = calibration.data;
  const status = STATUS[report.status];
  const effort = report.effort;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Learning from this team&apos;s outcomes</h3>
        </CardTitle>
        <CardDescription>{explanation(report)}</CardDescription>
        <CardAction>
          <Badge variant={status.variant}>{status.label}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-6">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Figure label="Outcomes known" value={`${report.outcomes}`} detail={`${report.min_outcomes} are needed before adjusting`} />
          <Figure
            label="At risk in reality"
            value={report.observed_rate == null ? "—" : percent(report.observed_rate)}
            detail={report.mean_model_probability == null ? undefined : `The models expected ${percent(report.mean_model_probability)}`}
          />
          <Figure
            label="Calibration error, newest outcomes"
            value={report.check ? `${number(report.check.ece_models, 3)} → ${number(report.check.ece_team, 3)}` : "—"}
            detail={report.check ? `Over the newest ${report.check.outcomes}; lower is better` : "Known once enough outcomes are in"}
          />
        </dl>

        {report.newest ? <NewestReliability newest={report.newest} /> : null}

        <p className="text-sm text-muted-foreground">
          {effort.outcomes === 0
            ? "The effort estimates are compared with the real points once stories close with them."
            : `Effort: off by ${points(effort.mae)} points on average over ${effort.outcomes} stories; ${percent(effort.interval_coverage)} of the real points fell in the likely range (it aims for 80%).`}
        </p>
        <p className="text-xs text-muted-foreground">
          An outcome is what the platform saw when the story&apos;s sprint closed: it spilled over, its points changed during the
          sprint, or it was reopened.
        </p>
      </CardContent>
    </Card>
  );
}
