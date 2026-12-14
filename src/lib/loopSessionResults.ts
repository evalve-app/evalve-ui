// The session results of a run of an experiment that belongs to a Loop of the
// Evalve backend. The backend decides which results count (ADR 0010: the
// Control experiment decides where an evaluator applies), and the Loop tab
// shows its answer. The cards of the experiment page show the same answer, so
// the two tabs agree. The functions here are pure.
import type { EvalAggregate } from "../api/client";
import type { LoopDetail } from "../api/evalve";
import { loopExperiment } from "./experimentLabels";
import { countNotes, evaluatorLines, kitaruRunLine, type RunLine } from "./experimentRuns";
import type { CaseState } from "./experiments";
import { confirmationRuns, meanCell, runningText, runResultText, runSquareState, type SessionResult } from "./loopExperiments";

type LoopRun = LoopDetail["experiments"][number]["runs"][number];

// The Loop of the Evalve backend that an experiment belongs to, and its number
// in the Loop, from the experiment name ("evalve-<loop id>-exp-N"). Null for an
// experiment that does not belong to a Loop, and for an experiment of a Skill
// Loop, which has no Loop in the backend.
export function backendLoopOf(experimentName: string): { loopId: string; experiment: number } | null {
  const of = loopExperiment(experimentName);
  return of?.loopId ? { loopId: of.loopId, experiment: of.lap } : null;
}

// The Loop run of a Kitaru run: the run of experiment `experiment` with the
// same run id. The id, not the run number, because the Loop numbers its runs
// itself. A run with no id of its own takes the id of its result, as on the
// Loop page (runRow in loopExperiments.ts). Null when the Loop has no such run.
export function loopRunOf(loop: Pick<LoopDetail, "experiments">, experiment: number, kitaruRunId: string): LoopRun | null {
  return loop.experiments.find((e) => e.number === experiment)?.runs.find((r) => (r.run_id ?? r.result?.run_id) === kitaruRunId) ?? null;
}

// The key of a card's evaluator in the session results of a Loop:
// "name@version". Null when the card has no evaluator name or version.
export function evaluatorRef(agg: Pick<EvalAggregate, "evaluator_name" | "evaluator_version">): string | null {
  return agg.evaluator_name && agg.evaluator_version != null ? `${agg.evaluator_name}@${agg.evaluator_version}` : null;
}

// The square of one session in a card, from the session results of a Loop
// run: the square of the Loop tab (runSquareState), so the two tabs agree.
// The Loop tab calls a session that the run could not score "unscored", and a
// card "no-score". A session that the run does not list has no score.
export function loopSquare(session: SessionResult | undefined, ref: string): { state: CaseState; label: string } {
  if (!session) return { state: "no-score", label: "No score" };
  const [state, label] = runSquareState(session, ref);
  return { state: state === "unscored" || state === "pending" ? "no-score" : state, label };
}

// The squares of one card for a Loop run, by replay id: the square of each
// replay's recorded session (the session of the cohort that the Loop lists)
// for the card's evaluator. A session that the run replayed twice keeps its
// first replay, as the Loop tab does, so the card counts each session once:
// the other replay has no square, and the card leaves it out.
export function loopCardSquares(
  agg: Pick<EvalAggregate, "evaluator_name" | "evaluator_version" | "replays">,
  run: Pick<LoopRun, "result">,
  recordedSessionOf: (replayId: string) => string | null,
): Map<string, { state: CaseState; label: string }> {
  const bySession = new Map((run.result?.sessions ?? []).map((s) => [s.session_id, s]));
  const ref = evaluatorRef(agg) ?? "";
  const seen = new Set<string>();
  const squares = new Map<string, { state: CaseState; label: string }>();
  for (const r of agg.replays ?? []) {
    const sessionId = recordedSessionOf(r.replay_id);
    if (sessionId && seen.has(sessionId)) continue;
    if (sessionId) seen.add(sessionId);
    squares.set(r.replay_id, loopSquare(sessionId ? bySession.get(sessionId) : undefined, ref));
  }
  return squares;
}

// The sessions of a Loop run that no replay of the run stands for: the
// backend lists a session of the cohort that the run did not replay, as
// unscored. A card shows a square for each one too, as the Loop tab does.
// `replayed` holds the recorded session of each replay of the run.
export function sessionsWithoutReplay(run: Pick<LoopRun, "result">, replayed: Set<string>): SessionResult[] {
  return (run.result?.sessions ?? []).filter((s) => !replayed.has(s.session_id));
}

// The row of an experiment of a Loop on the Experiments tab: its reliability
// score as the Loop page shows it ("67%", or "Run 2 of 4" before it has one),
// and the change from the reliability score of the Control experiment, in
// percentage points. No change for the Control experiment itself, nor when one
// of the two has no score. Null when the Loop has no experiment of that number.
export function experimentReliability(loop: Pick<LoopDetail, "experiments" | "setup">, experiment: number): { cell: string; controlPoints: number | null } | null {
  const e = loop.experiments.find((x) => x.number === experiment);
  if (!e) return null;
  const control = loop.experiments.find((x) => x.number === 0);
  const controlPoints = experiment !== 0 && e.mean != null && control?.mean != null ? Math.round((Number(e.mean) - Number(control.mean)) * 100) : null;
  return { cell: meanCell(e, loop.setup.n ?? null), controlPoints };
}

// The line of a Kitaru run of an experiment of a Loop, from the Loop:
//   missing: the Loop does not list the run;
//   waiting: the backend has not collected the run yet;
//   uncollected: the Loop ended before the backend collected the run, so it
//     never will;
//   ready: the text of the Loop page ("2 of 3 sessions passed"), the sessions
//     that do not count, and for each evaluator of the run the squares of its
//     card (loopSquare), counted over the sessions of the Loop run.
// `confirmation` marks a run after the first n complete Runs.
export function loopRunLine(
  loop: Pick<LoopDetail, "experiments" | "setup" | "status">,
  experiment: number,
  kitaruRunId: string,
  aggregates: EvalAggregate[],
): { state: "missing" } | { state: "uncollected" } | { state: "waiting"; confirmation: boolean } | { state: "ready"; line: RunLine } {
  const e = loop.experiments.find((x) => x.number === experiment);
  const run = loopRunOf(loop, experiment, kitaruRunId);
  if (!e || !run) return { state: "missing" };
  const confirmation = confirmationRuns(e, loop.setup.n ?? null).has(run.number);
  if (!run.result) return loop.status === "running" ? { state: "waiting", confirmation } : { state: "uncollected" };
  const sessions = run.result.sessions;
  const notCounted = sessions.filter((s) => s.result === "not_counted").length;
  const evaluators = evaluatorLines(aggregates, (agg) => sessions.map((s) => loopSquare(s, evaluatorRef(agg) ?? "").state));
  return { state: "ready", line: { ...runResultText(run.result), notes: countNotes({ notCounted, noScore: 0 }), confirmation, evaluators } };
}

// Where the Experiments tab stands with the Loop of an experiment: none (the
// experiment has no Loop), loading, error, or ready with the Loop and the
// number of the experiment in it.
export type TabLoop = { kind: "none" } | { kind: "loading" } | { kind: "error" } | { kind: "ready"; loop: LoopDetail; experiment: number };

// What the Experiments tab shows for one finished Kitaru run:
//   loading: the results or the Loop load, or the backend has not collected
//     the run yet ("…");
//   message: a text in the place of the results;
//   line: the run line, from the Loop for an experiment of a Loop, else from
//     the results that Kitaru gives (kitaruRunLine). The Loop adds its numbers
//     when it has them: when it did not load, or does not list the run, the
//     line comes from Kitaru, and `note` says why.
export type TabRunLine = { kind: "loading"; confirmation: boolean } | { kind: "message"; text: string } | { kind: "line"; line: RunLine; note?: string };

export const LOOP_NOT_AVAILABLE = "Loop not available";
export const NOT_A_LOOP_RUN = "Not a run of the Loop";

// The words of the Loop page for a run that the Loop has not collected yet
// while the Loop runs: "Running, 4 of 10 sessions scored" from its Provisional
// results, or "Running" with none yet. Null when the Loop does not list the
// run, has collected it, or has ended.
export function loopRunningText(loop: LoopDetail, experiment: number, kitaruRunId: string): string | null {
  const e = loop.experiments.find((x) => x.number === experiment);
  const r = loopRunOf(loop, experiment, kitaruRunId);
  if (!e || !r || r.result || loop.status !== "running") return null;
  return runningText(e, r, { loop });
}

export function tabRunLine(loop: TabLoop, kitaruRunId: string, aggregates: EvalAggregate[] | undefined, runStatus?: string): TabRunLine {
  if (!aggregates || loop.kind === "loading") return { kind: "loading", confirmation: false };
  if (loop.kind === "none") return { kind: "line", line: kitaruRunLine(aggregates, runStatus) };
  if (loop.kind === "error") return { kind: "line", line: kitaruRunLine(aggregates, runStatus), note: LOOP_NOT_AVAILABLE };
  const r = loopRunLine(loop.loop, loop.experiment, kitaruRunId, aggregates);
  if (r.state === "missing") return { kind: "line", line: kitaruRunLine(aggregates, runStatus), note: NOT_A_LOOP_RUN };
  // The words of the run page for the same run (ExperimentPage.tsx).
  if (r.state === "uncollected") return { kind: "message", text: "The Loop has no session results for this run." };
  if (r.state === "waiting") return { kind: "loading", confirmation: r.confirmation };
  return { kind: "line", line: r.line };
}
