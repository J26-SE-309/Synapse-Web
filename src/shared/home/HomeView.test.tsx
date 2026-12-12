import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HomeView } from "./HomeView";

const mocks = vi.hoisted(() => ({
  useProject: vi.fn(),
  useSprints: vi.fn(),
  useStories: vi.fn(),
  usePlatformHealth: vi.fn(),
}));

vi.mock("@/shared/projects/ProjectProvider", () => ({ useProject: mocks.useProject }));
vi.mock("@/shared/backlog/api", () => ({
  useSprints: mocks.useSprints,
  useStories: mocks.useStories,
}));
vi.mock("@/shared/hooks/usePlatformHealth", () => ({ usePlatformHealth: mocks.usePlatformHealth }));
vi.mock("@/shared/components/PlatformStatus", () => ({ PlatformStatus: () => null }));
vi.mock("@/shared/projects/ProjectSwitcher", () => ({ ProjectSwitcher: () => null }));

beforeEach(() => {
  mocks.usePlatformHealth.mockReturnValue({ isPending: true });
  mocks.useStories.mockReset();
  mocks.useSprints.mockReset();
});

describe("HomeView", () => {
  it("explains project-summary failures and retries only failed requests", async () => {
    const user = userEvent.setup();
    const retryStories = vi.fn();
    const retrySprints = vi.fn();
    mocks.useProject.mockReturnValue({
      project: { id: "project-1", name: "Team workspace" },
      projects: { isPending: false, isError: false },
    });
    mocks.useStories.mockReturnValue({
      isPending: false,
      isError: true,
      error: new Error("Story service is unavailable."),
      refetch: retryStories,
    });
    mocks.useSprints.mockReturnValue({
      isPending: false,
      isError: false,
      error: null,
      refetch: retrySprints,
    });

    render(<HomeView />);

    expect(screen.getByText("Project summary could not be loaded")).toBeInTheDocument();
    expect(screen.getByText(/Story service is unavailable/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retryStories).toHaveBeenCalledOnce();
    expect(retrySprints).not.toHaveBeenCalled();
  });

  it("shows a recoverable error instead of an empty-project state when loading projects fails", async () => {
    const user = userEvent.setup();
    const retryProjects = vi.fn();
    mocks.useProject.mockReturnValue({
      project: undefined,
      projects: {
        isPending: false,
        isError: true,
        error: new Error("Project service is unavailable."),
        data: undefined,
        refetch: retryProjects,
      },
    });

    render(<HomeView />);

    expect(screen.getByText("Projects could not be loaded")).toBeInTheDocument();
    expect(screen.queryByText("Choose a project to get started")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retryProjects).toHaveBeenCalledOnce();
  });
});
