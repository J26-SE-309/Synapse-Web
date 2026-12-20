"use client";

import { ArrowLeftIcon, ArrowRightIcon, CheckCircle2Icon, SearchIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { describeError, gatewayFetch } from "@/shared/api/gateway";
import { PageHeader } from "@/shared/components/PageHeader";
import { PageContainer } from "@/shared/components/PageContainer";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";

import { GenerationWorkflowIndicator } from "./WorkflowComponents";

const PAGE_SIZE = 5;
const EMPTY_REQUIREMENTS: RequirementRecord[] = [];

interface RequirementRecord {
  requirement_id: string;
  project_id: string;
  title: string;
  description: string;
  priority: "low" | "medium" | "high" | "critical";
  validation_status: "draft" | "validated" | "rejected";
  created_at: string;
  updated_at: string;
}

interface RequirementProject {
  project_id: string;
  project_name: string;
}

type RequirementLoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; requirements: RequirementRecord[]; projects: RequirementProject[] };

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

export function ValidatedRequirementsView({ initialRequirementId }: { initialRequirementId?: string }) {
  const router = useRouter();
  const [loadState, setLoadState] = useState<RequirementLoadState>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [selectedRequirementId, setSelectedRequirementId] = useState(initialRequirementId ?? "");
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      gatewayFetch<RequirementRecord[]>("api/v1/story-refinement/requirements", { signal: controller.signal }),
      gatewayFetch<RequirementProject[]>("api/v1/story-refinement/requirements/projects", { signal: controller.signal }),
    ])
      .then(([requirements, projects]) => setLoadState({ status: "success", requirements, projects }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadState({ status: "error", message: describeError(error) });
      });
    return () => controller.abort();
  }, [reload]);

  const requirements = loadState.status === "success" ? loadState.requirements : EMPTY_REQUIREMENTS;
  const projects = loadState.status === "success" ? loadState.projects : [];

  const filteredRequirements = useMemo(() => {
    const query = search.trim().toLowerCase();
    return requirements.filter((requirement) => {
      const matchesSearch = !query
        || `${requirement.requirement_id} ${requirement.title} ${requirement.description}`.toLowerCase().includes(query);
      return matchesSearch && (statusFilter === "all" || requirement.validation_status === statusFilter);
    });
  }, [requirements, search, statusFilter]);

  const effectiveRequirementId = filteredRequirements.some((item) => item.requirement_id === selectedRequirementId)
    ? selectedRequirementId
    : filteredRequirements.find((item) => item.requirement_id === initialRequirementId)?.requirement_id
      ?? filteredRequirements[0]?.requirement_id
      ?? "";
  const selectedRequirement = requirements.find((item) => item.requirement_id === effectiveRequirementId);

  const pageCount = Math.max(1, Math.ceil(filteredRequirements.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRequirements = filteredRequirements.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const firstRow = filteredRequirements.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const lastRow = Math.min(currentPage * PAGE_SIZE, filteredRequirements.length);

  function updateSearch(value: string) {
    setSearch(value);
    setPage(1);
  }

  async function createRequirement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const created = await gatewayFetch<RequirementRecord>("api/v1/story-refinement/requirements", {
        method: "POST",
        body: JSON.stringify({
          project_id: formData.get("project_id"),
          title: formData.get("title"),
          description: formData.get("description"),
          priority: formData.get("priority"),
        }),
      });
      setSelectedRequirementId(created.requirement_id);
      form.reset();
      setReload((value) => value + 1);
    } catch (error) {
      setActionError(describeError(error));
    }
  }

  async function saveRequirement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRequirement) return;
    setActionError(null);
    const formData = new FormData(event.currentTarget);
    try {
      await gatewayFetch<RequirementRecord>(
        `api/v1/story-refinement/requirements/${encodeURIComponent(selectedRequirement.requirement_id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            title: formData.get("title"),
            description: formData.get("description"),
            priority: formData.get("priority"),
          }),
        },
      );
      setReload((value) => value + 1);
    } catch (error) {
      setActionError(describeError(error));
    }
  }

  async function updateValidation(validation_status: "validated" | "rejected") {
    if (!selectedRequirement) return;
    setActionError(null);
    try {
      await gatewayFetch<RequirementRecord>(
        `api/v1/story-refinement/requirements/${encodeURIComponent(selectedRequirement.requirement_id)}/validation`,
        { method: "PATCH", body: JSON.stringify({ validation_status }) },
      );
      setReload((value) => value + 1);
    } catch (error) {
      setActionError(describeError(error));
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Requirements"
        description="Review, update, and validate requirements stored in the existing Synapse database."
        actions={
          <Button asChild variant="outline">
            <Link href="/story-refinement"><ArrowLeftIcon aria-hidden /> Story refinement</Link>
          </Button>
        }
      >
        <p className="pt-1 text-xs text-muted-foreground">
          The database uses UUID requirement and project IDs. Validated requirements are ready for story refinement.
        </p>
      </PageHeader>

      <GenerationWorkflowIndicator currentStep="requirements" requirementId={effectiveRequirementId} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-success/30 bg-success-soft px-2.5 py-1.5 font-medium text-success">
          <CheckCircle2Icon aria-hidden className="size-3.5" /> Existing requirements table
        </span>
        <span className="text-muted-foreground">
          {loadState.status === "success"
            ? `${requirements.length} requirement${requirements.length === 1 ? "" : "s"} · synapse_db`
            : loadState.status === "loading" ? "Loading requirements from synapse_db" : "Database unavailable"}
        </span>
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <section aria-labelledby="create-requirement-heading" className="space-y-3 rounded-md border p-4">
            <h2 id="create-requirement-heading" className="text-sm font-semibold">Add a requirement</h2>
            {projects.length ? (
              <form className="grid gap-3 md:grid-cols-2" onSubmit={createRequirement}>
                <div className="space-y-1.5">
                  <label htmlFor="requirement-project" className="text-xs font-medium">Database project</label>
                  <select
                    id="requirement-project"
                    name="project_id"
                    required
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {projects.map((project) => (
                      <option key={project.project_id} value={project.project_id}>{project.project_name}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="requirement-priority" className="text-xs font-medium">Priority</label>
                  <select id="requirement-priority" name="priority" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="new-requirement-title" className="text-xs font-medium">Title</label>
                  <Input id="new-requirement-title" name="title" required maxLength={300} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="new-requirement-description" className="text-xs font-medium">Description</label>
                  <Textarea id="new-requirement-description" name="description" required />
                </div>
                <Button type="submit" className="md:col-span-2">Save as draft</Button>
              </form>
            ) : loadState.status === "success" ? (
              <p className="text-sm text-muted-foreground">No database projects are available for a new requirement.</p>
            ) : null}
          </section>

          {selectedRequirement?.validation_status === "draft" ? (
            <form key={selectedRequirement.requirement_id} className="space-y-3 rounded-md border p-4" onSubmit={saveRequirement}>
              <h2 className="text-sm font-semibold">Edit selected draft</h2>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="edit-requirement-title" className="text-xs font-medium">Title</label>
                  <Input id="edit-requirement-title" name="title" defaultValue={selectedRequirement.title} required maxLength={300} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="edit-requirement-priority" className="text-xs font-medium">Priority</label>
                  <select id="edit-requirement-priority" name="priority" defaultValue={selectedRequirement.priority} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <label htmlFor="edit-requirement-description" className="text-xs font-medium">Description</label>
                  <Textarea id="edit-requirement-description" name="description" defaultValue={selectedRequirement.description} required />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="outline">Save changes</Button>
                <Button type="button" onClick={() => void updateValidation("validated")}>Validate and approve</Button>
                <Button type="button" variant="outline" onClick={() => void updateValidation("rejected")}>Reject</Button>
              </div>
            </form>
          ) : null}

          {actionError ? <p role="alert" className="text-sm text-danger">{actionError}</p> : null}

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1 space-y-1.5">
              <label htmlFor="requirement-search" className="text-xs font-medium">Search requirements</label>
              <div className="relative">
                <SearchIcon aria-hidden className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="requirement-search"
                  value={search}
                  onChange={(event) => updateSearch(event.target.value)}
                  placeholder="Search by ID, title or description"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="w-full space-y-1.5 sm:w-48">
              <label htmlFor="requirement-status-filter" className="text-xs font-medium">Validation status</label>
              <select
                id="requirement-status-filter"
                value={statusFilter}
                onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="validated">Validated</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <span className="pb-2 text-xs text-muted-foreground">{filteredRequirements.length} results</span>
          </div>

          <div role="radiogroup" aria-label="Select a requirement" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleRequirements.map((requirement) => (
              <label
                key={requirement.requirement_id}
                className={`cursor-pointer rounded-md border p-3 transition-colors hover:bg-muted/30 ${effectiveRequirementId === requirement.requirement_id ? "border-primary bg-primary/5 ring-1 ring-primary/30" : ""}`}
              >
                <span className="flex items-start gap-3">
                  <input
                    type="radio"
                    name="selected-requirement"
                    value={requirement.requirement_id}
                    checked={effectiveRequirementId === requirement.requirement_id}
                    onChange={() => setSelectedRequirementId(requirement.requirement_id)}
                    aria-label={`Select ${requirement.requirement_id}: ${requirement.title}`}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-start justify-between gap-2">
                      <span className="font-mono text-xs font-semibold">{requirement.requirement_id}</span>
                      <Badge variant={requirement.validation_status === "validated" ? "secondary" : "outline"}>
                        {requirement.validation_status}
                      </Badge>
                    </span>
                    <span className="mt-1 block text-sm font-medium">{requirement.title}</span>
                    <span className="mt-1 block line-clamp-3 text-xs leading-relaxed text-muted-foreground">{requirement.description}</span>
                    <span className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>Priority {requirement.priority}</span>
                      <span>Created {formatDate(requirement.created_at)}</span>
                    </span>
                  </span>
                </span>
              </label>
            ))}
            {loadState.status === "loading" ? (
              <p className="col-span-full px-4 py-12 text-center text-sm text-muted-foreground" aria-live="polite">
                Loading requirements from synapse_db…
              </p>
            ) : null}
            {loadState.status === "error" ? (
              <div className="col-span-full flex flex-col items-center gap-3 px-4 py-10 text-center" role="alert">
                <TriangleAlertIcon aria-hidden className="size-5 text-warning" />
                <p className="text-sm text-muted-foreground">Requirements could not be loaded: {loadState.message}</p>
                <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>Try again</Button>
              </div>
            ) : null}
            {loadState.status === "success" && !visibleRequirements.length ? (
              <p className="col-span-full px-4 py-12 text-center text-sm text-muted-foreground">
                {requirements.length ? "No requirements match these filters." : "No requirements were found in the requirements table."}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Showing {firstRow}–{lastRow} of {filteredRequirements.length} requirements
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={currentPage <= 1} aria-label="Previous page">
                <ArrowLeftIcon aria-hidden /> Previous
              </Button>
              <span className="min-w-20 text-center text-xs tabular-nums text-muted-foreground">Page {currentPage} of {pageCount}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={currentPage >= pageCount} aria-label="Next page">
                Next <ArrowRightIcon aria-hidden />
              </Button>
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={selectedRequirement?.validation_status !== "validated"}
              onClick={() => router.push(`/story-refinement/ai-workflow?requirementId=${encodeURIComponent(effectiveRequirementId)}`)}
            >
              <SparklesIcon aria-hidden /> Generate User Stories
            </Button>
          </div>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
