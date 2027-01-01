
"use client";

import { useRef, useState, type FormEvent } from "react";

import {
  analyzeRequirement,
  regenerateRequirement,
  type LexicalMeaningSelection,
  type AmbiguityReference,
  type RequirementAnalysis,
  type QualityLabel,
  type MultiwordAmbiguity,
} from "../_lib/api";

import { VoiceInputButton } from "./VoiceInputButton";

const LABEL_STYLES: Record<QualityLabel, string> = {
  Good: "border-emerald-200 bg-emerald-50 text-emerald-800",
  Poor: "border-red-200 bg-red-50 text-red-800",
  "Needs Clarification": "border-amber-200 bg-amber-50 text-amber-800",
};

type TabId = "quality" | "ambiguity" | "stability";

type LexicalItem =
  RequirementAnalysis["ambiguity"]["lexical_ambiguities"][number];

type ReferenceReplacement = {
  start: number;
  end: number;
  text: string;
  original: string;
};

type Resolution = {
  kind: "reference" | "lexical";
  original: string;
  meaning: string;
};

type AutomaticMutation = {
  mutation_type: string;
  intended_effect: "preserve" | "change";
  description: string;
  modified_text: string;
  stability: {
    label: "stable" | "potentially_unstable";
    score: number;
  };
  similarity: number;
  model_label?: "stable" | "potentially_unstable";
  rule_assisted_label?: "stable" | "potentially_unstable" | null;
  model_rule_disagreement?: boolean;
};

type AutomaticStabilityReport = {
  requirement_id: string;
  original_text: string;
  model_version: string;
  threshold: number;
  mutations: AutomaticMutation[];
  total_mutations: number;
  stable_count: number;
  potentially_unstable_count: number;
};

type RegenerationComparisonResult = {
  decision: "meaning_preserved" | "meaning_changed" | "needs_review";
  meaning_preserved: boolean | null;
  explanation: string;
  changed_meaning: string[];
  added_constraints: string[];
  removed_information: string[];
  recommendation: string;
};

type RegenerationComparison = {
  originalText: string;
  modifiedText: string;
  result: RegenerationComparisonResult;
};

function describeWordingChange(
  original: string,
  modified: string
): string {
  const before = original.trim().split(/\s+/);
  const after = modified.trim().split(/\s+/);

  let start = 0;

  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start += 1;
  }

  let beforeEnd = before.length;
  let afterEnd = after.length;

  while (
    beforeEnd > start &&
    afterEnd > start &&
    before[beforeEnd - 1] === after[afterEnd - 1]
  ) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }

  const oldWords = before.slice(start, beforeEnd).join(" ");
  const newWords = after.slice(start, afterEnd).join(" ");

  if (!oldWords && !newWords) {
    return "No wording change detected";
  }

  if (!oldWords) {
    return `Added “${newWords}”`;
  }

  if (!newWords) {
    return `Removed “${oldWords}”`;
  }

  return `“${oldWords}” → “${newWords}”`;
}

function mutationName(type: string): string {
  const names: Record<string, string> = {
    modal_paraphrase: "Different wording, same intention",
    numeric_change: "Changed number or time period",
    obligation_to_permission: "Changed what is required",
    negation: "Reversed the requirement",
  };

  return names[type] ?? "Alternative wording";
}

function mutationDescription(
  type: string,
  fallback: string
): string {
  const descriptions: Record<string, string> = {
    modal_paraphrase:
      "The wording has changed, but the requirement is intended to mean the same thing.",
    numeric_change:
      "A number or time period was changed, which may change what the system must do.",
    obligation_to_permission:
      "Something that was required is now described as optional.",
    negation:
      "The sentence now says that an action should not happen.",
  };

  return descriptions[type] ?? fallback;
}

function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`;
}

function issueText(type: string, message: string): string {
  if (
    type === "missing_information" &&
    message.startsWith("Missing structural element: ")
  ) {
    const item = message
      .slice("Missing structural element: ".length)
      .replace(/\.$/, "")
      .trim();

    if (item.toLowerCase() === "requirement modal") {
      return "The requirement does not clearly state an obligation. Consider using 'shall' or 'must' where appropriate.";
    }

    if (item.toLowerCase() === "object or complement") {
      return "The sentence may be missing information needed to understand the action. Check whether the action requires an object or additional detail.";
    }
  }

  return message;
}

function issueTitle(type: string): string {
  const titles: Record<string, string> = {
    missing_information: "Possible missing structural detail",
    missing_actor: "Who performs the action?",
    missing_action: "Expected action is unclear",
    vague_terms: "Wording that may be vague",
    unmeasurable_condition: "Measurable target needed",
    missing_acceptance_details: "Unfinished requirement detail",
    quality_defect: "Possible quality concern",
  };

  return titles[type] ?? "Quality review finding";
}

/** Display a readable label for each multiword ambiguity category. */
function multiwordCategoryLabel(
  category: MultiwordAmbiguity["category"]
): string {
  switch (category) {
    case "vague_expression":
      return "Vague expression";

    case "unclear_reference":
      return "Unclear reference";

    default:
      return "Potential ambiguity";
  }
}

function qualityHeading(label: QualityLabel): string {
  if (label === "Good") {
    return "✓ This requirement looks clear";
  }

  if (label === "Needs Clarification") {
    return "⚠ This requirement needs clarification";
  }

  return "⚠ This requirement may need improvement";
}

function referenceRange(
  source: string,
  reference: AmbiguityReference
): { start: number; end: number } | null {
  const word = reference.reference;
  const position = reference.position;

  if (
    Number.isInteger(position) &&
    position >= 0 &&
    source.slice(position, position + word.length).toLowerCase() ===
      word.toLowerCase()
  ) {
    return {
      start: position,
      end: position + word.length,
    };
  }

  const matches: number[] = [];
  const lowerSource = source.toLowerCase();
  const lowerWord = word.toLowerCase();

  let offset = 0;

  while (offset < source.length) {
    const found = lowerSource.indexOf(lowerWord, offset);

    if (found === -1) break;

    const before = found === 0 ? "" : source[found - 1];
    const after = source[found + word.length] ?? "";

    if (!/[\w]/.test(before) && !/[\w]/.test(after)) {
      matches.push(found);
    }

    offset = found + Math.max(word.length, 1);
  }

  return matches.length === 1
    ? {
        start: matches[0],
        end: matches[0] + word.length,
      }
    : null;
}

function lexicalRange(
  source: string,
  item: LexicalItem
): { start: number; end: number } | null {
  const { start, end } = item.span;

  if (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end <= source.length &&
    end > start &&
    source.slice(start, end).toLowerCase() === item.term.toLowerCase()
  ) {
    return { start, end };
  }

  return null;
}

/** Apply reference choices while tracking shifted lexical offsets. */
function buildReferenceRewrite(
  source: string,
  references: AmbiguityReference[],
  referenceChoices: Record<number, string>,
  lexicalChoices: LexicalMeaningSelection[]
): {
  text: string;
  choices: LexicalMeaningSelection[];
  notes: string[];
  resolved: Resolution[];
} {
  const replacements: ReferenceReplacement[] = [];
  const notes: string[] = [];

  references.forEach((reference, index) => {
    const choice = referenceChoices[index]?.trim();

    if (!choice) return;

    const range = referenceRange(source, reference);

    if (!range) {
      notes.push(
        `Could not safely locate “${reference.reference}”. Please edit it manually.`
      );
      return;
    }

    replacements.push({
      ...range,
      text: choice,
      original: reference.reference,
    });
  });

  replacements.sort(
    (a, b) => a.start - b.start || a.end - b.end
  );

  const accepted: ReferenceReplacement[] = [];

  for (const replacement of replacements) {
    if (
      (accepted.length > 0 &&
        replacement.start < accepted[accepted.length - 1].end) ||
      lexicalChoices.some(
        (choice) =>
          replacement.start < choice.end &&
          choice.start < replacement.end
      )
    ) {
      notes.push(
        `Overlapping selection near “${replacement.original}” was skipped. Review the draft.`
      );
      continue;
    }

    accepted.push(replacement);
  }

  let output = source;

  for (const replacement of [...accepted].reverse()) {
    output =
      output.slice(0, replacement.start) +
      replacement.text +
      output.slice(replacement.end);
  }

  const choices = lexicalChoices.map((choice) => {
    const shift = accepted
      .filter((replacement) => replacement.end <= choice.start)
      .reduce(
        (total, replacement) =>
          total +
          replacement.text.length -
          (replacement.end - replacement.start),
        0
      );

    return {
      ...choice,
      start: choice.start + shift,
      end: choice.end + shift,
    };
  });

  return {
    text: output,
    choices,
    notes,
    resolved: accepted.map((replacement) => ({
      kind: "reference" as const,
      original: replacement.original,
      meaning: replacement.text,
    })),
  };
}

export function RequirementQualityAnalyzer() {
  const requestId = useRef(0);
  const comparisonRequestId = useRef(0);

  const [activeTab, setActiveTab] = useState<TabId>("quality");

  const [text, setText] = useState("");
  const [analyzedText, setAnalyzedText] = useState("");

  const [result, setResult] =
    useState<RequirementAnalysis | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [autoReport, setAutoReport] =
    useState<AutomaticStabilityReport | null>(null);

  const [autoError, setAutoError] = useState<string | null>(null);
  const [isAutoAnalyzing, setIsAutoAnalyzing] = useState(false);

  const [isRegenerating, setIsRegenerating] = useState(false);
  const [regenerationError, setRegenerationError] =
    useState<string | null>(null);

  const [referenceChoices, setReferenceChoices] =
    useState<Record<number, string>>({});

  const [lexicalChoices, setLexicalChoices] =
    useState<Record<string, string>>({});

  type ContextualSuggestion = {
    suggested_sense: string | null;
    is_ambiguous: boolean;
    reason: string;
  };

  const [lexicalSuggestions, setLexicalSuggestions] =
    useState<Record<string, ContextualSuggestion>>({});

  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionCompleted, setSuggestionCompleted] = useState(false);
  const [suggestionError, setSuggestionError] =
    useState<string | null>(null);

  const [customLexicalMeanings, setCustomLexicalMeanings] =
    useState<Record<string, string>>({});

  const [rewritten, setRewritten] = useState<string | null>(null);
  const [rewriteNotes, setRewriteNotes] = useState<string[]>([]);

  const [resolved, setResolved] = useState<Resolution[]>([]);
  const [pendingResolved, setPendingResolved] =
    useState<Resolution[]>([]);

  // Pairwise comparison between the original and regenerated requirements.
  const [regenerationComparison, setRegenerationComparison] =
    useState<RegenerationComparison | null>(null);

  const [isComparingRegeneration, setIsComparingRegeneration] =
    useState(false);

  const [comparisonError, setComparisonError] =
    useState<string | null>(null);

  async function compareRegeneratedRequirement(
    originalText: string,
    modifiedText: string
  ) {
    const original = originalText.trim();
    const modified = modifiedText.trim();

    if (!original || !modified) {
      setRegenerationComparison(null);
      setComparisonError("Both requirements must contain text.");
      return;
    }

    const currentComparison = ++comparisonRequestId.current;

    setIsComparingRegeneration(true);
    setComparisonError(null);
    setRegenerationComparison(null);

    try {
      const response = await fetch(
        "http://127.0.0.1:8001/api/v1/compare-regeneration",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            original_text: original,
            regenerated_text: modified,
          }),
        }
      );

      if (!response.ok) {
        const detail = await response.text();

        throw new Error(
          `Meaning comparison failed (${response.status}): ${detail.slice(0, 250)}`
        );
      }

      const data =
        (await response.json()) as RegenerationComparisonResult;

      const validDecisions = [
        "meaning_preserved",
        "meaning_changed",
        "needs_review",
      ];

      if (
        !data ||
        !validDecisions.includes(data.decision) ||
        !(
          typeof data.meaning_preserved === "boolean" ||
          data.meaning_preserved === null
        ) ||
        typeof data.explanation !== "string" ||
        !Array.isArray(data.changed_meaning) ||
        !Array.isArray(data.added_constraints) ||
        !Array.isArray(data.removed_information) ||
        typeof data.recommendation !== "string"
      ) {
        throw new Error(
          "The comparison service returned an invalid response. Please check the backend response schema."
        );
      }

      if (currentComparison !== comparisonRequestId.current) {
        return;
      }

      setRegenerationComparison({
        originalText: original,
        modifiedText: modified,
        result: data,
      });
    } catch (comparisonRequestError) {
      if (currentComparison !== comparisonRequestId.current) {
        return;
      }

      setComparisonError(
        comparisonRequestError instanceof Error
          ? comparisonRequestError.message
          : "Unable to compare the two requirements."
      );
    } finally {
      if (currentComparison === comparisonRequestId.current) {
        setIsComparingRegeneration(false);
      }
    }
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const requirement = text.trim();

    if (!requirement) {
      setError("Please enter a requirement before analyzing it.");
      setResult(null);
      return;
    }

    const currentRequest = ++requestId.current;

    comparisonRequestId.current += 1;
    setRegenerationComparison(null);
    setComparisonError(null);
    setIsComparingRegeneration(false);

    setIsAnalyzing(true);
    setAutoReport(null);
    setAutoError(null);
    setIsAutoAnalyzing(false);
    setError(null);

    try {
      const analysis = await analyzeRequirement({
        requirement_id: `REQ-${Date.now()}`,
        text: requirement,
      });

      if (currentRequest !== requestId.current) return;

      setResult(analysis);
      setActiveTab("quality");

      setAutoReport(null);
      setAutoError(null);
      setIsAutoAnalyzing(true);

      // Existing Task 3 automatic mutation analysis remains unchanged.
      void fetch(
        "http://127.0.0.1:8001/api/v1/stability/auto-analyze",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            requirement_id: analysis.requirement_id,
            text: requirement,
            max_mutations: 6,
          }),
        }
      )
        .then(async (response) => {
          if (!response.ok) {
            const detail = await response.text();

            throw new Error(
              `Automatic stability analysis failed (${response.status}): ${detail.slice(0, 250)}`
            );
          }

          return response.json() as Promise<AutomaticStabilityReport>;
        })
        .then((report) => {
          if (currentRequest === requestId.current) {
            setAutoReport(report);
          }
        })
        .catch(() => {
          if (currentRequest === requestId.current) {
            setAutoError(
              "We could not check the alternative versions right now."
            );
          }
        })
        .finally(() => {
          if (currentRequest === requestId.current) {
            setIsAutoAnalyzing(false);
          }
        });

      setAnalyzedText(requirement);
      setReferenceChoices({});
      setLexicalChoices({});
      setLexicalSuggestions({});
      setCustomLexicalMeanings({});
      setSuggestionError(null);
      setSuggestionCompleted(false);
      setSuggestionLoading(true);

      void fetch(
        "http://127.0.0.1:8001/api/v1/lexical/suggest",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: requirement }),
        }
      )
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(
              `Suggestion request failed (${response.status}).`
            );
          }

          return response.json() as Promise<{
            suggestions: Array<{
              term: string;
              start: number;
              end: number;
              suggested_sense: string | null;
              is_ambiguous: boolean;
              reason: string;
            }>;
          }>;
        })
        .then((data) => {
          const next: Record<string, ContextualSuggestion> = {};

          for (const suggestion of data.suggestions) {
            next[`${suggestion.start}-${suggestion.end}`] = {
              suggested_sense: suggestion.suggested_sense,
              is_ambiguous: suggestion.is_ambiguous,
              reason: suggestion.reason,
            };
          }

          if (currentRequest === requestId.current) {
            setLexicalSuggestions(next);
            setSuggestionCompleted(true);
          }
        })
        .catch((cause: unknown) => {
          if (currentRequest === requestId.current) {
            setSuggestionError(
              cause instanceof Error
                ? cause.message
                : "Could not load suggestions."
            );
          }
        })
        .finally(() => {
          if (currentRequest === requestId.current) {
            setSuggestionLoading(false);
          }
        });

      setRewritten(null);
      setRewriteNotes([]);
      setRegenerationError(null);
      setResolved(pendingResolved);
      setPendingResolved([]);
    } catch (requestError) {
      if (currentRequest === requestId.current) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to analyze the requirement."
        );
      }
    } finally {
      if (currentRequest === requestId.current) {
        setIsAnalyzing(false);
      }
    }
  }

  const references = result?.ambiguity.references ?? [];

  const allLexicalItems: LexicalItem[] =
    result?.ambiguity.lexical_ambiguities ?? [];

  const lexicalItems = allLexicalItems.filter((item) => {
    if (
      suggestionLoading ||
      suggestionError ||
      !suggestionCompleted
    ) {
      return false;
    }

    const key = `${item.span.start}-${item.span.end}`;

    return lexicalSuggestions[key]?.is_ambiguous === true;
  });

  const flaggedCount = references.filter(
    (reference) => reference.is_ambiguous
  ).length;

  const selectedReferences = Object.values(referenceChoices).filter(
    (choice) => choice.trim()
  ).length;

  const selectedLexical = lexicalItems.filter((item) => {
    const key = `${item.span.start}-${item.span.end}`;

    return (
      item.candidate_senses.some(
        (sense) => sense.sense === lexicalChoices[key]
      ) ||
      (lexicalChoices[key] === "__custom__" &&
        !!customLexicalMeanings[key]?.trim())
    );
  }).length;

  const selectedCount = selectedReferences + selectedLexical;

  async function generateRewrite() {
    if (isRegenerating) return;

    setRegenerationError(null);
    setIsRegenerating(true);
    setRewritten(null);
    setRewriteNotes([]);
    setResolved([]);

    comparisonRequestId.current += 1;
    setRegenerationComparison(null);
    setComparisonError(null);
    setIsComparingRegeneration(false);

    try {
      const selected: LexicalMeaningSelection[] =
        lexicalItems.flatMap((item) => {
          const key = `${item.span.start}-${item.span.end}`;
          const keyChoice = lexicalChoices[key];

          const sense = item.candidate_senses.find(
            (candidate) => candidate.sense === keyChoice
          );

          const definition =
            keyChoice === "__custom__"
              ? customLexicalMeanings[key]?.trim()
              : sense?.definition;

          const range = lexicalRange(analyzedText, item);

          if (!definition || !range) return [];

          return [
            {
              term: analyzedText.slice(range.start, range.end),
              ...range,
              definition,
            },
          ];
        });

      const draft = buildReferenceRewrite(
        analyzedText,
        references,
        referenceChoices,
        selected
      );

      const regenerated =
        draft.choices.length > 0
          ? (
              await regenerateRequirement({
                text: draft.text,
                lexical_choices: draft.choices,
              })
            ).regenerated_text
          : draft.text;

      setRewritten(regenerated);
      setRewriteNotes(draft.notes);

      setResolved([
        ...draft.resolved,
        ...selected.map((choice) => ({
          kind: "lexical" as const,
          original: choice.term,
          meaning: choice.definition,
        })),
      ]);

      // Compare the original and regenerated requirements.
      void compareRegeneratedRequirement(analyzedText, regenerated);
    } catch (requestError) {
      setRegenerationError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to regenerate the requirement."
      );
    } finally {
      setIsRegenerating(false);
    }
  }

  function decisionLabel(
    decision: RegenerationComparisonResult["decision"]
  ): string {
    switch (decision) {
      case "meaning_preserved":
        return "Meaning appears to be preserved";
      case "meaning_changed":
        return "Meaning has changed";
      case "needs_review":
        return "Manual review recommended";
    }
  }

  function decisionStyle(
    decision: RegenerationComparisonResult["decision"]
  ): string {
    switch (decision) {
      case "meaning_preserved":
        return "border-emerald-200 bg-emerald-50 text-emerald-800";
      case "meaning_changed":
        return "border-red-200 bg-red-50 text-red-800";
      case "needs_review":
        return "border-amber-200 bg-amber-50 text-amber-800";
    }
  }

  function renderComparisonList(
    title: string,
    items: string[]
  ) {
    if (items.length === 0) return null;

    return (
      <div className="rounded-md border border-zinc-200 p-3">
        <h4 className="text-sm font-semibold text-zinc-900">
          {title}
        </h4>

        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-zinc-700">
          {items.map((item, index) => (
            <li key={`${title}-${index}`}>{item}</li>
          ))}
        </ul>
      </div>
    );
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "quality", label: "Requirement Quality" },
    { id: "stability", label: "Meaning Stability" },
    { id: "ambiguity", label: "Ambiguity Analysis" },
  ];

  return (
    <div className="space-y-6">
      {/* REQUIREMENT INPUT */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5 shadow-sm">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="requirement-text"
              className="block text-sm font-semibold text-zinc-900"
            >
              Requirement
            </label>

            <p className="mt-1 text-sm text-zinc-500">
              Enter a software requirement to check its quality and clarity.
            </p>
          </div>

          <textarea
            id="requirement-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={5}
            disabled={isAnalyzing}
            placeholder="Example: The system shall support light devices."
            className="w-full resize-y rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:bg-zinc-100"
          />

          <VoiceInputButton
            disabled={isAnalyzing}
            onTranscription={(spokenText) => {
              setText((previous) =>
                previous.trim()
                  ? `${previous.trimEnd()} ${spokenText}`
                  : spokenText
              );
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-zinc-500">
              Check what is missing and choose the meanings you intended.
            </p>

            <button
              type="submit"
              disabled={isAnalyzing}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:bg-zinc-400"
            >
              {isAnalyzing ? "Analyzing..." : "Analyze requirement"}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {result && (
        <>
          {/* TAB NAVIGATION */}
          <div
            role="tablist"
            aria-label="Requirement analysis sections"
            className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-200 bg-white p-2 shadow-sm sm:grid-cols-3"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-4 py-3 text-sm font-semibold transition ${
                    isActive
                      ? "bg-sky-100 text-sky-900 ring-1 ring-sky-200"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: REQUIREMENT QUALITY */}
          {activeTab === "quality" && (
            <section
              id="panel-quality"
              role="tabpanel"
              aria-labelledby="tab-quality"
              className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm"
            >
              <div className="border-b border-zinc-200 pb-3">
                <h2 className="text-xl font-semibold text-zinc-900">
                  Requirement Quality
                </h2>

                <p className="mt-1 text-sm text-zinc-500">
                  Does the requirement clearly state what is expected?
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-zinc-900">
                  {qualityHeading(result.quality.label)}
                </h3>

                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`rounded-full border px-3 py-1 text-sm font-semibold ${LABEL_STYLES[result.quality.label]}`}
                  >
                    {result.quality.label}
                  </span>

                  <span className="text-sm text-zinc-700">
                    Quality score:{" "}
                    <strong>{formatScore(result.quality.score)}</strong>
                  </span>
                </div>
              </div>

              <p className="rounded-md bg-zinc-50 p-3 text-sm leading-6 text-zinc-700">
                {result.explanation}
              </p>

              {result.quality.issues.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    What needs improvement
                  </h3>

                  <ul className="mt-3 space-y-3">
                    {result.quality.issues.map((issue, index) => (
                      <li
                        key={`${issue.type}-${index}`}
                        className="rounded-md bg-zinc-50 p-3"
                      >
                        <p className="text-sm font-semibold text-zinc-900">
                          {issueTitle(issue.type)}
                        </p>

                        <p className="mt-1 text-sm leading-6 text-zinc-700">
                          {issueText(issue.type, issue.message)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.quality.issues.length === 0 && (
                <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                  No quality issues were identified by the analysis.
                </p>
              )}

              {/* MULTIWORD AMBIGUITY FINDINGS */}
              <div className="space-y-3 border-t border-zinc-200 pt-5">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-zinc-900">
                    Multiword ambiguity findings
                  </h3>

                  <p className="text-sm leading-6 text-zinc-600">
                    Review phrases that may be vague or may refer to
                    something unclear. These are potential findings and
                    should be reviewed in the context of the requirement.
                  </p>
                </div>

                {(result.quality.multiword_ambiguities ?? []).length ===
                  0 && (
                  <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                    No multiword ambiguity findings were identified.
                  </p>
                )}

                {(result.quality.multiword_ambiguities ?? []).length >
                  0 && (
                  <div className="space-y-3">
                    {result.quality.multiword_ambiguities.map(
                      (item, index) => (
                        <article
                          key={`${item.phrase}-${item.span.start}-${index}`}
                          className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/50 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-zinc-900">
                              “{item.phrase}”
                            </h4>

                            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                              {multiwordCategoryLabel(item.category)}
                            </span>
                          </div>

                          <div>
                            <p className="text-xs font-semibold text-zinc-500">
                              Why this phrase was identified
                            </p>

                            <p className="mt-1 text-sm leading-6 text-zinc-700">
                              {item.reason}
                            </p>
                          </div>

                          {item.suggestion && (
                            <div className="rounded-md border border-sky-200 bg-sky-50 p-3">
                              <p className="text-xs font-semibold text-sky-900">
                                Suggested improvement
                              </p>

                              <p className="mt-1 text-sm leading-6 text-sky-900">
                                {item.suggestion}
                              </p>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-600">
                            <span>
                              Detection method:{" "}
                              <strong className="font-semibold text-zinc-800">
                                {item.detection_method ===
                                "sbert_semantic_similarity"
                                  ? "SBERT semantic similarity"
                                  : "Linguistic pattern"}
                              </strong>
                            </span>

                            <span>
                              Semantic similarity score:{" "}
                              <strong className="font-semibold text-zinc-800">
                                {(item.confidence * 100).toFixed(2)}%
                              </strong>
                            </span>
                          </div>

                          <p className="text-xs leading-5 text-zinc-500">
                            This score is not a probability that the
                            phrase is ambiguous. Review the phrase and
                            its surrounding context before making changes.
                          </p>
                        </article>
                      )
                    )}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* TAB 3: AMBIGUITY ANALYSIS */}
          {activeTab === "ambiguity" && (
            <section
              id="panel-ambiguity"
              role="tabpanel"
              aria-labelledby="tab-ambiguity"
              className="space-y-5 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm"
            >
              <div className="border-b border-zinc-200 pb-3">
                <h2 className="text-xl font-semibold text-zinc-900">
                  Ambiguity Analysis
                </h2>

                <p className="mt-1 text-sm text-zinc-500">
                  Review unclear references and words with multiple possible
                  meanings. Select the meanings you intended.
                </p>
              </div>

              {/* UNCLEAR REFERENCES */}
              <div className="space-y-3">
                <h3 className="text-base font-semibold text-zinc-900">
                  Unclear references
                </h3>

                <div
                  className={`rounded-md border p-3 ${
                    flaggedCount
                      ? "border-amber-200 bg-amber-50"
                      : "border-emerald-200 bg-emerald-50"
                  }`}
                >
                  <p
                    className={`text-sm font-semibold ${
                      flaggedCount ? "text-amber-900" : "text-emerald-900"
                    }`}
                  >
                    {flaggedCount
                      ? `⚠ ${flaggedCount} ${
                          flaggedCount === 1
                            ? "reference may be unclear"
                            : "references may be unclear"
                        }`
                      : "✓ No unclear references were flagged"}
                  </p>

                  <p className="mt-1 text-sm text-zinc-700">
                    Having several possible meanings does not always mean
                    the sentence is unclear.
                  </p>
                </div>

                {references.length === 0 && (
                  <p className="text-sm text-zinc-600">
                    No references were found for selection.
                  </p>
                )}

                {references.map((reference, index) => {
                  const options = Array.from(
                    new Set(
                      [
                        ...(reference.best_candidate
                          ? [reference.best_candidate]
                          : []),
                        ...reference.candidate_interpretations.map(
                          (candidate) => candidate.candidate
                        ),
                      ].filter(Boolean)
                    )
                  );

                  return (
                    <div
                      key={`${reference.reference}-${reference.position}-${index}`}
                      className="rounded-lg border border-zinc-200 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-zinc-900">
                          “{reference.reference}”
                        </p>

                        {reference.is_ambiguous && (
                          <span className="text-xs font-medium text-amber-800">
                            Please review
                          </span>
                        )}
                      </div>

                      <div className="mt-3 rounded-md border border-zinc-200 bg-zinc-50 p-3">
                        <p className="text-xs font-medium text-zinc-500">
                          Most likely meaning
                        </p>

                        <p className="mt-1 text-sm font-semibold text-zinc-900">
                          {reference.best_candidate ||
                            "No clear suggestion available"}
                        </p>

                        <p className="mt-1 text-xs text-zinc-500">
                          This is only a suggestion. You can choose another
                          meaning below.
                        </p>
                      </div>

                      <p className="mt-3 text-sm font-medium text-zinc-700">
                        Choose the intended meaning
                      </p>

                      <div className="mt-2 space-y-2">
                        {options.map((option) => (
                          <label
                            key={option}
                            className="flex cursor-pointer items-start gap-2 rounded-md border border-zinc-200 p-3 text-sm text-zinc-800 hover:bg-zinc-50"
                          >
                            <input
                              type="radio"
                              name={`reference-${index}`}
                              value={option}
                              checked={referenceChoices[index] === option}
                              onChange={() => {
                                setReferenceChoices((prev) => ({
                                  ...prev,
                                  [index]: option,
                                }));
                                setRewritten(null);
                                setResolved([]);
                                setRegenerationComparison(null);
                                setComparisonError(null);
                              }}
                              className="mt-0.5"
                            />

                            <span>
                              {option}{" "}
                              {option === reference.best_candidate && (
                                <span className="ml-1 text-xs font-medium text-emerald-700">
                                  (Suggested)
                                </span>
                              )}
                            </span>
                          </label>
                        ))}
                      </div>

                      <label
                        className="mt-3 block text-sm font-medium text-zinc-700"
                        htmlFor={`custom-reference-${index}`}
                      >
                        Or enter your own meaning
                      </label>

                      <input
                        id={`custom-reference-${index}`}
                        value={
                          referenceChoices[index] &&
                          !options.includes(referenceChoices[index])
                            ? referenceChoices[index]
                            : ""
                        }
                        onChange={(event) => {
                          const value = event.target.value;

                          setReferenceChoices((prev) => {
                            const next = { ...prev };

                            if (value) {
                              next[index] = value;
                            } else {
                              delete next[index];
                            }

                            return next;
                          });

                          setRewritten(null);
                          setResolved([]);
                          setRegenerationComparison(null);
                          setComparisonError(null);
                        }}
                        placeholder="Type what this word refers to"
                        className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900"
                      />
                    </div>
                  );
                })}
              </div>

              {/* LEXICAL AMBIGUITIES */}
              <div className="space-y-3 border-t border-zinc-200 pt-5">
                <h3 className="text-base font-semibold text-zinc-900">
                  Words with more than one meaning
                </h3>

                <p className="text-sm leading-6 text-zinc-600">
                  Only words that may have more than one meaning in this
                  sentence are shown. Choose the intended meaning or enter
                  your own. Suggestions are not selected automatically.
                </p>

                {suggestionLoading && (
                  <p className="text-sm text-zinc-500">
                    Checking which words may be unclear...
                  </p>
                )}

                {suggestionError && (
                  <p role="alert" className="text-sm text-amber-700">
                    We could not check word meanings right now. Please try
                    analyzing the requirement again.
                  </p>
                )}

                {!suggestionLoading &&
                  !suggestionError &&
                  suggestionCompleted &&
                  lexicalItems.length === 0 && (
                    <p className="text-sm text-zinc-600">
                      No unclear word meanings were found.
                    </p>
                  )}

                {lexicalItems.map((item) => {
                  const key = `${item.span.start}-${item.span.end}`;

                  const suggestedId =
                    lexicalSuggestions[key]?.suggested_sense;

                  const suggested = item.candidate_senses.find(
                    (sense) => sense.sense === suggestedId
                  );

                  const choice = lexicalChoices[key] ?? "";

                  return (
                    <div
                      key={key}
                      className="space-y-3 rounded-lg border border-zinc-200 p-4"
                    >
                      <p className="font-semibold text-zinc-900">
                        “{item.term}”
                      </p>

                      {suggested && (
                        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
                          <p className="text-xs font-semibold text-emerald-800">
                            Suggested meaning (not selected)
                          </p>

                          <p className="mt-1 text-sm text-zinc-800">
                            {suggested.definition}
                          </p>
                        </div>
                      )}

                      {!suggestionLoading &&
                        Object.prototype.hasOwnProperty.call(
                          lexicalSuggestions,
                          key
                        ) &&
                        !suggested && (
                          <p className="text-xs text-zinc-500">
                            No confident contextual suggestion. Please
                            choose manually.
                          </p>
                        )}

                      <label
                        htmlFor={`lexical-${key}`}
                        className="block text-sm font-medium text-zinc-700"
                      >
                        Choose intended meaning
                      </label>

                      <select
                        id={`lexical-${key}`}
                        value={choice}
                        onChange={(event) => {
                          setLexicalChoices((prev) => ({
                            ...prev,
                            [key]: event.target.value,
                          }));

                          setRewritten(null);
                          setResolved([]);
                          setRegenerationComparison(null);
                          setComparisonError(null);
                        }}
                        className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
                      >
                        <option value="">Select a meaning...</option>
                        <option value="__skip__">
                          No clarification needed
                        </option>

                        {item.candidate_senses.map((sense) => (
                          <option key={sense.sense} value={sense.sense}>
                            {sense.definition}
                            {sense.sense === suggestedId ? " (suggested)" : ""}
                          </option>
                        ))}

                        <option value="__custom__">
                          Other — type my own meaning
                        </option>
                      </select>

                      <div>
                        <label
                          htmlFor={`custom-lexical-${key}`}
                          className="block text-sm font-medium text-zinc-700"
                        >
                          Your own meaning (if none of the options fits)
                        </label>

                        <textarea
                          id={`custom-lexical-${key}`}
                          rows={2}
                          value={customLexicalMeanings[key] ?? ""}
                          onChange={(event) => {
                            const value = event.target.value;

                            setCustomLexicalMeanings((prev) => ({
                              ...prev,
                              [key]: value,
                            }));

                            if (value.trim()) {
                              setLexicalChoices((prev) => ({
                                ...prev,
                                [key]: "__custom__",
                              }));
                            }

                            setRewritten(null);
                            setResolved([]);
                            setRegenerationComparison(null);
                            setComparisonError(null);
                          }}
                          placeholder={`Describe what “${item.term}” means in this requirement...`}
                          className="mt-1 w-full resize-y rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900"
                        />

                        {choice === "__custom__" &&
                          !customLexicalMeanings[key]?.trim() && (
                            <p className="mt-1 text-xs text-amber-700">
                              Enter your meaning to include this word in
                              regeneration.
                            </p>
                          )}
                      </div>

                      {choice && (
                        <button
                          type="button"
                          onClick={() => {
                            setLexicalChoices((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });

                            setCustomLexicalMeanings((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });

                            setRewritten(null);
                            setResolved([]);
                            setRegenerationComparison(null);
                            setComparisonError(null);
                          }}
                          className="text-sm text-zinc-500 underline underline-offset-2 hover:text-zinc-800"
                        >
                          Clear selection
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* REGENERATION */}
              <div className="border-t border-zinc-200 pt-5">
                <h3 className="text-base font-semibold text-zinc-900">
                  Regenerate using your selected meanings
                </h3>

                <p className="mt-1 text-sm leading-6 text-zinc-600">
                  Reference choices replace reference words. Selected word
                  meanings are used to create one natural requirement. Words
                  marked “No clarification needed” are skipped.
                </p>

                <button
                  type="button"
                  disabled={selectedCount === 0 || isRegenerating}
                  onClick={generateRewrite}
                  className="mt-3 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-400"
                >
                  {isRegenerating
                    ? "Regenerating..."
                    : `Regenerate requirement (${selectedCount} selected)`}
                </button>

                {regenerationError && (
                  <p role="alert" className="mt-3 text-sm text-red-700">
                    {regenerationError}
                  </p>
                )}

                {rewritten !== null && (
                  <div className="mt-4 space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                    <label
                      htmlFor="rewritten-requirement"
                      className="block text-sm font-semibold text-zinc-900"
                    >
                      Your rewritten requirement
                    </label>

                    <textarea
                      id="rewritten-requirement"
                      value={rewritten}
                      onChange={(event) => {
                        const updatedText = event.target.value;

                        setRewritten(updatedText);

                        comparisonRequestId.current += 1;
                        setRegenerationComparison(null);
                        setComparisonError(null);
                        setIsComparingRegeneration(false);
                      }}
                      rows={5}
                      className="w-full resize-y rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                    />

                    {rewriteNotes.map((note, index) => (
                      <p key={index} className="text-sm text-amber-800">
                        {note}
                      </p>
                    ))}

                    <p className="text-xs leading-5 text-zinc-600">
                      Review the grammar and accuracy. This draft may still
                      need clarification.
                    </p>

                    <p className="text-sm text-zinc-600">
                      The original-versus-regenerated meaning comparison appears
                      below in this tab.
                    </p>

                    {resolved.length > 0 && (
                      <details
                        className="rounded-md border border-zinc-200 bg-white p-3"
                        open
                      >
                        <summary className="cursor-pointer text-sm font-semibold text-zinc-900">
                          Resolved clarifications ({resolved.length})
                        </summary>

                        <ul className="mt-2 space-y-2 text-sm text-zinc-700">
                          {resolved.map((item, index) => (
                            <li key={`${item.kind}-${index}`}>
                              <span className="font-medium">
                                {item.original}
                              </span>{" "}
                              → {item.meaning}
                              <span className="ml-2 text-xs text-zinc-500">
                                (
                                {item.kind === "reference"
                                  ? "reference"
                                  : "word meaning"}
                                )
                              </span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}

                    <button
                      type="button"
                      disabled={!rewritten.trim()}
                      onClick={() => {
                        setText(rewritten);
                        setPendingResolved(resolved);
                        setResult(null);
                        setRewritten(null);

                        comparisonRequestId.current += 1;
                        setRegenerationComparison(null);
                        setComparisonError(null);
                        setIsComparingRegeneration(false);

                        window.scrollTo({
                          top: 0,
                          behavior: "smooth",
                        });
                      }}
                      className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Use this requirement and analyze again
                    </button>
                  </div>
                )}
              </div>

              {resolved.length > 0 && rewritten === null && (
                <details className="rounded-lg border border-zinc-200 bg-white p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-zinc-900">
                    Previous clarifications ({resolved.length})
                  </summary>

                  <ul className="mt-3 space-y-2 text-sm text-zinc-700">
                    {resolved.map((item, index) => (
                      <li key={index}>
                        {item.original} → {item.meaning}
                      </li>
                    ))}
                  </ul>

                  <p className="mt-2 text-xs text-zinc-500">
                    History only. A word may reappear only if the new
                    contextual check still finds plausible competing meanings.
                  </p>
                </details>
              )}

              {/* ORIGINAL VS REGENERATED REQUIREMENT COMPARISON */}
              <section className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm">
                <div className="border-b border-zinc-200 pb-3">
                  <h2 className="text-xl font-semibold text-zinc-900">
                    Original and regenerated requirement comparison
                  </h2>

                  <p className="mt-1 text-sm text-zinc-500">
                    Check whether the regenerated requirement preserves the
                    original meaning, obligations, conditions, and constraints.
                  </p>
                </div>

                {!rewritten && (
                  <div className="rounded-md border border-zinc-200 bg-zinc-50 p-4">
                    <p className="text-sm text-zinc-700">
                      No regenerated requirement is available yet. Go to the{" "}
                      <button
                        type="button"
                        onClick={() => setActiveTab("ambiguity")}
                        className="font-semibold text-sky-800 underline underline-offset-2 hover:text-sky-950"
                      >
                        Ambiguity Analysis
                      </button>{" "}
                      tab, select the intended meanings, and regenerate the
                      requirement first.
                    </p>
                  </div>
                )}

                {rewritten !== null && (
                  <>
                    <div className="space-y-2">
                      <div className="rounded-md bg-zinc-50 p-3">
                        <p className="text-xs font-semibold text-zinc-500">
                          Original requirement
                        </p>

                        <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-800">
                          {analyzedText}
                        </p>
                      </div>

                      <div className="rounded-md bg-zinc-50 p-3">
                        <p className="text-xs font-semibold text-zinc-500">
                          Current regenerated requirement
                        </p>

                        <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-800">
                          {rewritten}
                        </p>
                      </div>
                    </div>

                    {isComparingRegeneration && (
                      <p
                        role="status"
                        className="rounded-md bg-zinc-50 p-3 text-sm text-zinc-700"
                      >
                        Checking whether the meaning has changed...
                      </p>
                    )}

                    {comparisonError && (
                      <p
                        role="alert"
                        className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                      >
                        {comparisonError}
                      </p>
                    )}

                    {regenerationComparison && (
                      <div className="space-y-4">
                        <div
                          className={`rounded-md border p-4 ${decisionStyle(
                            regenerationComparison.result.decision
                          )}`}
                        >
                          <p className="text-xs font-semibold">
                            Meaning comparison result
                          </p>

                          <p className="mt-1 text-lg font-semibold">
                            {decisionLabel(
                              regenerationComparison.result.decision
                            )}
                          </p>
                        </div>

                        <div className="rounded-md border border-zinc-200 p-3">
                          <h4 className="text-sm font-semibold text-zinc-900">
                            Explanation
                          </h4>

                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700">
                            {regenerationComparison.result.explanation}
                          </p>
                        </div>

                        {renderComparisonList(
                          "Changed meaning",
                          regenerationComparison.result.changed_meaning
                        )}

                        {renderComparisonList(
                          "Added constraints",
                          regenerationComparison.result.added_constraints
                        )}

                        {renderComparisonList(
                          "Removed information",
                          regenerationComparison.result.removed_information
                        )}

                        <div className="rounded-md border border-blue-200 bg-blue-50 p-3">
                          <h4 className="text-sm font-semibold text-blue-900">
                            Recommendation
                          </h4>

                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-blue-900">
                            {regenerationComparison.result.recommendation}
                          </p>
                        </div>
                      </div>
                    )}

                    <p className="text-xs leading-5 text-zinc-500">
                      This is a semantic assessment, not a probability or a
                      guarantee that both requirements have exactly the same
                      meaning. Review important obligations, numbers,
                      conditions, and constraints before accepting the
                      regenerated requirement.
                    </p>

                    <button
                      type="button"
                      disabled={
                        !rewritten.trim() || isComparingRegeneration
                      }
                      onClick={() => {
                        void compareRegeneratedRequirement(
                          analyzedText,
                          rewritten
                        );
                      }}
                      className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isComparingRegeneration
                        ? "Comparing..."
                        : "Compare current version again"}
                    </button>
                  </>
                )}
              </section>
            </section>
          )}

          {/* TAB 2: MEANING STABILITY */}
          {activeTab === "stability" && (
            <section
              id="panel-stability"
              role="tabpanel"
              aria-labelledby="tab-stability"
              className="space-y-6"
            >
              {/* AUTOMATIC TASK 3 MUTATION ANALYSIS */}
              <section className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm">
                <div className="border-b border-zinc-200 pb-3">
                  <h2 className="text-xl font-semibold text-zinc-900">
                    Automatic meaning stability analysis
                  </h2>

                  <p className="mt-1 text-sm text-zinc-500">
                    We try a few different versions of your requirement to
                    see whether small changes in wording could affect its
                    meaning.
                  </p>
                </div>

                {isAutoAnalyzing && (
                  <p
                    role="status"
                    className="rounded-md bg-zinc-50 p-4 text-sm text-zinc-700"
                  >
                    Checking different versions of your requirement...
                  </p>
                )}

                {autoError && (
                  <p
                    role="alert"
                    className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
                  >
                    We could not check alternative versions right now.
                    Please try again.
                  </p>
                )}

                {autoReport && (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-md border border-zinc-200 p-3">
                        <p className="text-xs text-zinc-500">
                          Versions checked
                        </p>
                        <p className="mt-1 text-2xl font-semibold text-zinc-900">
                          {autoReport.total_mutations}
                        </p>
                      </div>

                      <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
                        <p className="text-xs text-emerald-800">
                          Meaning appears unchanged
                        </p>
                        <p className="mt-1 text-2xl font-semibold text-emerald-900">
                          {autoReport.stable_count}
                        </p>
                      </div>

                      <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs text-amber-800">
                          Meaning may have changed
                        </p>
                        <p className="mt-1 text-2xl font-semibold text-amber-900">
                          {autoReport.potentially_unstable_count}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-md bg-zinc-50 p-3">
                      <p className="text-xs font-semibold text-zinc-500">
                        Original requirement
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-800">
                        {autoReport.original_text}
                      </p>
                    </div>

                    {autoReport.mutations.length === 0 && (
                      <p className="rounded-md border border-zinc-200 p-4 text-sm text-zinc-700">
                        There is no suitable alternative version of this
                        requirement.
                      </p>
                    )}

                    <div className="space-y-3">
                      {autoReport.mutations.map((mutation, index) => {
                        const predictedStable =
                          mutation.stability.label === "stable";

                        const matchesIntent =
                          predictedStable ===
                          (mutation.intended_effect === "preserve");

                        return (
                          <article
                            key={`${mutation.mutation_type}-${index}`}
                            className="space-y-3 rounded-lg border border-zinc-200 p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-sm font-semibold text-zinc-900">
                                {index + 1}.{" "}
                                {mutationName(mutation.mutation_type)}
                              </h3>

                              <span
                                className={
                                  predictedStable
                                    ? "rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
                                    : "rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
                                }
                              >
                                {predictedStable
                                  ? "Meaning appears unchanged"
                                  : "Meaning may have changed"}
                              </span>
                            </div>

                            <p className="text-xs text-zinc-500">
                              {mutationDescription(
                                mutation.mutation_type,
                                mutation.description
                              )}
                            </p>

                            <p className="whitespace-pre-wrap rounded-md bg-zinc-50 p-3 text-sm text-zinc-800">
                              {mutation.modified_text}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-zinc-700">
                              <span>
                                How closely the wording matches:{" "}
                                <strong>
                                  {(mutation.similarity * 100).toFixed(2)}%
                                </strong>
                              </span>

                              <span>
                                Wording changed:{" "}
                                <strong>
                                  {describeWordingChange(
                                    autoReport.original_text,
                                    mutation.modified_text
                                  )}
                                </strong>
                              </span>
                            </div>

                            {!matchesIntent && (
                              <p className="text-sm text-amber-800">
                                The result differs from the kind of change
                                made. Please compare both sentences carefully.
                              </p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            </section>
          )}
        </>
      )}
    </div>
  );
}
