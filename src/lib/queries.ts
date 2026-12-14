import { infiniteQueryOptions, keepPreviousData } from "@tanstack/react-query";
import { ApiError, listAgents, listCohortSessions, listEvaluators, listSessionNodes, listWorkers } from "../api/client";
import { getLoop, getLoopFailurePage, getLoopRun, listAllLoops } from "../api/evalve";
import { agentOwnSettings } from "./sessionNodes";

// Queries that more than one page uses. Every caller takes its options from
// here, so the pages share one cache entry for each query.

// Every agent on the server (the first 50).
export const agentsQuery = () => ({ queryKey: ["agents"], queryFn: listAgents });

// Every evaluator on the server (the first 100).
export const evaluatorsQuery = () => ({ queryKey: ["evaluators"], queryFn: listEvaluators });

// The agent's own settings, as one recorded session used them (see `agentOwnSettings`).
// API: GET /api/v1/sessions/{session_id}/nodes
export const agentOwnSettingsQuery = (sessionId: string) => ({
  queryKey: ["agent-own-settings", sessionId],
  queryFn: async () => agentOwnSettings(await listSessionNodes(sessionId)),
});

// The recorded sessions of one cohort version: its cases.
// API: GET /api/v1/ui/sessions
export const cohortSessionsQuery = (cohortVersionId: string) => ({ queryKey: ["cohort-sessions", cohortVersionId], queryFn: () => listCohortSessions(cohortVersionId) });

// The live workers.
// API: GET /api/v1/workers
export const workersQuery = () => ({ queryKey: ["workers"], queryFn: listWorkers });

// One backend Loop. The Loop page reads it, and "Cancel Loop" puts its answer here.
// API: GET /evalve/v1/loops/{loop_id}
// A failed read retries up to three times, as the Loop page does, but not a
// Loop that the backend does not have (404).
export const loopQuery = (loopId: string) => ({
  queryKey: ["evalve-loop", loopId],
  queryFn: ({ signal }: { signal: AbortSignal }) => getLoop(loopId, signal),
  retry: (count: number, error: Error) => !(error instanceof ApiError && error.status === 404) && count < 3,
});

// One Run of a backend Loop, with its evidence. Which evaluations count in it
// follows the complete Runs of the Control Experiment (`completeRuns` in
// loopTarget.ts), so their number is in the key: the Run is read again when the
// Control Experiment collects another Run, and else it does not change.
// API: GET /evalve/v1/loops/{loop_id}/experiments/{experiment}/runs/{run}
export const loopRunQuery = (loopId: string, experiment: number, run: number, controlRuns: number) => ({
  queryKey: ["evalve-loop-run", loopId, experiment, run, controlRuns],
  queryFn: ({ signal }: { signal: AbortSignal }) => getLoopRun(loopId, experiment, run, signal),
  staleTime: Infinity,
  // Keep the evidence shown while the new read loads.
  placeholderData: keepPreviousData,
});

// A page of failed Replays of the backend-selected Run. Its evidence is read on demand.
export const loopFailedReplaysQuery = (loopId: string, experiment: number, run: number, runId: string) => infiniteQueryOptions({
  queryKey: ["evalve-loop-failed-replays", loopId, experiment, run, runId],
  queryFn: ({ pageParam, signal }) => getLoopFailurePage(loopId, experiment, run, pageParam, signal),
  initialPageParam: 0,
  getNextPageParam: (page) => page.nextOffset,
  staleTime: Infinity,
  retry: false,
});

// Every backend Loop of one agent, from each page of the list. `opts` narrows
// it to one owner or one status. The Experiments tab reads it for the Loop
// names, and the New Loop page for the name check and to find the Loop it started.
// API: GET /evalve/v1/loops
export const allLoopsQuery = (agentId: string, opts: Parameters<typeof listAllLoops>[1] = {}) => ({
  queryKey: ["evalve-loops-all", agentId, opts],
  queryFn: () => listAllLoops(agentId, opts),
});

// The start of the key of each Loop list (LoopListTab.tsx). After "Cancel
// Loop", each list with this start reads its data again.
export const LOOP_LISTS_KEY = ["evalve-loops"];
