import { useEffect, useMemo, useRef } from "react";
import { useQueries, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ApiError, getExperiment, type Experiment } from "../../../api/client";
import type { LoopDetail } from "../../../api/evalve";
import { backendSetup, detailOutcome, gatingEvaluatorNames, LOOP_POLL_MS } from "../../../lib/backendLoops";
import { cohortCases } from "../../../lib/loopExperiments";
import type { CaseInfo } from "../../../lib/loopResults";
import { lapSummary, type EvalveSetup } from "../../../lib/loops";
import type { LoopOutcome } from "../../../lib/loopStatus";
import { cohortSessionsQuery, loopQuery } from "../../../lib/queries";
import { useLoopResults, type LoopExperiment, type LoopResults } from "./useLoopResults";

// A backend Loop, as the Evalve backend knows it, with the cases of its cohort from Kitaru.
export type BackendLoopDetail = {
  loop: LoopDetail | null; // null until the backend answers, and for a Loop that does not exist
  setup: EvalveSetup | null;
  outcome: LoopOutcome;
  notFound: boolean; // the backend has no Loop with this id
  isLoading: boolean; // the backend has not answered yet
  error: Error | null; // the Loop could not load
  cohortVersionId: string | null;
  cases: CaseInfo[]; // the cases of the cohort in case order; empty while they load, and when they could not load
  casesFailed: boolean; // the cases could not load, so the page names each session by its id
};

// A backend Loop with its results from Kitaru, for the Compare page (sc-652).
export type BackendLoopData = LoopResults & Omit<BackendLoopDetail, "cases" | "casesFailed" | "cohortVersionId" | "outcome" | "isLoading" | "error">;

const NO_OUTCOME: LoopOutcome = { kind: "running", title: null, idleDeadline: null };

// The Kitaru experiments of a Loop, by id. Outside the component, so that the
// combined value keeps its identity while no experiment changes.
function combineExperiments(results: UseQueryResult<Experiment>[]) {
  return {
    byId: new Map(results.flatMap((r) => (r.data ? [[r.data.id, r.data] as const] : []))),
    pending: results.some((r) => r.isPending),
    error: (results.find((r) => r.error)?.error ?? null) as Error | null,
  };
}

// Everything the Loop page needs for one backend Loop: what the Evalve backend
// says about it, and the names and the order of its cases from Kitaru. While
// the Loop runs, the page polls the backend. The status call of this page uses
// the dashboard session, so it only refreshes the Loop: it records a finished
// Run and applies an end state, and it starts no Run. Only a Bearer credential
// of the Loop owner (the coding agent) drives the Loop and starts the next Run (sc-484).
// `pollPaused` stops the poll of the backend: the status call of the Loop owner
// takes the Loop lock, which a cancel call also needs (see useCancelLoop.ts).
export function useBackendLoopDetail(loopId: string, opts: { pollPaused?: boolean } = {}): BackendLoopDetail {
  const detail = useQuery({
    ...loopQuery(loopId),
    enabled: !opts.pollPaused,
    refetchInterval: (q) => (!opts.pollPaused && q.state.data?.status === "running" ? LOOP_POLL_MS : false),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 3,
  });
  const loop = detail.data ?? null;
  const cohortVersionId = loop?.setup.cohort_version_id ?? null;
  const sessions = useQuery({ ...cohortSessionsQuery(cohortVersionId ?? ""), enabled: !!cohortVersionId });
  const cases = useMemo(() => cohortCases(sessions.data ?? []), [sessions.data]);
  const outcome = useMemo(() => (loop ? detailOutcome(loop) : NO_OUTCOME), [loop]);
  const setup = useMemo(() => (loop ? backendSetup(loop.setup) : null), [loop]);
  const notFound = detail.error instanceof ApiError && detail.error.status === 404;
  return { loop, setup, outcome, notFound, isLoading: detail.isPending && !notFound, error: notFound ? null : detail.error, cohortVersionId, cases, casesFailed: sessions.isError };
}

// The Compare page of a backend Loop: the Loop, with the runs and the results
// of its Experiments from Kitaru. The Kitaru experiments are the ones that the
// backend names. While the Loop runs, the page polls the backend and the runs.
export function useBackendLoop(loopId: string, opts: { lapLimit: number; pollPaused?: boolean }): BackendLoopData {
  const backend = useBackendLoopDetail(loopId, opts);
  const { loop, outcome, notFound } = backend;
  const status = loop?.status;
  const pollMs = status === "running" ? LOOP_POLL_MS : false;

  // The runs can load just before the backend ends the Loop, with the last run
  // still running. Load them once more at the end, so that it shows its results.
  const queryClient = useQueryClient();
  const lastStatus = useRef(status);
  useEffect(() => {
    if (lastStatus.current === "running" && status && status !== "running") void queryClient.invalidateQueries({ queryKey: ["experiment-runs"] });
    lastStatus.current = status;
  }, [status, queryClient]);

  // Each Experiment by the id that the backend gives, not from the list of the
  // agent's experiments: that list has only the first 200 of them. While the
  // Loop runs, a failed read tries again with the next poll, so that a short
  // server or network problem does not leave an Experiment out.
  const experimentIds = (loop?.experiments ?? []).flatMap((e) => (e.experiment_id ? [e.experiment_id] : []));
  const experiments = useQueries({
    queries: experimentIds.map((id) => ({
      queryKey: ["experiment", id],
      queryFn: () => getExperiment(id),
      refetchInterval: (q: { state: { status: string } }) => (pollMs && q.state.status === "error" ? pollMs : false),
    })),
    combine: combineExperiments,
  });

  const page = useMemo(() => [...(loop?.experiments ?? [])].sort((a, b) => a.number - b.number).slice(-opts.lapLimit), [loop?.experiments, opts.lapLimit]);
  const ordered = useMemo<LoopExperiment[]>(
    () =>
      page
        .flatMap((e) => {
          const experiment = e.experiment_id ? experiments.byId.get(e.experiment_id) : undefined;
          return experiment ? [{ lap: e.number, experiment, summary: e.number === 0 ? lapSummary(null, 0) : e.change }] : [];
        })
        .sort((a, b) => a.lap - b.lap),
    [page, experiments.byId],
  );
  const gatingEvaluators = useMemo(() => (loop ? gatingEvaluatorNames(loop.setup) : undefined), [loop]);

  const results = useLoopResults({
    experiments: ordered,
    experimentsPending: backend.isLoading || experiments.pending,
    experimentsError: (backend.error ?? experiments.error) as Error | null,
    lapLimit: opts.lapLimit,
    criteria: null,
    gatingEvaluators,
    outcome,
    pollMs,
  });

  return {
    ...results,
    totalLaps: loop?.experiments.length ?? 0,
    cohortVersionId: backend.cohortVersionId ?? results.cohortVersionId,
    isLoading: results.isLoading && !notFound,
    loop,
    setup: backend.setup,
    notFound,
  };
}
