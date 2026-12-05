import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../../api/client";
import type { LoopDetail } from "../../../api/evalve";
import { backendSetup, detailOutcome, loopDetailPollInterval } from "../../../lib/backendLoops";
import { cohortCases } from "../../../lib/loopExperiments";
import type { CaseInfo } from "../../../lib/loopResults";
import type { EvalveSetup } from "../../../lib/loops";
import type { LoopOutcome } from "../../../lib/loopStatus";
import { cohortSessionsQuery, loopQuery } from "../../../lib/queries";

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

const NO_OUTCOME: LoopOutcome = { kind: "running", title: null, idleDeadline: null };

// Everything the Loop page needs for one backend Loop: what the Evalve backend
// says about it, and the names and the order of its cases from Kitaru. While
// the Loop runs, the page polls the backend. The Loop page also polls for a
// pending draft PR report. The status call of this page uses
// the dashboard session, so it only refreshes the Loop: it records a finished
// Run and applies an end state, and it starts no Run. Only a Bearer credential
// of the Loop owner (the coding agent) drives the Loop and starts the next Run (sc-484).
// `pollPaused` stops the poll of the backend: the status call of the Loop owner
// takes the Loop lock, which a cancel call also needs (see useCancelLoop.ts).
export function useBackendLoopDetail(loopId: string, { pollPaused = false, pollDraftPr = false } = {}): BackendLoopDetail {
  const detail = useQuery({
    ...loopQuery(loopId),
    enabled: !pollPaused,
    refetchInterval: (q) => (pollPaused ? false : loopDetailPollInterval(q.state.data, pollDraftPr)),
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
