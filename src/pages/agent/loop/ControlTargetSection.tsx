import { Fragment, useEffect, useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useQueries } from "@tanstack/react-query";
import type { LoopDetail } from "../../../api/evalve";
import { Alert, Button, Input } from "../../../design-system/components";
import { formatDateTime } from "../../../lib/format";
import { canSetTarget, controlExperiment, deadlinePassed, evaluatorVerdict, scorePercent, SESSION_GROUPS, targetHelp, targetWait, targetWaitText, timeLeft, type ControlExperiment } from "../../../lib/loopTarget";
import { loopRunQuery } from "../../../lib/queries";
import { useNow } from "../../../lib/useNow";
import type { CaseInfo } from "./useLoopResults";
import type { LoopTargetControl } from "./useLoopTarget";

export function ControlTargetSection({ loop, viewer, cases, control, cancelBusy }: { loop: LoopDetail; viewer: string | null; cases: CaseInfo[]; control: LoopTargetControl; cancelBusy: boolean }) {
  const experiment = controlExperiment(loop);
  const mean = experiment?.mean ?? loop.needs_target?.control_mean;
  const wait = targetWait(loop);
  const deadline = wait?.deadline ?? null;
  const now = useNow(1000);
  const elapsed = deadlinePassed(deadline, now);
  const { busy, phase, uncertainty, checkedDeadline, checkStatus } = control;
  // Local zero prompts a status check even when the browser clock is ahead.
  const needsDeadlineCheck = elapsed && checkedDeadline !== deadline;
  useEffect(() => {
    if (needsDeadlineCheck && !busy && !cancelBusy) void checkStatus(deadline);
  }, [needsDeadlineCheck, deadline, busy, cancelBusy, checkStatus]);

  // A completed Control's backend evidence remains here in every later state,
  // independently of whether Kitaru's experiment/results requests succeed.
  if (mean == null || !experiment) return null;
  const awaitingTarget = wait?.kind === "target" && loop.setup.target == null;
  const needsRecovery = phase === "unknown" && (uncertainty === "expiry" ? wait !== null : awaitingTarget);
  const status = targetWaitText(loop);
  return (
    <section className="panel control-target" aria-label="Control Experiment and target">
      <div className="panel-head">
        <div>
          <h3 className="panel-title">Control Experiment</h3>
          <p className="panel-sub">The starting point for this Loop. Use these results to choose your target.</p>
        </div>
      </div>
      <div className="control-target-body">
        <div className="control-target-overview">
          <div>
            <span className="field-label">Starting score</span>
            <p className="control-target-score">{scorePercent(mean)}</p>
            <p className="field-hint">Mean pass^{loop.setup.k}: measures passing consistently across {loop.setup.k} Runs, averaged across sessions. Higher is better. Sessions with no applicable evaluator are excluded.</p>
          </div>
          <div>
            {status ? <p className="control-target-action" role="status">{status}</p> : null}
            {loop.setup.target != null ? <p>Target score: <strong>{scorePercent(loop.setup.target)}</strong></p> : null}
            {deadline && loop.status === "running" ? (
              <>
                <p className="field-hint">{wait?.kind === "target" ? "Time left to set the target and submit the first change" : "Time left to submit the first change"}</p>
                <p className="control-target-clock">{timeLeft(deadline, now)}</p>
                <p className="field-hint">Deadline: {formatDateTime(deadline)}. Setting the target does not restart this wait.</p>
              </>
            ) : null}
            {phase === "checking" || needsDeadlineCheck ? <p role="status">Checking Loop status…</p> : null}
            {needsRecovery ? (
              <Alert variant="warning" title="We couldn't confirm the Loop's current status">
                <p>The evidence below is the last known state.</p>
                <Button variant="outline" onClick={() => void checkStatus(uncertainty === "expiry" ? deadline : null)} disabled={busy || cancelBusy}>Retry status check</Button>
              </Alert>
            ) : null}
            {awaitingTarget ? canSetTarget(loop, viewer) ? (
              <TargetForm mean={mean} control={control} disabled={busy || cancelBusy || needsDeadlineCheck || needsRecovery} />
            ) : <p className="field-hint">{viewer === null ? "Checking the Loop owner…" : "Only the Loop owner can set the target"}</p> : null}
          </div>
        </div>
        <ControlSessions loopId={loop.loop_id} experiment={experiment} cases={cases} />
      </div>
    </section>
  );
}

function TargetForm({ mean, control, disabled }: { mean: string; control: LoopTargetControl; disabled: boolean }) {
  const [value, setValue] = useState("");
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!disabled) void control.submit(value, mean);
  };
  return (
    <form className="control-target-form" onSubmit={submit} noValidate>
      <label className="field-label" htmlFor={id}>Target score</label>
      <div className="control-target-input">
        <Input id={id} inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} disabled={disabled} aria-describedby={`${id}-help${control.problem ? ` ${id}-error` : ""}`} invalid={!!control.problem} autoComplete="off" />
        <span aria-hidden>%</span>
        <Button type="submit" disabled={disabled}>{control.phase === "saving" ? "Saving…" : "Set target"}</Button>
      </div>
      <p id={`${id}-help`} className="field-hint">{targetHelp(mean)}</p>
      {control.problem ? <p id={`${id}-error`} className="field-hint field-hint-warning" role="alert">{control.problem}</p> : null}
    </form>
  );
}

function ControlSessions({ loopId, experiment, cases }: { loopId: string; experiment: ControlExperiment; cases: CaseInfo[] }) {
  const names = new Map(cases.map((session) => [session.id, session.name]));
  const included = experiment.sessions.filter((session) => session.counts);
  const excluded = experiment.sessions.filter((session) => !session.counts);
  return (
    <>
      <p className="field-hint">Consistent fail: passed no Runs. Inconsistent: passed some and failed others. Consistent pass: passed every Run.</p>
      {experiment.sessions.length === 0 ? <p className="field-hint">No session results are available.</p> : (
        <div className="results-wrap">
          <table className="results-table control-target-table">
            <caption>Control Experiment sessions, grouped by consistency</caption>
            <thead><tr><th scope="col">Session</th><th scope="col">Passed Runs</th><th scope="col">Details</th></tr></thead>
            {SESSION_GROUPS.map((group) => {
              const sessions = included.filter((session) => session.group === group.value);
              return sessions.length ? (
                <tbody key={group.value}>
                  <tr><th scope="rowgroup" colSpan={3}>{group.label} · {sessions.length}</th></tr>
                  {sessions.map((session) => <SessionRow key={session.session_id} loopId={loopId} experiment={experiment} session={session} name={names.get(session.session_id)} />)}
                </tbody>
              ) : null;
            })}
            {excluded.length ? (
              <tbody className="muted">
                <tr><th scope="rowgroup" colSpan={3}>Not included in score · {excluded.length}</th></tr>
                {excluded.map((session) => <SessionRow key={session.session_id} loopId={loopId} experiment={experiment} session={session} name={names.get(session.session_id)} />)}
              </tbody>
            ) : null}
          </table>
        </div>
      )}
    </>
  );
}

function SessionRow({ loopId, experiment, session, name }: { loopId: string; experiment: ControlExperiment; session: ControlExperiment["sessions"][number]; name?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <tr>
      <th scope="row"><Link className="inline-link" to={`/sessions/${session.session_id}`}>{name && name !== "…" ? name : session.session_id}</Link></th>
      <td>{session.counts ? `Passed ${session.passes ?? 0} of ${session.runs} Runs` : "No evaluator applies to this session."}</td>
      <td>
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>Evaluator details</summary>
          {open ? <ControlEvaluators loopId={loopId} experiment={experiment} sessionId={session.session_id} /> : null}
        </details>
      </td>
    </tr>
  );
}

function ControlEvaluators({ loopId, experiment, sessionId }: { loopId: string; experiment: ControlExperiment; sessionId: string }) {
  const runs = experiment.runs.filter((run) => run.result?.outcome === "complete");
  const results = useQueries({ queries: runs.map((run) => ({ ...loopRunQuery(loopId, 0, run.number), staleTime: Infinity, retry: false })) });
  return (
    <div className="control-target-evaluators">
      {results.map((result, index) => {
        const evidence = result.data?.evidence?.find((item) => item.baseline_session_id === sessionId);
        return (
          <Fragment key={runs[index].number}>
            <p className="field-label">Run {runs[index].number}</p>
            {result.isPending ? <p className="field-hint">Loading evaluator details…</p> : result.error ? (
              <><p role="alert" className="field-hint field-hint-warning">Could not load evaluator details.</p><Button variant="ghost" size="sm" onClick={() => void result.refetch()}>Retry details</Button></>
            ) : evidence ? (
              <ul>{Object.entries(evidence.evaluations).map(([name, evaluation]) => (
                <li key={name} className={evaluation.counts === false ? "muted" : undefined}>
                  <strong>{name}</strong>: {evaluatorVerdict(evaluation)}
                  {evaluation.explanation ? <p className="field-hint">{evaluation.explanation}</p> : null}
                </li>
              ))}</ul>
            ) : <p className="field-hint">No evaluator details are available for this session.</p>}
          </Fragment>
        );
      })}
    </div>
  );
}
