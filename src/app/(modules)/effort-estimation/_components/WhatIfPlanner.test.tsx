import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Project } from "@/shared/projects/api";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { accessibilityProblems } from "@/test/axe";
import { ACTIVE, story } from "@/test/backlog-fixtures";

import requestSchema from "../../../../../contracts/effort-estimation/whatif-request.schema.json";
import type { PlanChange, PlannedStory, SprintRisk, StoryInput, WhatIfRequest } from "../_lib/types";
import { WhatIfPlanner } from "./WhatIfPlanner";

const PROJECT: Project = {
  id: "TUTOR",
  key: "TUT",
  name: "Tutoring app",
  description: "",
  data_source: "platform",
  created_at: "2026-09-10T09:00:00Z",
};
const SPRINT_STORIES = [story("TUTOR-1", { title: "Book a session", story_points: 5 }), story("TUTOR-2", { title: "Cancel a session" })];
const BACKLOG = [...SPRINT_STORIES, story("TUTOR-7", { title: "Rate a tutor", sprint_id: null }), story("TUTOR-8", { status: "done", sprint_id: null })];

function planned(entry: StoryInput, change: PlannedStory["change"] = "kept"): PlannedStory {
  const points = entry.story_points ?? 3;
  return {
    story_id: entry.story_id,
    change,
    predicted_story_points: points,
    prediction_interval: { lower: points / 2, upper: points * 2 },
    effort_category: "medium",
    spillover_probability: 0.6,
    sprint_risk_level: "high",
  };
}

function sprint(overcommit: number, count: number): SprintRisk {
  const level = overcommit >= 0.6 ? "high" : overcommit >= 0.3 ? "medium" : "low";
  return {
    stories: count,
    runs: 10000,
    committed_points: { p10: 6, p50: 8, p90: 11 },
    capacity_points: { p10: 25, p50: 30, p90: 35 },
    overcommit_probability: overcommit,
    sprint_risk_level: level,
    expected_overflow_points: overcommit * 4,
    overflow_if_over_p50: 2,
    expected_stories_at_risk: count * 0.6,
    stories_at_risk_p90: count,
    recommendations: [],
  };
}

/** The service, roughly: each story taken out lowers the chance of over-committing by 20 points. */
function gateway(requests: WhatIfRequest[]) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    if (url.endsWith("/projects/TUTOR/stories")) return json(BACKLOG);
    if (url.endsWith("/effort-estimation/whatif") && init?.method === "POST") {
      const request = JSON.parse(init.body as string) as WhatIfRequest;
      requests.push(request);
      const out = new Set(request.changes.flatMap((change: PlanChange) => (change.kind === "remove" ? [change.story_id] : [])));
      const added = request.changes.flatMap((change: PlanChange) => (change.kind === "add" ? [change.story] : []));
      const after = [...request.stories.filter((entry) => !out.has(entry.story_id)).map((entry) => planned(entry)), ...added.map((entry) => planned(entry, "added"))];
      return json({
        configuration_id: "fasttext-lightgbm",
        selection_mode: "auto",
        selection_reason: "pooled winner",
        before: { stories: request.stories.map((entry) => planned(entry)), sprint: sprint(0.5, request.stories.length) },
        after: { stories: after, sprint: sprint(0.5 - 0.2 * out.size, after.length) },
        removed: [...out],
      });
    }
    return json({ detail: "Not Found" }, 404);
  });
}

function renderPlanner() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <WhatIfPlanner project={PROJECT} sprint={ACTIVE} stories={SPRINT_STORIES} pinnedConfiguration={null} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what-if sprint planning (FR16)", () => {
  it("tries taking a story out, takes it back, and adds one from the backlog", async () => {
    const requests: WhatIfRequest[] = [];
    vi.stubGlobal("fetch", gateway(requests));
    const { container } = renderPlanner();
    const user = userEvent.setup();

    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].changes).toEqual([]);
    expect(await screen.findByText("Committed points (typical)")).toBeInTheDocument();
    expect(await accessibilityProblems(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Take out Book a session" }));
    await waitFor(() => expect(requests.at(-1)?.changes).toEqual([{ kind: "remove", story_id: "TUTOR-1" }]));
    expect(await screen.findByText("Taken out")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/with the changes 30%/)).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Undo the change to Book a session" }));
    await waitFor(() => expect(requests.at(-1)?.changes).toEqual([]));

    // only open stories outside the sprint can be added
    const picker = screen.getByLabelText("Add a story from the backlog");
    expect([...picker.querySelectorAll("option")].map((option) => option.value)).toEqual(["", "TUTOR-7"]);
    await user.selectOptions(picker, "TUTOR-7");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(requests.at(-1)?.changes).toMatchObject([{ kind: "add", story: { story_id: "TUTOR-7", title: "Rate a tutor" } }]));
    // the sprint is running, so the story counts as added after its start
    expect(requests.at(-1)?.changes[0]).toMatchObject({ story: { added_mid_sprint: true } });
    expect(await screen.findByText("Added")).toBeInTheDocument();
  });

  it("sends only fields the service knows (contracts/effort-estimation/whatif-request.schema.json)", async () => {
    const requests: WhatIfRequest[] = [];
    vi.stubGlobal("fetch", gateway(requests));
    renderPlanner();
    await waitFor(() => expect(requests).toHaveLength(1));
    for (const key of Object.keys(requests[0])) expect(Object.keys(requestSchema.properties)).toContain(key);
  });
});
