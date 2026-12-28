"use client";

import { ArrowLeftIcon, LoaderCircleIcon, SaveIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { describeError, gatewayFetch } from "@/shared/api/gateway";
import { PageContainer } from "@/shared/components/PageContainer";
import { PageHeader } from "@/shared/components/PageHeader";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";

interface RequirementProject {
  project_id: string;
  project_name: string;
}

interface RequirementRecord {
  requirement_id: string;
}

export function NewRequirementView() {
  const router = useRouter();
  const [projects, setProjects] = useState<RequirementProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void gatewayFetch<RequirementProject[]>("api/v1/story-refinement/requirements/projects", { signal: controller.signal })
      .then(setProjects)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(describeError(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function createRequirement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const formData = new FormData(event.currentTarget);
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
      router.push(`/story-refinement/requirements?requirementId=${encodeURIComponent(created.requirement_id)}`);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Add a requirement"
        description="Create a draft requirement in a Story Refinement database project."
        actions={
          <Button asChild variant="outline">
            <Link href="/story-refinement/requirements"><ArrowLeftIcon aria-hidden /> Requirements</Link>
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Requirement details</CardTitle>
          <CardDescription>New requirements are saved as drafts and can be edited and validated from the requirements list.</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <p role="alert" className="mb-4 flex items-center gap-2 text-sm text-danger">
              <TriangleAlertIcon aria-hidden className="size-4 shrink-0" /> {error}
            </p>
          ) : null}
          {loading ? <p role="status" className="text-sm text-muted-foreground">Loading database projects…</p> : null}
          {!loading && !error && !projects.length ? (
            <p className="text-sm text-muted-foreground">No database projects are available for a new requirement.</p>
          ) : null}
          {projects.length ? (
            <form className="grid gap-4 md:grid-cols-2" onSubmit={(event) => void createRequirement(event)}>
              <div className="space-y-1.5">
                <label htmlFor="requirement-project" className="text-sm font-medium">Database project</label>
                <select
                  id="requirement-project"
                  name="project_id"
                  required
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  disabled={busy}
                >
                  {projects.map((project) => (
                    <option key={project.project_id} value={project.project_id}>{project.project_name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="requirement-priority" className="text-sm font-medium">Priority</label>
                <select
                  id="requirement-priority"
                  name="priority"
                  defaultValue="medium"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  disabled={busy}
                >
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="new-requirement-title" className="text-sm font-medium">Title</label>
                <Input id="new-requirement-title" name="title" required maxLength={300} disabled={busy} />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="new-requirement-description" className="text-sm font-medium">Description</label>
                <Textarea id="new-requirement-description" name="description" required disabled={busy} />
              </div>
              <div className="flex justify-end md:col-span-2">
                <Button type="submit" disabled={busy}>
                  {busy ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
                  {busy ? "Saving draft…" : "Save as draft"}
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
