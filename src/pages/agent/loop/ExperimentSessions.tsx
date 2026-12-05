import { Fragment, useState } from "react";
import { Link } from "react-router";
import { useQueries } from "@tanstack/react-query";
import { Button } from "../../../design-system/components";
import { evaluatorVerdict, SESSION_GROUPS, type ControlExperiment } from "../../../lib/loopTarget";
import { loopRunQuery } from "../../../lib/queries";
import type { CaseInfo } from "./useLoopResults";

export function ExperimentSessions({ loopId, experiment, cases, controlRuns }: { loopId: string; experiment: ControlExperiment; cases: CaseInfo[]; controlRuns: number }) {
  const names = new Map(cases.map((session) => [session.id, session.name]));
  const included = experiment.sessions.filter((session) => session.counts);
  const pending = included.filter((session) => session.group == null);
  const excluded = experiment.sessions.filter((session) => !session.counts);
  return (
    <>
      <p className="field-hint">Consistent fail: passed no Runs. Inconsistent: passed some and failed others. Consistent pass: passed every Run.</p>
      {experiment.sessions.length === 0 ? <p className="field-hint">No session results are available.</p> : (
        <div className="results-wrap" role="region" aria-label="Session evidence table" tabIndex={0}>
          <table className="results-table experiment-session-table">
            <caption>Sessions grouped by consistency</caption>
            <thead><tr><th scope="col">Session</th><th scope="col">Passed Runs</th><th scope="col">Details</th></tr></thead>
            {SESSION_GROUPS.map((group) => {
              const sessions = included.filter((session) => session.group === group.value);
              return sessions.length ? (
                <tbody key={group.value}>
                  <tr><th scope="rowgroup" colSpan={3}>{group.label} · {sessions.length}</th></tr>
                  {sessions.map((session) => <SessionRow key={session.session_id} loopId={loopId} experiment={experiment} session={session} name={names.get(session.session_id)} controlRuns={controlRuns} />)}
                </tbody>
              ) : null;
            })}
            {pending.length ? (
              <tbody>
                <tr><th scope="rowgroup" colSpan={3}>No group yet · {pending.length}</th></tr>
                {pending.map((session) => <SessionRow key={session.session_id} loopId={loopId} experiment={experiment} session={session} name={names.get(session.session_id)} controlRuns={controlRuns} />)}
              </tbody>
            ) : null}
            {excluded.length ? (
              <tbody className="muted">
                <tr><th scope="rowgroup" colSpan={3}>Not counted · {excluded.length}</th></tr>
                {excluded.map((session) => <SessionRow key={session.session_id} loopId={loopId} experiment={experiment} session={session} name={names.get(session.session_id)} controlRuns={controlRuns} />)}
              </tbody>
            ) : null}
          </table>
        </div>
      )}
    </>
  );
}

function SessionRow({ loopId, experiment, session, name, controlRuns }: { loopId: string; experiment: ControlExperiment; session: ControlExperiment["sessions"][number]; name?: string; controlRuns: number }) {
  const [open, setOpen] = useState(false);
  return (
    <tr>
      <th scope="row"><Link className="inline-link" to={`/sessions/${session.session_id}`}>{name && name !== "…" ? name : session.session_id}</Link></th>
      <td>{session.counts ? `Passed ${session.passes ?? "—"} of ${session.runs} Runs` : "No evaluator applies to this session."}</td>
      <td>
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>Evaluator details</summary>
          {open ? <ControlEvaluators loopId={loopId} experiment={experiment} sessionId={session.session_id} controlRuns={controlRuns} /> : null}
        </details>
      </td>
    </tr>
  );
}

function ControlEvaluators({ loopId, experiment, sessionId, controlRuns }: { loopId: string; experiment: ControlExperiment; sessionId: string; controlRuns: number }) {
  const runs = experiment.runs.filter((run) => run.result != null);
  const results = useQueries({ queries: runs.map((run) => ({ ...loopRunQuery(loopId, experiment.number, run.number, controlRuns), retry: false })) });
  if (!runs.length) return <p className="field-hint">No Run results yet.</p>;
  return (
    <div className="experiment-session-evaluators">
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
