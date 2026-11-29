import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/shared/ui/tooltip";
import { accessibilityProblems } from "@/test/axe";

import example from "../../../../../contracts/effort-estimation/examples/prediction-detail.json";
import type { PredictionDetail, RecordedFeedback } from "../_lib/types";
import { PredictionDetailBody } from "./PredictionDetailView";

const ID = example.prediction_id;

function detail(feedback: RecordedFeedback[] = []): PredictionDetail {
  const base = example as unknown as PredictionDetail;
  return {
    ...base,
    prediction: {
      ...base.prediction,
      recommendations: [
        { action: "resolve_dependency", message: "Resolve the blocking issue first.", triggered_by: "Dependencies and blockers" },
        { action: "add_acceptance_criteria", message: "Write the acceptance criteria.", triggered_by: "Acceptance-criteria gaps" },
      ],
    },
    feedback,
  };
}

function gateway(requests: { url: string; body: Record<string, unknown> }[]) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/effort-estimation/feedback") && init?.method === "POST") {
      requests.push({ url, body: JSON.parse(init.body as string) });
      return new Response(JSON.stringify({ id: `f-${requests.length}`, recorded: true }), { status: 201 });
    }
    return new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 });
  });
}

function renderBody(data: PredictionDetail) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <PredictionDetailBody data={data} label="FastText + LightGBM" />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

const action = (name: string) => screen.getByRole("group", { name: `Your decision on: ${name}` });
// jsdom drops the space that starts the visually hidden part of the name ("Changethe decision on ..."); browsers keep it
const CHANGE_RESOLVE = /^Change ?the decision on Resolve the dependencies$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deciding on the suggested actions (FR19)", () => {
  it("accepts one action and rejects another with a reason", async () => {
    const requests: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", gateway(requests));
    const { container } = renderBody(detail());
    const user = userEvent.setup();

    expect(await accessibilityProblems(container)).toEqual([]);
    await user.click(within(action("Resolve the dependencies")).getByRole("button", { name: "Accept" }));
    await waitFor(() =>
      expect(requests.at(-1)?.body).toMatchObject({
        prediction_id: ID,
        decision: "accept",
        target: "recommendation",
        recommendation_action: "resolve_dependency",
      }),
    );
    expect(await screen.findByRole("button", { name: CHANGE_RESOLVE })).toBeInTheDocument();

    await user.click(within(action("Add acceptance criteria")).getByRole("button", { name: "Reject" }));
    await user.type(await screen.findByLabelText(/Why\?/), "The criteria are in the linked spec");
    await user.click(screen.getByRole("button", { name: "Reject action" }));
    await waitFor(() =>
      expect(requests.at(-1)?.body).toMatchObject({
        decision: "reject",
        target: "recommendation",
        recommendation_action: "add_acceptance_criteria",
        reason: "The criteria are in the linked spec",
      }),
    );
    expect(requests).toHaveLength(2);
  });

  it("keeps the estimate's decision apart from the actions' decisions", () => {
    const at = "2026-09-27T10:00:00Z";
    renderBody(
      detail([
        { id: "1", created_at: at, prediction_id: ID, decision: "adjust", target: "estimate", adjusted_story_points: 4 },
        { id: "2", created_at: at, prediction_id: ID, decision: "accept", target: "recommendation", recommendation_action: "resolve_dependency" },
      ]),
    );

    // the estimate keeps its own decision; the accepted action shows as decided, the other one is still open
    expect(screen.getByText("Adjusted to 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: CHANGE_RESOLVE })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Your decision on: Resolve the dependencies" })).toBeNull();
    expect(action("Add acceptance criteria")).toBeInTheDocument();
    expect(screen.getByText("Estimate adjusted to 4 points")).toBeInTheDocument();
    expect(screen.getByText("Resolve the dependencies: accepted")).toBeInTheDocument();
  });
});
