import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import type { LoopDetail, RunDetail } from "../../../api/evalve";
import { shownRuns } from "../../../lib/loopExperiments";
import { completeRuns, controlExperiment } from "../../../lib/loopTarget";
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
// Runs show), for the links of the squares of the Run rows. See `loopRunQuery`
// for when it loads again.
export function useRunEvidence(loopId: string, loop: LoopDetail | null, open: number[]) {
  const runs = loop ? shownRuns(loop, open) : [];
  const controlRuns = loop ? completeRuns(controlExperiment(loop)).length : 0;
  return useQueries({
    queries: runs.map((r) => loopRunQuery(loopId, r.experiment, r.run, controlRuns)),
    combine: combineEvidence,
  });
}
