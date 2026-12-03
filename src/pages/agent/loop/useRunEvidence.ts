import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import type { LoopDetail, RunDetail } from "../../../api/evalve";
import { shownRuns } from "../../../lib/loopExperiments";
import { loopRunQuery } from "../../../lib/queries";

// The loaded evidence, and the number of Runs whose evidence could not load.
// Outside the component, so that the combined value keeps its identity while no Run changes.
function combineEvidence(results: UseQueryResult<RunDetail>[]) {
  return {
    details: results.flatMap((r) => (r.data ? [r.data] : [])),
    failed: results.filter((r) => r.error).length,
  };
}

// The evidence of each Run that "Show runs" shows (`open`: the Experiments whose
// Runs show), for the links of the squares of the Run rows. The evidence of a
// Run does not change once the Run has a result, so it loads one time.
// API: GET /evalve/v1/loops/{loop_id}/experiments/{experiment}/runs/{run}
export function useRunEvidence(loopId: string, loop: LoopDetail | null, open: number[]) {
  const runs = loop ? shownRuns(loop, open) : [];
  return useQueries({
    queries: runs.map((r) => ({ ...loopRunQuery(loopId, r.experiment, r.run), staleTime: Infinity })),
    combine: combineEvidence,
  });
}
