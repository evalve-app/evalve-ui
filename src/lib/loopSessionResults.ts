// The session results of a run of an experiment that belongs to a Loop of the
// Evalve backend. The backend decides which results count (ADR 0010: the
// Control experiment decides where an evaluator applies), and the Loop tab
// shows its answer. The cards of the experiment page show the same answer, so
// the two tabs agree. The functions here are pure.
import type { EvalAggregate } from "../api/client";
import type { LoopDetail } from "../api/evalve";
import { loopExperiment } from "./experimentLabels";
import type { CaseState } from "./experiments";
import { runSquareState, type SessionResult } from "./loopExperiments";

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
// itself. Null when the Loop has no such run.
export function loopRunOf(loop: Pick<LoopDetail, "experiments">, experiment: number, kitaruRunId: string): LoopRun | null {
  return loop.experiments.find((e) => e.number === experiment)?.runs.find((r) => r.run_id === kitaruRunId) ?? null;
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
// for the card's evaluator.
export function loopCardSquares(
  agg: Pick<EvalAggregate, "evaluator_name" | "evaluator_version" | "replays">,
  run: Pick<LoopRun, "result">,
  recordedSessionOf: (replayId: string) => string | null,
): Map<string, { state: CaseState; label: string }> {
  const bySession = new Map((run.result?.sessions ?? []).map((s) => [s.session_id, s]));
  const ref = evaluatorRef(agg) ?? "";
  return new Map(
    (agg.replays ?? []).map((r) => {
      const sessionId = recordedSessionOf(r.replay_id);
      return [r.replay_id, loopSquare(sessionId ? bySession.get(sessionId) : undefined, ref)];
    }),
  );
}
