import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Project } from "@/shared/projects/api";
import { accessibilityProblems } from "@/test/axe";

import example from "../../../../../contracts/effort-estimation/examples/calibration-report.json";
import type { CalibrationReport } from "../_lib/types";
import { OutcomeLearning } from "./OutcomeLearning";

const PROJECT: Project = { id: "TUTOR", key: "TUT", name: "Tutoring app", description: "", data_source: "platform", created_at: "2026-09-10T09:00:00Z" };

function renderWith(report: CalibrationReport) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/projects/TUTOR/calibration")
        ? new Response(JSON.stringify(report), { status: 200 })
        : new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 }),
    ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OutcomeLearning project={PROJECT} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("learning from outcomes", () => {
  it("shows a team's calibration in use, with the newest outcomes before and after", async () => {
    const report = example as CalibrationReport;
    const { container } = renderWith(report);

    expect(await screen.findByText("In use")).toBeInTheDocument();
    expect(screen.getByText(`${report.outcomes}`)).toBeInTheDocument();
    expect(screen.getByText(/Calibration error, newest outcomes/)).toBeInTheDocument();
    // the chart is hidden from screen readers; the table has the same numbers
    expect(screen.getAllByRole("row").length).toBeGreaterThan(1);
    expect(screen.getByText(/of the real points fell in the likely range/)).toBeInTheDocument();
    expect(await accessibilityProblems(container)).toEqual([]);
  });

  it("says how many outcomes it still needs while it is learning", async () => {
    renderWith({ ...(example as CalibrationReport), status: "learning", outcomes: 12, check: null, newest: null, calibration: null, curve: [] });

    expect(await screen.findByText("Learning")).toBeInTheDocument();
    expect(screen.getByText(/12 of the 30 outcomes it needs so far/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
