import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, RefreshCw } from "lucide-react";
import {
  getExperiment,
  listAgentVersions,
  listExperimentRuns,
  listRunReplays,
  type EvalAggregate,
  type Experiment,
  type ExperimentRun,
} from "../../api/client";
import { Alert, Button, StatusLabel } from "../../design-system/components";
import { versionLabel } from "../../lib/cohorts";
import { useCohorts } from "../../lib/useCohorts";
import { formatCost, formatDateTime, formatDuration, formatRelative, formatTime } from "../../lib/format";
import { baselineComparison, baselineNote, cardHeading, CASE_STATE_LABEL, caseName, caseState, changedFields, countStates, passCounts, scoreText, sortCards, toolPolicyLabel, type CaseState } from "../../lib/experiments";
import { backendLoopOf, evaluatorRef, loopCardSquares, loopRunningText, loopRunOf, loopSquare, sessionsWithoutReplay } from "../../lib/loopSessionResults";
import { loopDetailPollInterval } from "../../lib/backendLoops";
import { casesListed, evaluatorKey } from "../../lib/runAggregates";
import { runStatus } from "../../lib/loopResults";
import { runResultText } from "../../lib/loopExperiments";
import { COST_NOT_LOADED, INCOMPLETE, kitaruRunLine, REPLAY_COST_TITLE, REPLAY_LIMIT_TITLE, replayLimitNote } from "../../lib/experimentRuns";
import { runAggregatesQuery } from "../../lib/runAggregatesQuery";
import { cohortSessionsQuery, loopQuery } from "../../lib/queries";
import { runCostQuery } from "../../lib/runCostQuery";
import { Delta } from "./PassRate";

// One experiment: its runs on the left, the selected run's results on the right.
// This page is what the Loop's results view builds on: one lap = one run.
export function ExperimentPage() {
  const { agentId = "", experimentId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const experiment = useQuery({ queryKey: ["experiment", experimentId], queryFn: () => getExperiment(experimentId) });
  const runs = useQuery({
    queryKey: ["experiment-runs", [experimentId]],
    queryFn: () => listExperimentRuns([experimentId]),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "running") ? 3000 : false),
  });

  const runNumber = Number(params.get("run")) || runs.data?.[0]?.number;
  const run = runs.data?.find((r) => r.number === runNumber) ?? runs.data?.[0];

  if (experiment.isError) {
    return (
      <Alert variant="destructive" title="Could not load this experiment">
        {experiment.error.message}
      </Alert>
    );
  }

  const exp = experiment.data;

  return (
    <div className="tab-page">
      <div className="detail-header">
        <button type="button" className="back-link" onClick={() => navigate(`/agents/${agentId}/experiments`)}>
          <ArrowLeft size={14} aria-hidden />
          Experiments
        </button>
        <div className="detail-title-row">
          <div className="detail-title-block">
            <h2 className="detail-title">{exp?.name ?? " "}</h2>
            {exp?.description ? <Description text={exp.description} /> : null}
          </div>
          <div className="toolbar-right">
            <Button
              variant="outline"
              icon={RefreshCw}
              onClick={() => {
                experiment.refetch();
                runs.refetch();
                // The session results of an experiment that belongs to a Loop come from the Loop.
                const ofLoop = exp ? backendLoopOf(exp.name) : null;
                if (ofLoop) void queryClient.invalidateQueries({ queryKey: loopQuery(ofLoop.loopId).queryKey });
                // The squares of a Loop run wait for the replays, so a failed read must be able to retry.
                void queryClient.invalidateQueries({ queryKey: ["replays"] });
                // The results of the cards and the cost: a failed read must be able to retry too.
                // Only the queries on screen load again; a failed reload keeps what was shown.
                void queryClient.invalidateQueries({ queryKey: ["aggregates"] });
                void queryClient.invalidateQueries({ queryKey: ["run-cost"] });
              }}
            >
              Refresh
            </Button>
          </div>
        </div>
      </div>

      <div className="experiment-layout">
        <aside className="run-list" aria-label="Runs">
          <div className="run-list-head">
            Runs <span className="count-chip">{runs.data?.length ?? 0}</span>
          </div>
          {/* A run shows no score: the score of each evaluator is on its card. */}
          {runs.data?.map((r) => {
            const active = r.id === run?.id;
            return (
              <button
                key={r.id}
                type="button"
                className={active ? "run-item active" : "run-item"}
                aria-current={active ? "true" : undefined}
                onClick={() => setParams({ run: String(r.number) })}
              >
                <span className="run-item-top">
                  <span className="run-item-name">Run #{r.number}</span>
                  {r.status === "running" ? <span className="muted small">Running</span> : null}
                </span>
                <span className="run-item-meta" title={formatRelative(r.created)}>{formatTime(r.created)}</span>
              </button>
            );
          })}
        </aside>

        <section className="run-detail">
          {run && exp ? <RunDetail agentId={agentId} experiment={exp} run={run} /> : <div className="skeleton-block" />}
        </section>
      </div>
    </div>
  );
}

function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 180;
  return (
    <p className="detail-description">
      {open || !long ? text : `${text.slice(0, 180).trimEnd()}… `}
      {long ? (
        <button type="button" className="text-button" onClick={() => setOpen(!open)}>
          {open ? " Show less" : "Show more"}
        </button>
      ) : null}
    </p>
  );
}

function RunDetail({ agentId, experiment, run }: { agentId: string; experiment: Experiment; run: ExperimentRun }) {
  const running = run.status === "running";
  const aggregates = useQuery({ ...runAggregatesQuery(run), refetchInterval: running ? 3000 : false });
  const cost = useQuery({ ...runCostQuery(run), enabled: !running });
  const replays = useQuery({ queryKey: ["replays", run.id, run.status], queryFn: () => listRunReplays(run.id) });
  const baseline = useQuery(cohortSessionsQuery(run.cohort_version_id));
  const cohortLabel = useCohortVersionLabel(agentId, run.cohort_version_id);
  const versions = useQuery({ queryKey: ["versions", agentId], queryFn: () => listAgentVersions(agentId) });
  const agentVersion = versions.data?.find((v) => v.id === run.agent_version_id);

  // replay id → case name and session numbers, so the grid can label cases.
  const cases = useMemo(() => {
    const byBaseline = new Map((baseline.data ?? []).map((s) => [s.session.id, s.session]));
    const m = new Map<string, CaseRef>();
    for (const r of replays.data ?? []) {
      const b = byBaseline.get(r.baseline_session_id ?? "");
      m.set(r.id, { name: caseName(b?.name) || `#${b?.number ?? "?"}`, order: b?.number ?? 0, recordedSessionId: r.baseline_session_id ?? null, resultSessionId: r.result_session_id ?? null });
    }
    return m;
  }, [replays.data, baseline.data]);

  // An experiment that belongs to a Loop shows the session results of the
  // Loop, as the Loop tab does: the Evalve backend decides which results
  // count. The query and its poll are those of the Loop tab.
  const ofLoop = backendLoopOf(experiment.name);
  const loop = useQuery({
    ...loopQuery(ofLoop?.loopId ?? ""),
    enabled: !!ofLoop,
    refetchInterval: (q) => loopDetailPollInterval(q.state.data, false),
  });
  const loopRun = ofLoop && loop.data ? loopRunOf(loop.data, ofLoop.experiment, run.id) : null;
  // The Loop adds its numbers when it has them. When it does not, the cards show
  // the results as the evaluators returned them, with a note that says why:
  // the Loop did not load (a failed read after good data keeps the data), or it
  // does not list this run.
  const fallback = !ofLoop
    ? null
    : !loop.data && loop.isError
      ? `Could not load the Loop (${loop.error.message}), so the cards show the results as the evaluators returned them.`
      : loop.data && !loopRun
        ? "This run is not a run of the Loop, so the cards show the results as the evaluators returned them."
        : null;
  const fromLoop = !!ofLoop && !!loop.data && !!loopRun;
  // "Running, 4 of 10 sessions scored" while the running Loop has not collected the run.
  const runningLine = ofLoop && loop.data ? loopRunningText(loop.data, ofLoop.experiment, run.id) : null;
  // An Incomplete run is not a final result, so the page says so above the
  // cards: the Loop's reason for a run of the Loop, and the same rule for
  // Kitaru's results (a session with no score, or a run that failed or was
  // canceled).
  const kitaruLine = (!ofLoop || fallback) && !running && aggregates.data ? kitaruRunLine(aggregates.data, run.status) : null;
  const incompleteLine = fromLoop
    ? loopRun?.result?.outcome === "incomplete" ? runResultText(loopRun.result) : null
    : kitaruLine?.text === INCOMPLETE ? kitaruLine : null;
  const squaresOf = (agg: EvalAggregate) => (loopRun?.result ? loopCardSquares(agg, loopRun, (id) => cases.get(id)?.recordedSessionId ?? null) : undefined);
  // The sessions of the Loop run with no replay get a square too, with the case of the cohort.
  const unreplayed = useMemo(() => {
    if (!loopRun?.result) return [];
    const replayed = new Set([...cases.values()].flatMap((c) => (c.recordedSessionId ? [c.recordedSessionId] : [])));
    const cohort = new Map((baseline.data ?? []).map((s) => [s.session.id, s.session]));
    return sessionsWithoutReplay(loopRun, replayed).map((s) => {
      const b = cohort.get(s.session_id);
      return { session: s, name: caseName(b?.name) || `#${b?.number ?? "?"}`, order: b?.number ?? 0 };
    });
  }, [loopRun, cases, baseline.data]);
  const extraRowsOf = (agg: EvalAggregate): ExtraRow[] =>
    unreplayed.map((u) => ({ id: `session:${u.session.session_id}`, name: u.name, order: u.order, recordedSessionId: u.session.session_id, ...loopSquare(u.session, evaluatorRef(agg) ?? "") }));

  const p = run.progress;
  // For a run with more replays than the dashboard loads.
  const limitNote = !running && aggregates.data ? replayLimitNote(casesListed(aggregates.data), p?.total) : null;

  return (
    <div className="run-detail-stack">
      <div className="run-head">
        <div className="run-head-title">
          <h3>Run #{run.number}</h3>
          <StatusLabel status={runStatus(run.status)} />
        </div>
        <dl className="run-meta">
          <div>
            <dt>Cohort</dt>
            <dd>{cohortLabel}</dd>
          </div>
          <div>
            <dt>Agent</dt>
            <dd className="mono">{agentVersion ? `v${agentVersion.display_version ?? agentVersion.version}` : "—"}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd className="mono">{formatDuration(run.started_at, run.ended_at)}</dd>
          </div>
          <div>
            <dt>{running ? "Started" : "Finished"}</dt>
            <dd>{formatDateTime(running ? run.started_at : run.ended_at)}</dd>
          </div>
          <div>
            <dt title={REPLAY_COST_TITLE}>Replay cost</dt>
            <dd className="mono">{running || cost.isPending ? "…" : cost.data === undefined && cost.isError ? COST_NOT_LOADED : formatCost(cost.data)}</dd>
          </div>
        </dl>
      </div>

      {running && p ? (
        <div className="progress-card">
          <div className="progress-text">
            Replaying sessions: {p.completed + p.failed} of {p.total} done
          </div>
          <div className="progress-bar" aria-hidden>
            <span style={{ width: `${p.total ? ((p.completed + p.failed) / p.total) * 100 : 0}%` }} />
          </div>
        </div>
      ) : null}

      {limitNote ? (
        <Alert title={limitNote}>
          <p>{REPLAY_LIMIT_TITLE}</p>
        </Alert>
      ) : null}
      {fallback ? <Alert title={fallback} /> : null}
      {incompleteLine ? (
        <Alert title={incompleteLine.detail ? `${INCOMPLETE}: ${incompleteLine.detail}` : INCOMPLETE}>
          <p>As the Loop counts a run, this one is not a final result: the scores leave out the sessions with no score.</p>
        </Alert>
      ) : null}
      {fromLoop && !replays.data && replays.isError ? (
        <Alert variant="destructive" title="Could not load the session results of this run">
          {replays.error.message} Refresh tries again.
        </Alert>
      ) : fromLoop && (!loopRun?.result || !replays.data) ? (
        // The Loop counts a run when the backend collects it, a few seconds after it ends.
        // The squares also wait for the replays, which match each replay to its session.
        !loopRun?.result && loop.data?.status !== "running" && !running ? (
          <p className="muted">The Loop has no session results for this run.</p>
        ) : runningLine ? (
          // The words of the Loop page while the Loop has not collected the run: never Kitaru's cards.
          <div>
            <p>{runningLine}</p>
            <p className="muted">The result cards show when the Loop collects this run.</p>
          </div>
        ) : (
          <div className="skeleton-block" />
        )
      ) : ofLoop && !fromLoop && !fallback ? (
        // The Loop loads.
        <div className="skeleton-block" />
      ) : (
        sortCards(aggregates.data ?? []).map((agg) => (
          <ResultCard key={evaluatorKey(agg)} aggregate={agg} cases={cases} squares={fromLoop ? squaresOf(agg) : undefined} extraRows={fromLoop ? extraRowsOf(agg) : []} />
        ))
      )}
      {!aggregates.data && aggregates.isError ? (
        <Alert variant="destructive" title="Could not load results">
          {aggregates.error.message}
        </Alert>
      ) : null}

      <ConfigCard experiment={experiment} />
    </div>
  );
}

// A case in a run: its name, its recorded session, and the replay's result session.
type CaseRef = { name: string; order: number; recordedSessionId: string | null; resultSessionId: string | null };

// One cell of the case grid: pass, fail, not counted or no score (see
// caseState). It opens its session when there is one.
function GridCell({ state, sessionId, title }: { state: CaseState; sessionId: string | null; title: string }) {
  const square = <span className={`cell ${state}`} />;
  if (!sessionId) return <span className={`cell ${state}`} title={`${title}. No session to open`} />;
  return (
    <Link to={`/sessions/${sessionId}`} className="cell-hit" title={title} aria-label={`${title}. Open session`}>
      {square}
    </Link>
  );
}

// A square of a Loop session that the run did not replay (see sessionsWithoutReplay).
type ExtraRow = { id: string; name: string; order: number; recordedSessionId: string; state: CaseState; label: string };

// One card for each evaluator. `squares`, by replay id, are the squares of an
// experiment that belongs to a Loop (see loopCardSquares), and `extraRows` the
// sessions of the Loop run with no replay; without them each square shows the
// result as the evaluator returned it (caseState).
function ResultCard({ aggregate, cases, squares, extraRows = [] }: { aggregate: EvalAggregate; cases: Map<string, CaseRef>; squares?: Map<string, { state: CaseState; label: string }>; extraRows?: ExtraRow[] }) {
  const squareOf = (r: EvalAggregate["replays"][number]) => {
    if (squares) return squares.get(r.replay_id)!;
    const state = caseState(r.result);
    return { state, label: CASE_STATE_LABEL[state] };
  };
  // A run with no scores for the recorded sessions has nothing to compare
  // with: the card shows this run alone, and the note in the place of the changes.
  const note = baselineNote(aggregate);
  const compared = note == null;

  // With the squares of a Loop, a second replay of a session has no square: the card leaves it out.
  const rows = (aggregate.replays ?? [])
    .filter((r) => !squares || squares.has(r.replay_id))
    .map((r) => ({
      id: r.replay_id,
      name: cases.get(r.replay_id)?.name ?? "…",
      order: cases.get(r.replay_id)?.order ?? 0,
      recordedSessionId: cases.get(r.replay_id)?.recordedSessionId ?? null,
      resultSessionId: cases.get(r.replay_id)?.resultSessionId ?? null,
      before: !!r.baseline?.passed,
      after: !!r.result?.passed,
      baselineState: caseState(r.baseline),
      // Compared with the recorded session: both have a verdict (see baselineComparison).
      matched: r.baseline?.passed != null && r.result?.passed != null,
      ...squareOf(r),
    }))
    .concat(extraRows.map((x) => ({ ...x, resultSessionId: null, before: false, after: false, baselineState: "no-score" as CaseState, matched: false })))
    .sort((a, b) => a.order - b.order);

  const counts = { ...passCounts(aggregate), ...countStates(rows.map((r) => r.state)) };
  const score = scoreText(counts);
  const heading = cardHeading(aggregate);
  // The Baseline and the change count the same cases (see baselineComparison).
  const vs = baselineComparison(aggregate);
  const baselineScore = scoreText({ passed: vs.baselinePassed, scored: vs.compared });
  // With a Baseline, "This run" counts the same cases as the Baseline, and the
  // note says how many scored cases are left out of the comparison.
  const runScore = compared ? scoreText({ passed: vs.resultPassed, scored: vs.compared }) : score;
  const leftOut = compared ? counts.scored - vs.compared : 0;

  // The changes count only the compared cases: a missing verdict is no fail.
  const fixed = rows.filter((r) => r.matched && !r.before && r.after);
  const regressed = rows.filter((r) => r.matched && r.before && !r.after);
  const stillFailing = rows.filter((r) => r.matched && !r.before && !r.after);
  const notCompared = rows.filter((r) => !r.matched);

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <div className="panel-title mono">{heading.title}</div>
          <div className="panel-sub">{heading.sub}</div>
        </div>
      </div>

      <div className="score-pair">
        {compared ? (
          <>
            <div className="score">
              <span className="score-label">Baseline</span>
              <span className="score-value mono">
                {baselineScore.value}
              </span>
              <span className="score-pct">{baselineScore.detail}</span>
            </div>
            <span className="score-arrow" aria-hidden>
              →
            </span>
          </>
        ) : null}
        <div className="score">
          <span className="score-label">This run</span>
          <span className="score-value mono">{runScore.value}</span>
          <span className="score-pct">{runScore.detail}</span>
        </div>
        {compared && vs.points != null ? <Delta points={vs.points} /> : null}
      </div>
      {leftOut > 0 ? (
        <p className="muted small">
          Compared over the {vs.compared} {vs.compared === 1 ? "case" : "cases"} with a verdict in both. {leftOut} more scored {leftOut === 1 ? "case has" : "cases have"} no verdict for the recorded session; this run alone: {score.value} · {score.detail}.
        </p>
      ) : null}

      <div className={compared ? "case-grid" : "case-grid single"} role="table" aria-label={compared ? "Pass or fail per case, baseline and this run" : "Pass or fail per case in this run"}>
        <div className="case-grid-labels" role="rowgroup">
          {compared ? <span>Baseline</span> : null}
          <span>This run</span>
        </div>
        <div className="case-grid-cols">
          {rows.map((r) => {
            const change = !compared || !r.matched ? "" : !r.before && r.after ? "fixed" : r.before && !r.after ? "regressed" : "";
            const before = CASE_STATE_LABEL[r.baselineState];
            const after = r.label;
            return (
              <div key={r.id} className={`case-col ${change}`} title={compared ? `${r.name}: ${before} → ${after}` : `${r.name}: ${after}`}>
                {compared ? <GridCell state={r.baselineState} sessionId={r.recordedSessionId} title={`${r.name}, recorded session: ${before}`} /> : null}
                <GridCell state={r.state} sessionId={r.resultSessionId} title={`${r.name}, this run: ${after}`} />
                <span className="case-num">{r.name.replace(/^\D+-?/, "") || r.name}</span>
              </div>
            );
          })}
        </div>
      </div>

      {compared ? (
        <div className="change-summary">
          <ChangeGroup tone="success" label="Fixed" items={fixed} empty="None" />
          <ChangeGroup tone="destructive" label="Regressed" items={regressed} empty="None" />
          <ChangeGroup tone="muted" label="Still failing" items={stillFailing} empty="None" />
          {notCompared.length ? <ChangeGroup tone="muted" label="Not compared" items={notCompared} empty="None" /> : null}
        </div>
      ) : (
        <div className="change-summary">
          <p className="change-note">{note}</p>
          <ChangeGroup tone="destructive" label="Failed" items={rows.filter((r) => r.state === "fail")} empty="None" />
          {counts.notCounted ? <ChangeGroup tone="muted" label="Not counted" items={rows.filter((r) => r.state === "not-counted")} empty="None" /> : null}
          {counts.noScore ? <ChangeGroup tone="muted" label="No score" items={rows.filter((r) => r.state === "no-score")} empty="None" /> : null}
        </div>
      )}
    </div>
  );
}

// The cases of one group, each a chip with its name. A chip is keyed by its
// replay id: several cases can show the same name ("…" while the cases load).
function ChangeGroup({ tone, label, items, empty }: { tone: "success" | "destructive" | "muted"; label: string; items: { id: string; name: string }[]; empty: string }) {
  return (
    <div className={`change-group ${tone}`}>
      <span className="change-group-label">
        <span className={`ev-dot ev-dot-${tone}`} aria-hidden />
        {label} <span className="mono">{items.length}</span>
      </span>
      <span className="change-group-items">
        {items.length ? (
          items.map((r) => (
            <span key={r.id} className="case-chip mono">
              {r.name}
            </span>
          ))
        ) : (
          <span className="muted">{empty}</span>
        )}
      </span>
    </div>
  );
}

function ConfigCard({ experiment }: { experiment: Experiment }) {
  const [open, setOpen] = useState(false);
  const fields = changedFields(experiment.override);
  const tools = Object.entries((experiment.tool_policy?.tools ?? {}) as Record<string, { type?: string }>);
  const defaultPolicy = (experiment.tool_policy?.default as { type?: string } | undefined)?.type;

  return (
    <div className="panel">
      <button type="button" className="panel-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <span className="panel-title">What this experiment changes</span>
          <span className="panel-sub">{fields.length ? fields.map((f) => f.label).join(", ") : "Nothing: replays the agent as recorded"}</span>
        </span>
        <ChevronDown size={16} aria-hidden className={open ? "chev open" : "chev"} />
      </button>
      {open ? (
        <div className="config-body">
          {fields.map((f) => (
            <div key={f.key} className="config-block">
              <div className="config-label">{f.label}</div>
              <pre className="code-block">{typeof f.value === "string" ? f.value : JSON.stringify(f.value, null, 2)}</pre>
            </div>
          ))}
          <div className="config-block">
            <div className="config-label">Tools during replay</div>
            <table className="mini-table">
              <tbody>
                {tools.map(([name, policy]) => (
                  <tr key={name}>
                    <td className="mono">{name}</td>
                    <td>{toolPolicyLabel(policy.type)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="muted">Any other tool</td>
                  <td>{toolPolicyLabel(defaultPolicy)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="config-block">
            <div className="config-label">Evaluators</div>
            <span className="chip-row">
              {experiment.evaluators.map((e) => (
                <span key={e.evaluator} className="change-chip mono">
                  {e.evaluator} v{e.version}
                </span>
              ))}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}


// "support-desk-v1-baseline · baseline-2026-11-10" for a cohort version id.
function useCohortVersionLabel(agentId: string, cohortVersionId: string) {
  const { cohorts, versionsByCohort } = useCohorts(agentId);
  for (const c of cohorts.data ?? []) {
    const v = versionsByCohort[c.id]?.find((x) => x.id === cohortVersionId);
    if (v) {
      return (
        <>
          <Link to={`/agents/${agentId}/cohorts/${c.id}?version=${v.version}`} className="inline-link">
            {c.name}
          </Link>{" "}
          <span className="muted mono">{versionLabel(v)}</span>
        </>
      );
    }
  }
  return "—";
}
