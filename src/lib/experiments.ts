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

// The state of one case of an evaluator in a run, from its result:
//   pass / fail: the result has a verdict (passed is true or false);
//   not-counted: the evaluator gave a result with no verdict, such as "unscored";
//   no-score: the session has no evaluation of this evaluator version.
export type CaseState = "pass" | "fail" | "not-counted" | "no-score";

// The words of each state, as on the Loop page.
export const CASE_STATE_LABEL: Record<CaseState, string> = { pass: "Pass", fail: "Fail", "not-counted": "Not counted", "no-score": "No score" };

export function caseState(result: { passed?: boolean | null } | null | undefined): CaseState {
  if (result == null) return "no-score";
  if (result.passed == null) return "not-counted";
  return result.passed ? "pass" : "fail";
}

// The counts of a card's squares, one count for each state. `scored` is
// passed + failed, the cases that the score counts. Each card counts its
// squares here, from Kitaru (passCounts) or from the session results of a
// Loop (loopSessionResults.ts), so its score, counts and squares agree.
export function countStates(states: CaseState[]) {
  const counts = { total: states.length, scored: 0, passed: 0, failed: 0, notCounted: 0, noScore: 0 };
  const key = { pass: "passed", fail: "failed", "not-counted": "notCounted", "no-score": "noScore" } as const;
  for (const s of states) counts[key[s]]++;
  counts.scored = counts.passed + counts.failed;
  return counts;
}

// The counts of one evaluator's cases in a run, from its list of replays
// (complete after loadRunAggregates), with the states of caseState.
// `baselinePassed` counts the recorded sessions that passed.
export function passCounts(agg: EvalAggregate) {
  const replays = agg.replays ?? [];
  return { ...countStates(replays.map((r) => caseState(r.result))), baselinePassed: replays.filter((r) => r.baseline?.passed).length };
}

// The head of a result card: the evaluator name, with the result name and
// the version below it. With no evaluator name, the result name.
export function cardHeading(agg: EvalAggregate): { title: string; sub: string } {
  if (!agg.evaluator_name) return { title: agg.name, sub: "Evaluator" };
  return { title: agg.evaluator_name, sub: `${agg.name} · v${agg.evaluator_version ?? "?"}` };
}

// The score of a card: the passed cases over the cases with a verdict.
// With no verdict, "0/0" and no percentage.
export function scoreText({ passed, scored }: { passed: number; scored: number }): { value: string; detail: string } {
  return { value: `${passed}/${scored}`, detail: scored ? `${Math.round((passed / scored) * 100)}% passed` : "No scored sessions" };
}

// The result cards in alphabetical order of evaluator name (the result name
// when there is none), then of result name, then by version.
export function sortCards(aggregates: EvalAggregate[]): EvalAggregate[] {
  return [...aggregates].sort(
    (a, b) => (a.evaluator_name ?? a.name).localeCompare(b.evaluator_name ?? b.name) || a.name.localeCompare(b.name) || (a.evaluator_version ?? 0) - (b.evaluator_version ?? 0),
  );
}

// True when the run has scores for the recorded sessions, which the
// "Baseline" row shows. A Run that a Loop starts has none.
export function hasBaseline(agg: EvalAggregate): boolean {
  return (agg.baseline?.count ?? 0) > 0 || (agg.replays ?? []).some((r) => r.baseline != null);
}

// The comparison with the recorded sessions, over the same cases on both
// sides: the cases that this run scored (pass or fail) and whose recorded
// session has a verdict. Counting the Baseline over all cases and this run
// over its scored cases gave "30% → 50%, -10 pts". `points` is null with no
// such case.
export function baselineComparison(agg: EvalAggregate): { compared: number; baselinePassed: number; resultPassed: number; points: number | null } {
  const same = (agg.replays ?? []).filter((r) => r.result?.passed != null && r.baseline?.passed != null);
  const compared = same.length;
  const baselinePassed = same.filter((r) => r.baseline!.passed).length;
  const resultPassed = same.filter((r) => r.result!.passed).length;
  return { compared, baselinePassed, resultPassed, points: compared ? Math.round(((resultPassed - baselinePassed) / compared) * 100) : null };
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
