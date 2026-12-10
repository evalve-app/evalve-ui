import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { listAllExperimentRunJobs } from "../../../api/client";
import type { LoopDetail } from "../../../api/evalve";
import { Alert, Button } from "../../../design-system/components";
import { agentWaitSince, agentWaitTooLong, claimedReplaysRunId, claimedReplaysText, LOOP_POLL_MS, loopEndedAt, loopTaskHint, spendText, spendTooltip } from "../../../lib/backendLoops";
import { useEmptyPreview } from "../../../lib/emptyPreview";
import { formatDateTime, formatLongDuration } from "../../../lib/format";
import { canCancelLoop, cancelAlertText, cancelFailure } from "../../../lib/loopCancel";
import { findSetupCohort, setupFields } from "../../../lib/loopSetup";
import { loopEnd } from "../../../lib/loopEnd";
import { casesWarning, compareExperimentSettings, experimentsSection } from "../../../lib/loopExperiments";
import { loopOutcomeText, type LoopOutcome } from "../../../lib/loopStatus";
import { firstChangeWait } from "../../../lib/loopTarget";
import { useCohorts } from "../../../lib/useCohorts";
import { useNow } from "../../../lib/useNow";
import { ExperimentsSection } from "./ExperimentsSection";
import { ExperimentPromptCard } from "./ExperimentDetailPanel";
import { FinalResultsSection } from "./FinalResultsSection";
import { LoopStatus } from "./LoopStatus";
import { LoopSetupDetails } from "./SetupCard";
import { useBackendLoopDetail, type BackendLoopDetail } from "./useBackendLoop";
import { useCancelLoop } from "./useCancelLoop";
import { useOwnerLabel, useViewerAccountId } from "./useOwnerLabel";
import { useRunEvidence } from "./useRunEvidence";
import { FirstChangeCountdown } from "./FirstChangeCountdown";
import { useLoopStatusCheck } from "./useLoopStatusCheck";
import { ProposalEvidence } from "./ProposalEvidence";

// One backend Loop, at loop/:loopId. The Evalve backend gives its status, its
// outcome, and every number and square of its Experiments; Kitaru gives only
// the names and the order of the cases. The page has the setup card, the
// Control target, the Experiments and the Final results. Each viewer sees the
// same page; only the Loop owner's session moves the Loop, and only the Loop
// owner gets "Cancel Loop".
export function LoopPage() {
  const { agentId = "", loopId = "" } = useParams();
  const viewer = useViewerAccountId();
  return <BackendLoopPage key={`${loopId}:${viewer ?? "loading"}`} agentId={agentId} loopId={loopId} viewer={viewer} />;
}

function BackendLoopPage({ agentId, loopId, viewer }: { agentId: string; loopId: string; viewer: string | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const preview = useEmptyPreview().on;
  const cancel = useCancelLoop(loopId);
  const statusCheck = useLoopStatusCheck(loopId);
  // True while the page asks "Cancel this Loop?".
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  // The poll of the Loop owner takes the Loop lock, which the cancel needs. No poll while the cancel is in progress.
  const loop = useBackendLoopDetail(loopId, { pollPaused: cancel.isPending || statusCheck.busy, pollDraftPr: true });
  const detail = loop.loop;
  // The Experiments whose Runs show. The evidence of their Runs loads, for the links of the squares.
  const [openRuns, setOpenRuns] = useState<number[]>([]);
  const [selectedExperiments, setSelectedExperiments] = useState<number[]>([]);
  const evidence = useRunEvidence(loopId, detail, openRuns);
  // "Preview empty states" shows the Loop with no Experiments.
  const experiments = useMemo(
    () => (detail && !preview ? experimentsSection({ loop: detail, cases: loop.cases, evidence: evidence.details }) : null),
    [detail, preview, loop.cases, evidence.details],
  );
  // Without the cases, each part of the page names a session by its id.
  const casesNote = casesWarning(loop.casesFailed);
  // The name of a session of the cohort, for the sessions that did worse. The id while the cases load.
  const sessionName = (id: string) => loop.cases.find((c) => c.id === id)?.name ?? id;
  // False when the Loop ends, so the button, the question and the alert go away together.
  const canCancel = detail ? canCancelLoop(detail, viewer) : false;
  const firstChangeDeadline = detail ? firstChangeWait(detail)?.deadline : null;

  return (
    <div className="tab-page loop-review-page">
      <div className="detail-header">
        <button type="button" className="back-link" onClick={() => navigate(`/agents/${agentId}/loop`)}>
          <ArrowLeft size={14} aria-hidden />
          Loops
        </button>
        {detail ? (
          <LoopHeader
            outcome={loop.outcome}
            detail={detail}
            viewer={viewer}
            // A read of the Loop takes the Loop lock, so "Refresh" waits for the cancel.
            refreshDisabled={cancel.isPending || statusCheck.busy}
            onRefresh={() => queryClient.invalidateQueries()}
            countdown={firstChangeDeadline ? <FirstChangeCountdown deadline={firstChangeDeadline} statusCheck={statusCheck} cancelBusy={cancel.isPending} /> : null}
            cancelControl={
              canCancel ? (
                <CancelLoop
                  confirming={confirmingCancel}
                  busy={cancel.isPending || statusCheck.busy}
                  onAsk={() => setConfirmingCancel(true)}
                  onKeep={() => setConfirmingCancel(false)}
                  // After a failure, the first button comes back.
                  onConfirm={() => { if (!statusCheck.busy) cancel.mutate(undefined, { onSettled: () => setConfirmingCancel(false) }); }}
                />
              ) : null
            }
          />
        ) : null}
      </div>

      {canCancel && cancel.isError ? (
        <Alert variant="destructive" title="Could not cancel this Loop">
          {cancelAlertText(cancelFailure(cancel.error))}
        </Alert>
      ) : null}

      {loop.isLoading ? <p className="field-hint">Loading the Loop…</p> : null}

      {loop.notFound ? (
        <div className="empty-state">
          <p className="empty-title">No Loop with this id</p>
          <p className="empty-text">
            Looking for a Skill Loop? Open it at{" "}
            <Link to={`/agents/${agentId}/skill-loop/${loopId}`} className="inline-link mono">
              skill-loop/{loopId}
            </Link>
            .
          </p>
        </div>
      ) : null}

      {loop.error ? (
        <Alert variant="destructive" title="Could not load this loop">
          {loop.error.message}
        </Alert>
      ) : null}

      {detail && casesNote ? <p className="field-hint field-hint-warning">{casesNote}</p> : null}

      {detail && !experiments?.rows.length ? (
        <div className="empty-state">
          <p className="empty-title">No experiments yet</p>
          <p className="empty-text">The control experiment shows here once the Evalve backend starts it.</p>
        </div>
      ) : null}

      {detail ? <LoopSetupCard agentId={agentId} loop={loop} detail={detail} /> : null}

      {detail?.needs?.latest_run && !preview ? (
        <ProposalEvidence key={detail.needs.latest_run.run_id} loopId={loopId} run={detail.needs.latest_run} />
      ) : null}

      {detail && experiments?.rows.length ? (
        <>
          <ExperimentsSection
            view={experiments}
            attempts={detail.setup.k}
            open={openRuns}
            onOpenChange={setOpenRuns}
            evidenceFailed={evidence.failed}
            selected={selectedExperiments}
            onSelectionChange={setSelectedExperiments}
            onCompare={(selection) => navigate(`compare?laps=${selection.join(",")}`)}
          />

        </>
      ) : null}
      {detail && !preview ? <FinalResultsSection view={loopEnd(detail, sessionName)} /> : null}
      {detail && !preview ? <WinningAgentDiff loop={detail} /> : null}
    </div>
  );
}

function WinningAgentDiff({ loop }: { loop: LoopDetail }) {
  const winner = loop.winner?.experiment;
  if (loop.status !== "completed" || loop.outcome !== "passed" || !winner) return null;

  const [{ before, after, prompt }] = compareExperimentSettings(loop, [0, winner]);
  const modelChanged = after.settings.model != null && after.settings.model !== before.settings.model;
  const showPrompt = !modelChanged || before.settings.system_prompt !== after.settings.system_prompt;
  return (
    <section className="agent-diff" aria-labelledby="winning-agent-diff">
      <h3 className="agent-diff-title" id="winning-agent-diff">Agent diff · Control → {after.name}</h3>
      {modelChanged ? (
        <div className="agent-diff-card">
          <div className="agent-diff-card-head"><span className="agent-diff-card-title">Model</span></div>
          <p className="agent-diff-message mono">{before.settings.model ?? "Unknown"} → {after.settings.model}</p>
        </div>
      ) : null}
      {showPrompt ? <ExperimentPromptCard prompt={prompt} /> : null}
    </section>
  );
}

function LoopHeader({
  outcome,
  detail,
  viewer,
  cancelControl,
  countdown,
  refreshDisabled,
  onRefresh,
}: {
  outcome: LoopOutcome;
  detail: LoopDetail;
  viewer: string | null;
  countdown: ReactNode;
  cancelControl: ReactNode; // "Cancel Loop", or null for a viewer who cannot cancel this Loop
  refreshDisabled: boolean;
  onRefresh: () => void;
}) {
  const owner = useOwnerLabel(detail.owner_account_id);
  const endedAt = loopEndedAt(detail);
  // A sign only: a Loop that waits for the coding agent has no wait limit, so
  // a paused or closed coding agent leaves it waiting. The warning changes nothing.
  // It says how long the Loop waited, not that the coding agent made no call:
  // the dashboard does not see those calls, and a call can fail to start the Run.
  const now = useNow(60_000);
  const waitSince = agentWaitSince(detail);
  const waited =agentWaitTooLong(waitSince, now) ? formatLongDuration(waitSince, new Date(now).toISOString()) : null;
  // The reason of the backend shows below the badge, unless the outcome text already is the reason.
  const reason = detail.reason && detail.reason !== loopOutcomeText(outcome) ? detail.reason : null;
  const loopTask = loopTaskHint(detail);
  const spendBreakdown = spendTooltip(detail.spend);
  const runId = claimedReplaysRunId(detail);
  return (
    <>
      <div className="detail-title-row">
        <div className="detail-title-block">
          <div className="title-with-status">
            <h2 className="detail-title">{detail.name}</h2>
            <LoopStatus outcome={outcome} withText />
          </div>
          {countdown}
          {loopTask ? <p className={loopTask.failed ? "field-hint field-hint-warning" : "field-hint"}>{loopTask.text}</p> : null}
          {runId ? <ClaimedReplays runId={runId} /> : null}
          {outcome.kind === "running" && outcome.idleDeadline && !firstChangeWait(detail) ? <p className="field-hint">The Loop stops if no change comes by {formatDateTime(outcome.idleDeadline)}.</p> : null}
          {waited ? <p className="field-hint field-hint-warning">The Loop has waited {waited} for the coding agent to start the next Run.</p> : null}
          {reason ? <p className="detail-description">{reason}</p> : null}
          {endedAt ? <p className="field-hint">Ended {formatDateTime(endedAt)}</p> : null}
          <p className="field-hint">Loop owner: {owner}</p>
          <p className="field-hint">Spend {spendText(detail.spend)}{spendBreakdown ? ` · ${spendBreakdown}` : null}</p>
          {viewer && viewer !== detail.owner_account_id ? <p className="field-hint">Only the Loop owner's coding agent starts the next Run.</p> : null}
        </div>
        <div className="toolbar-right">
          {cancelControl}
          <Button variant="outline" icon={RefreshCw} onClick={onRefresh} disabled={refreshDisabled}>
            Refresh
          </Button>
        </div>
      </div>
    </>
  );
}

// "3 of 10 Replays claimed" for the open Run, from the jobs of its Kitaru run.
// It reads the jobs again every LOOP_POLL_MS while the Run is open, also while
// the poll of the Loop is paused for a cancel: Kitaru does not take the Loop
// lock. Nothing shows while the jobs load. A failed read keeps the last count
// (React Query keeps its data), so a warning below it says that the count is old.
// API: GET /api/v1/experiment-runs/{experiment_run_id}/jobs
function ClaimedReplays({ runId }: { runId: string }) {
  const jobs = useQuery({ queryKey: ["experiment-run-jobs", runId], queryFn: () => listAllExperimentRunJobs(runId), refetchInterval: LOOP_POLL_MS });
  const text = jobs.data ? claimedReplaysText(jobs.data) : null;
  return (
    <>
      {text ? <p className="field-hint">{text}</p> : null}
      {jobs.error ? (
        <p className="field-hint field-hint-warning">
          {jobs.data ? "Could not refresh the claimed Replays, so the count can be old" : "Could not load the claimed Replays of the open Run"}: {jobs.error.message}
        </p>
      ) : null}
    </>
  );
}

// "Cancel Loop", which first asks one time, the same as "Revoke" in Settings.
// A canceled Loop cannot continue.
function CancelLoop({ confirming, busy, onAsk, onKeep, onConfirm }: { confirming: boolean; busy: boolean; onAsk: () => void; onKeep: () => void; onConfirm: () => void }) {
  // True after the question showed one time. The focus then goes back to the first button.
  const [asked, setAsked] = useState(false);
  if (!confirming) {
    return (
      <Button
        variant="outline"
        autoFocus={asked}
        onClick={() => {
          setAsked(true);
          onAsk();
        }}
      >
        Cancel Loop
      </Button>
    );
  }
  return (
    <span className="loop-cancel-confirm" role="group" aria-label="Cancel Loop">
      <span>Cancel this Loop? A run in flight stops, and the Loop cannot continue.</span>
      <Button variant="destructive" onClick={onConfirm} disabled={busy}>
        {busy ? "Canceling" : "Cancel Loop"}
      </Button>
      {/* "Cancel Loop" is gone from the header, so the focus moves to the safe answer. */}
      <Button variant="ghost" onClick={onKeep} disabled={busy} autoFocus>
        Keep running
      </Button>
    </span>
  );
}

// The read-only setup card of the Loop. It gets the name and the version of
// the cohort from the cohorts of the agent.
function LoopSetupCard({ agentId, loop, detail }: { agentId: string; loop: BackendLoopDetail; detail: LoopDetail }) {
  const { cohorts, versionsByCohort } = useCohorts(agentId);
  const cohort = findSetupCohort(cohorts.data ?? [], versionsByCohort, loop.cohortVersionId);
  const fields = setupFields({ slug: detail.slug, hypothesis: detail.setup.hypothesis ?? "", evalve: loop.setup, settings: null, cohort });
  return <LoopSetupDetails fields={fields} setup={detail.setup} caseCount={cohort?.caseCount ?? null} />;
}
