"use client";

import { ArrowLeftIcon, ArrowRightIcon, CheckCircle2Icon, ListFilterIcon, SearchIcon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { PageHeader } from "@/shared/components/PageHeader";
import { PageContainer } from "@/shared/components/PageContainer";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";

import { MOCK_REQUIREMENTS } from "../_lib/mock-service";
import type { ValidatedRequirement } from "../_lib/types";
import { GenerationWorkflowIndicator } from "./WorkflowComponents";

const PAGE_SIZE = 5;
type StatusFilter = "all" | ValidatedRequirement["validationStatus"];
type QualityFilter = "all" | "high" | "moderate" | "low";

function matchesQuality(score: number | undefined, filter: QualityFilter): boolean {
  if (score === undefined) return filter === "all";
  if (filter === "high") return score >= 0.9;
  if (filter === "moderate") return score >= 0.8 && score < 0.9;
  if (filter === "low") return score < 0.8;
  return true;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

export function ValidatedRequirementsView({ initialRequirementId }: { initialRequirementId?: string }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [quality, setQuality] = useState<QualityFilter>("all");
  const [page, setPage] = useState(1);
  const [selectedRequirementId, setSelectedRequirementId] = useState(
    MOCK_REQUIREMENTS.find((item) => item.id === initialRequirementId)?.id ?? MOCK_REQUIREMENTS[0]?.id ?? "",
  );

  const filteredRequirements = useMemo(() => {
    const query = search.trim().toLowerCase();
    return MOCK_REQUIREMENTS.filter((requirement) => {
      const matchesSearch = !query || `${requirement.id} ${requirement.text}`.toLowerCase().includes(query);
      const matchesStatus = status === "all" || requirement.validationStatus === status;
      return matchesSearch && matchesStatus && matchesQuality(requirement.qualityScore, quality);
    });
  }, [search, status, quality]);

  const pageCount = Math.max(1, Math.ceil(filteredRequirements.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRequirements = filteredRequirements.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const firstRow = filteredRequirements.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const lastRow = Math.min(currentPage * PAGE_SIZE, filteredRequirements.length);

  function updateFilters(update: () => void) {
    update();
    setPage(1);
  }

  return (
    <PageContainer>
      <PageHeader
        title="Validated requirements"
        description="Requirements already reviewed by Component 1, ready to continue into user story refinement."
        actions={
          <Button asChild variant="outline">
            <Link href="/story-refinement"><ArrowLeftIcon aria-hidden /> Story refinement</Link>
          </Button>
        }
      >
        <p className="pt-1 text-xs text-muted-foreground">Component 1 owns requirement quality and ambiguity analysis. This page displays its validation results without repeating that analysis.</p>
      </PageHeader>

      <GenerationWorkflowIndicator currentStep="requirements" requirementId={selectedRequirementId} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-success/30 bg-success-soft px-2.5 py-1.5 font-medium text-success">
          <CheckCircle2Icon aria-hidden className="size-3.5" /> Component 1 validated
        </span>
        <span className="text-muted-foreground">{MOCK_REQUIREMENTS.length} sample requirements · Mock research data</span>
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/20 bg-primary/5 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Selected requirement</p>
              <p className="truncate text-sm font-semibold">
                {MOCK_REQUIREMENTS.find((item) => item.id === selectedRequirementId)?.title ?? "Choose a requirement"}
              </p>
            </div>
            <Button
              type="button"
              onClick={() => router.push(`/story-refinement/candidates?requirementId=${encodeURIComponent(selectedRequirementId)}`)}
              disabled={!selectedRequirementId}
            >
              <SparklesIcon aria-hidden /> Generate User Stories
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1 space-y-1.5">
              <label htmlFor="requirement-search" className="text-xs font-medium">Search requirements</label>
              <div className="relative">
                <SearchIcon aria-hidden className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="requirement-search"
                  value={search}
                  onChange={(event) => updateFilters(() => setSearch(event.target.value))}
                  placeholder="Search by ID or requirement text"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="w-full space-y-1.5 sm:w-52">
              <label htmlFor="status-filter" className="text-xs font-medium">Validation status</label>
              <select
                id="status-filter"
                value={status}
                onChange={(event) => updateFilters(() => setStatus(event.target.value as StatusFilter))}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">All statuses</option>
                <option value="Validated">Validated</option>
                <option value="Validated with notes">Validated with notes</option>
              </select>
            </div>
            <div className="w-full space-y-1.5 sm:w-48">
              <label htmlFor="quality-filter" className="text-xs font-medium">Quality score</label>
              <select
                id="quality-filter"
                value={quality}
                onChange={(event) => updateFilters(() => setQuality(event.target.value as QualityFilter))}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">All scores</option>
                <option value="high">High · 90% and above</option>
                <option value="moderate">Moderate · 80–89%</option>
                <option value="low">Below 80%</option>
              </select>
            </div>
            <span className="inline-flex items-center gap-1.5 pb-2 text-xs text-muted-foreground">
              <ListFilterIcon aria-hidden className="size-3.5" /> {filteredRequirements.length} results
            </span>
          </div>

          <div role="radiogroup" aria-label="Select a requirement" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visibleRequirements.map((requirement) => (
                  <label
                    key={requirement.id}
                    className={`cursor-pointer rounded-md border p-3 transition-colors hover:bg-muted/30 ${selectedRequirementId === requirement.id ? "border-primary bg-primary/5 ring-1 ring-primary/30" : ""}`}
                  >
                    <span className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="selected-requirement"
                        value={requirement.id}
                        checked={selectedRequirementId === requirement.id}
                        onChange={() => setSelectedRequirementId(requirement.id)}
                        aria-label={`Select ${requirement.id}: ${requirement.title}`}
                        className="mt-1 size-4 accent-primary"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold">{requirement.id}</span>
                          <Badge variant={requirement.validationStatus === "Validated" ? "secondary" : "outline"}>{requirement.validationStatus}</Badge>
                        </span>
                        <span className="mt-1 block text-sm font-medium">{requirement.title}</span>
                        <span className="mt-1 block line-clamp-2 text-xs leading-relaxed text-muted-foreground">{requirement.text}</span>
                        <span className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>Quality {requirement.qualityScore === undefined ? "not supplied" : `${Math.round(requirement.qualityScore * 100)}%`}</span>
                          <span>{formatDate(requirement.validatedAt)}</span>
                        </span>
                      </span>
                    </span>
                  </label>
                ))}
                {!visibleRequirements.length ? (
                  <p className="col-span-full px-4 py-12 text-center text-sm text-muted-foreground">No validated requirements match these filters.</p>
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
        </CardContent>
      </Card>
    </PageContainer>
  );
}