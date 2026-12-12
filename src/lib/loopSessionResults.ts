// The session results of a run of an experiment that belongs to a Loop of the
// Evalve backend. The backend decides which results count (ADR 0010: the
// Control experiment decides where an evaluator applies), and the Loop tab
// shows its answer. The cards of the experiment page show the same answer, so
// the two tabs agree. The functions here are pure.
import type { LoopDetail } from "../api/evalve";
import { loopExperiment } from "./experimentLabels";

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
