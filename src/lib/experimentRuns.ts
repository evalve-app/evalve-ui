// What the Experiments tab shows of a run: one line for each run, with its
// result and the count of each evaluator. An experiment of a Loop takes the
// numbers of the Loop (loopSessionResults.ts); an experiment with no Loop
// counts the results that Kitaru gives, here.
import { RUN_REPLAY_LIMIT, type EvalAggregate } from "../api/client";
import { baselineComparison, caseState, countStates, hasBaseline, passCounts, sortCards, type CaseState } from "./experiments";
import { evaluatorKey } from "./runAggregates";

export type StateCounts = ReturnType<typeof countStates>;

// One evaluator in a run line: its counts, with the states of a card
// (experiments.ts), so the line and the card agree. `baselinePoints` is the
// change from the recorded sessions, for a run that scored them (dormant: a
// Loop never scores them).
export type EvaluatorLine = { key: string; name: string; counts: StateCounts; baselinePoints: number | null };

// One run line. `text`: "2 of 3 sessions passed", "Incomplete", or "No
// scored sessions". `notes`: "7 not counted" and the like, each one only when
// its count is above 0. `empty`: a line of Kitaru with no result at all (no
// evaluator wrote one); a line of the Loop is never empty, its summary says
// why.
export type RunLine = { text: string; detail: string | null; notes: string[]; confirmation: boolean; evaluators: EvaluatorLine[]; empty?: boolean };

// How many evaluators the failures text names before "+N more".
const NAMED = 3;

export const NO_SCORED_SESSIONS = "No scored sessions";

export const sessionCount = (count: number) => `${count} ${count === 1 ? "session" : "sessions"}`;

// "2 sessions have no score", in the words of an incomplete run of the Loop
// page (runResultText in loopExperiments.ts).
export const noScoreText = (count: number) => `${sessionCount(count)} ${count === 1 ? "has" : "have"} no score`;

// The evaluators of a run in the order of the cards, each one with the counts
// of its states. `stateOf` gives the states of one evaluator's cases.
export function evaluatorLines(aggregates: EvalAggregate[], stateOf: (agg: EvalAggregate) => CaseState[]): EvaluatorLine[] {
  return sortCards(aggregates).map((agg) => ({ key: evaluatorKey(agg), name: agg.evaluator_name ?? agg.name, counts: countStates(stateOf(agg)), baselinePoints: null }));
}

// The result of each session of a run with no Loop, over all its evaluators,
// by the rule of the Loop: a session that an evaluator wrote no result for has
// no score, also next to a pass or a fail ("a missing result is not an N/A",
// loop_rules.py). Else a fail when one verdict is a fail, else a pass when one
// verdict is a pass, else not counted: each result had no verdict.
export function combinedResults(aggregates: EvalAggregate[]): { passed: number; failed: number; notCounted: number; noScore: number } {
  const bySession = new Map<string, CaseState[]>();
  for (const agg of aggregates) for (const r of agg.replays ?? []) bySession.set(r.replay_id, [...(bySession.get(r.replay_id) ?? []), caseState(r.result)]);
  const out = { passed: 0, failed: 0, notCounted: 0, noScore: 0 };
  for (const states of bySession.values()) {
    if (states.includes("no-score")) out.noScore++;
    else if (states.includes("fail")) out.failed++;
    else if (states.includes("pass")) out.passed++;
    else out.notCounted++;
  }
  return out;
}

// The notes of a run line: "7 not counted", "1 no score", each one only above 0.
export function countNotes({ notCounted, noScore }: { notCounted: number; noScore: number }): string[] {
  return [...(notCounted ? [`${notCounted} not counted`] : []), ...(noScore ? [`${noScore} no score`] : [])];
}

// The line of a run of an experiment with no Loop, from the results that
// Kitaru gives. `aggregates` must list each replay of the run (see
// runAggregatesQuery.ts). `runStatus` is the status of the Kitaru run.
//
// It follows the rule of the Loop: a run is Incomplete when a session has no
// score (its replay failed or was canceled, or an evaluator wrote no result
// for it), or when the run itself failed or was canceled. An incomplete run is
// not a final result, so its line says "Incomplete" and why, as on the Loop
// page, and not "8 of 8 sessions passed". Its evaluators still show.
export function kitaruRunLine(aggregates: EvalAggregate[], runStatus?: string): RunLine {
  const c = combinedResults(aggregates);
  const scored = c.passed + c.failed;
  const empty = aggregates.length === 0;
  const runEnded = runStatus === "failed" ? "The run failed" : runStatus === "canceled" || runStatus === "canceling" ? "The run was canceled" : null;
  const evaluators = sortCards(aggregates).map((agg) => {
    const counts = passCounts(agg);
    // The line shows passed ÷ scored, so the change shows only when it counts
    // the same cases: each scored case has a verdict for its recorded session.
    const vs = hasBaseline(agg) ? baselineComparison(agg) : null;
    const baselinePoints = vs && vs.compared === counts.scored ? vs.points : null;
    return { key: evaluatorKey(agg), name: agg.evaluator_name ?? agg.name, counts, baselinePoints };
  });
  if (!empty && (c.noScore > 0 || runEnded)) {
    return { text: INCOMPLETE, detail: c.noScore ? noScoreText(c.noScore) : runEnded, notes: countNotes({ ...c, noScore: 0 }), confirmation: false, evaluators };
  }
  return { text: scored ? `${c.passed} of ${sessionCount(scored)} passed` : NO_SCORED_SESSIONS, detail: null, notes: countNotes(c), confirmation: false, evaluators, empty };
}

export const INCOMPLETE = "Incomplete";

// True when a run line has nothing to show: Kitaru gave no result. A line of
// the Loop always has its summary (such as "Incomplete · 10 sessions have no
// score"), also with no evaluator.
export const hasNoResults = (line: RunLine): boolean => line.empty === true;

// What the row of an experiment says of its latest run: "Latest run failed:
// scope-handling 3 · input-handling 2", or "Latest run passed all 4
// evaluators". Only real fails count. An evaluator with no verdict is in
// neither. Null when no evaluator gave a verdict.
export function latestRunFailures(evaluators: EvaluatorLine[]): string | null {
  const scored = evaluators.filter((e) => e.counts.scored > 0);
  if (scored.length === 0) return null;
  const failing = scored.filter((e) => e.counts.failed > 0).sort((a, b) => b.counts.failed - a.counts.failed || a.name.localeCompare(b.name));
  if (failing.length === 0) return scored.length === 1 ? "Latest run passed the evaluator" : `Latest run passed all ${scored.length} evaluators`;
  const more = failing.length - NAMED;
  return `Latest run failed: ${failing
    .slice(0, NAMED)
    .map((e) => `${e.name} ${e.counts.failed}`)
    .join(" · ")}${more > 0 ? ` · +${more} more` : ""}`;
}

// The line under the score of an experiment, for its latest run: its real
// fails first (latestRunFailures); with none, an Incomplete run says so, and
// not "passed": its sessions with no score are out of the counts.
export function latestRunText(line: RunLine): string | null {
  const failed = line.evaluators.some((e) => e.counts.failed > 0);
  if (!failed && line.text === INCOMPLETE) return ["Latest run incomplete", ...(line.detail ? [line.detail] : [])].join(" · ");
  return latestRunFailures(line.evaluators);
}

// How often the Experiments tab reads the runs again: every 3 s while a run
// on screen runs, and while a Loop of the list runs, because a running Loop
// starts runs that the tab does not know of yet. Else not.
export function runsPollInterval(loopRunning: boolean, runs: { status: string }[] | undefined): number | false {
  return loopRunning || runs?.some((r) => r.status === "running") ? 3000 : false;
}

export const CONTROL_DELTA_TITLE = "Change in reliability score from the control experiment of the Loop";

// What the "Replay cost" label means, for a tooltip.
export const REPLAY_COST_TITLE = "The cost that Kitaru recorded for the replayed sessions: the model calls of the agent. The model calls of the evaluators are not in it.";

// What a page says of a run that has more replays than the dashboard loads
// (RUN_REPLAY_LIMIT): "Results for 999 of 2,000 cases". `listed` is the
// number of replays that the results list (casesListed in runAggregates.ts), not the cases
// with a pass/fail result. `replaysOfRun` is the total in the progress of the
// run. Null for a run within the limit.
export function replayLimitNote(listed: number, replaysOfRun: number | null | undefined): string | null {
  const total = replaysOfRun ?? 0;
  return total > RUN_REPLAY_LIMIT && total > listed ? `Results for ${listed.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} cases` : null;
}
export const REPLAY_LIMIT_TITLE = `The dashboard loads ${RUN_REPLAY_LIMIT} replays of a run at most. The cases that passed every evaluator are counted on those. The count of each evaluator is of those replays too.`;

// What shows in the place of a cost when the request for it failed. A
// failed request is not a run with no cost.
export const COST_NOT_LOADED = "Could not load";

// The cost of the result sessions of one run, as a decimal string in US
// dollars. Null when no session has a cost.
export function runCost(sessions: { cost?: string | null }[]): string | null {
  const costs = sessions.filter((s) => s.cost != null && Number.isFinite(Number(s.cost))).map((s) => Number(s.cost));
  return costs.length ? String(costs.reduce((sum, cost) => sum + cost, 0)) : null;
}

// The cost of an experiment: the sum of the cost of its runs. Null when no
// run has a cost.
export function totalCost(runCosts: (string | null | undefined)[]): string | null {
  return runCost(runCosts.map((cost) => ({ cost })));
}

// The runs of each experiment, oldest run first, as the Results table of a
// Loop lists them.
export function runsByExperiment<T extends { experiment_id: string; number: number }>(runs: T[]): Map<string, T[]> {
  const byExperiment = new Map<string, T[]>();
  for (const run of [...runs].sort((a, b) => a.number - b.number)) byExperiment.set(run.experiment_id, [...(byExperiment.get(run.experiment_id) ?? []), run]);
  return byExperiment;
}
