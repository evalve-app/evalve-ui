import { getRunAggregates, listEvaluationsOfSessions, listRunReplays } from "../api/client";
import { aggregatesCut, completeAggregates, mergeByEvaluator, sessionsToLoad } from "./runAggregates";

// The results of one run, with the values of each replay.
// API: GET /api/v1/ui/experiment-runs/{run_id}/evaluation-aggregates. That
// call lists only the 50 most recent replays. For a run with more, also
// GET /api/v1/replays?filter={experiment_run_id eq} and
// GET /api/v1/evaluations?filter={session_id in} for the replays it left out.
// Limit: RUN_REPLAY_LIMIT replays of a run (see listRunReplays). A run with
// more has results for that many, and replayLimitNote says so on the page.
// The result has one aggregate for each evaluator version and result name
// (see mergeByEvaluator).
// The groups merge first: a group of an evaluator that Kitaru split by data
// type counts only its own evaluations, so it can list every replay that the
// call gives and still leave replays out. The merged counts show the cut.
// `replayTotal` is the number of replays of a finished run: a replay with no
// evaluation is in no count, so only the total shows that the call left it out.
// While a run runs, its replays still come in, so the total is left out: the
// page reads the results again every few seconds.
export async function loadRunAggregates(runId: string, replayTotal?: number | null) {
  const aggregates = mergeByEvaluator(await getRunAggregates(runId));
  if (!aggregatesCut(aggregates, replayTotal)) return aggregates;
  const replays = await listRunReplays(runId);
  return completeAggregates(aggregates, replays, await listEvaluationsOfSessions(sessionsToLoad(aggregates, replays)));
}

// The query for the results of one run. Every caller uses it, so they share
// one cache entry for each run and run status.
export const runAggregatesQuery = (run: { id: string; status: string; progress?: { total: number } | null }) => ({
  queryKey: ["aggregates", run.id, run.status],
  queryFn: () => loadRunAggregates(run.id, run.status === "running" ? null : run.progress?.total),
});
