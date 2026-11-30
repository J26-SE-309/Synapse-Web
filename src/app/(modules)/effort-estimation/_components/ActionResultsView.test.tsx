import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProjectProvider } from "@/shared/projects/ProjectProvider";
import { accessibilityProblems } from "@/test/axe";

import example from "../../../../../contracts/effort-estimation/examples/recommendation-results.json";
import type { RecommendationResults } from "../_lib/types";
import { ActionResultsView } from "./ActionResultsView";

const PROJECT = { id: "TUTOR", key: "TUT", name: "Tutoring app", description: "", data_source: "platform", created_at: "2026-09-10T09:00:00Z" };

function renderWith(results: RecommendationResults) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
      if (url.endsWith("/api/v1/projects")) return json([PROJECT]);
      if (url.endsWith("/projects/TUTOR/recommendations")) return json(results);
      return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProjectProvider initialProjectId="TUTOR">
        <ActionResultsView />
      </ProjectProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the suggested actions page", () => {
  it("compares the stories with an accepted action with the others", async () => {
    const data = example as RecommendationResults;
    const { container } = renderWith(data);

    const comparison = (await screen.findByRole("heading", { name: "Did the accepted actions help?" })).closest("[data-slot=card]") as HTMLElement;
    const accepted = within(comparison).getByRole("row", { name: /With an accepted action/ });
    expect(accepted).toHaveTextContent(`${Math.round((data.accepted_results.at_risk ?? 0) * 100)}%`);
    expect(screen.getByRole("heading", { name: "By action" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(1 + 2 + 1 + data.actions.length);
    expect(await accessibilityProblems(container)).toEqual([]);
  });

  it("says so when nothing has been suggested yet", async () => {
    renderWith({ ...(example as RecommendationResults), suggested: 0, stories: 0, actions: [] });
    expect(await screen.findByText("No suggested actions yet")).toBeInTheDocument();
  });
});
