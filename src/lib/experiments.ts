// Helpers for reading experiment overrides and results.
import type { EvalAggregate, Experiment } from "../api/client";

const OVERRIDE_LABELS: Record<string, string> = {
  system_prompt: "System prompt",
  prompt: "Input prompt",
  model: "Model",
  model_params: "Model params",
};

// The parts of the agent this experiment changes (non-empty override fields).
export function changedFields(override: Experiment["override"] | null | undefined) {
  const o = (override ?? {}) as Record<string, unknown>;
  return Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && !(typeof v === "object" && Object.keys(v as object).length === 0))
    .map(([key, value]) => ({ key, label: OVERRIDE_LABELS[key] ?? key, value }));
}

// The counts of one evaluator's cases in a run, from its list of replays
// (complete after loadRunAggregates). Each case is in one state:
//   passed / failed: the result has a verdict (passed is true or false);
//   notCounted: the evaluator gave a result with no verdict, such as "unscored";
//   noScore: the session has no evaluation of this evaluator version.
// `scored` is passed + failed, the cases that the score counts.
// `baselinePassed` counts the recorded sessions that passed.
export function passCounts(agg: EvalAggregate) {
  const replays = agg.replays ?? [];
  const counts = { total: replays.length, scored: 0, passed: 0, failed: 0, notCounted: 0, noScore: 0, baselinePassed: 0 };
  for (const r of replays) {
    if (r.result == null) counts.noScore++;
    else if (r.result.passed == null) counts.notCounted++;
    else if (r.result.passed) counts.passed++;
    else counts.failed++;
    if (r.baseline?.passed) counts.baselinePassed++;
  }
  counts.scored = counts.passed + counts.failed;
  return counts;
}

// True when the run has scores for the recorded sessions, which the
// "Baseline" row shows. A Run that a Loop starts has none.
export function hasBaseline(agg: EvalAggregate): boolean {
  return (agg.baseline?.count ?? 0) > 0 || (agg.replays ?? []).some((r) => r.baseline != null);
}

// What a result card says in the place of the comparison when the run has no
// scores for the recorded sessions. Null when it has them.
export function baselineNote(agg: EvalAggregate): string | null {
  return hasBaseline(agg) ? null : "The recorded sessions have no score in this run, so there is no baseline to compare with.";
}

// "refund-10 run 1" → "refund-10": the case name without the run suffix.
export function caseName(sessionName: string | null | undefined) {
  return (sessionName ?? "").replace(/\s+run\s+\d+$/i, "");
}

// Human words for Kitaru's tool policy types.
export function toolPolicyLabel(type: string | undefined) {
  if (type === "passthrough") return "Calls the real tool";
  if (type === "history") return "Returns the recorded result";
  if (type === "static") return "Returns a fixed result";
  return type ?? "—";
}
