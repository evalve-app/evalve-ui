import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FlaskConical, RefreshCw, Search } from "lucide-react";
import { listExperimentRuns, listExperiments, type EvalAggregate, type Experiment, type ExperimentRun } from "../../api/client";
import { Alert, Button, StatusLabel } from "../../design-system/components";
import { formatCost, formatDateTime, formatRelative } from "../../lib/format";
import { changedFields } from "../../lib/experiments";
import { experimentLabels, labelMatches } from "../../lib/experimentLabels";
import { CONTROL_DELTA_TITLE, COST_NOT_LOADED, hasNoResults, latestRunText, REPLAY_COST_TITLE, runsPollInterval, REPLAY_LIMIT_TITLE, replayLimitNote, runsByExperiment, totalCost } from "../../lib/experimentRuns";
import { LOOP_POLL_MS, loopDetailPollInterval } from "../../lib/backendLoops";
import { backendLoopOf, experimentReliability, LOOP_NOT_AVAILABLE, loopRunningText, tabRunLine, type TabLoop, type TabRunLine } from "../../lib/loopSessionResults";
import { runStatus } from "../../lib/loopResults";
import { casesListed } from "../../lib/runAggregates";
import { runAggregatesQuery } from "../../lib/runAggregatesQuery";
import { runCostQuery } from "../../lib/runCostQuery";
import { allLoopsQuery, loopQuery } from "../../lib/queries";
import { Delta, PassRate } from "./PassRate";
import { useEmptyPreview } from "../../lib/emptyPreview";

const COLUMNS = 7;

// Experiments for one agent: what each one changes and how its runs did.
// - An experiment of a Loop shows the Loop and its number as the name (see
//   experimentLabels.ts). The name of a backend Loop comes from the Loop list
//   of the Evalve backend.
// - "Reliability" is the reliability score of an experiment of a Loop, as the
//   Loop page shows it, with the change from the control experiment of the
//   Loop. An experiment with no Loop has none: "—". Under it, the evaluators
//   that failed a case in the latest run.
// - "Replay cost" is the cost of each run of the experiment together.
// - "Show runs" opens an experiment in the list: one line for each of its runs.
//   For an experiment of a Loop, each line shows the numbers of the Loop, as
//   the Loop page and the result cards do (loopSessionResults.ts); for one with
//   no Loop, the results that Kitaru gives (kitaruRunLine).
// API: GET /experiments?filter=agent_id, GET /experiment-runs?filter=experiment_id in [...],
// and for each run that is not running, its results (see runAggregatesQuery.ts)
// and its cost (see runCostQuery.ts). For the Loop names: GET /evalve/v1/loops?agent_id.
// For each Loop of the experiments: GET /evalve/v1/loops/{loop_id}.
export function ExperimentsTab() {
  const { agentId = "" } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  // The ids of the experiments whose runs show.
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (id: string) => setOpen((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  // While a Loop of the list runs, it starts new runs and experiments that no
  // run on screen is waiting for, so the lists poll with the Loop. Set from the
  // Loop details below, which need the experiments first.
  const [loopRunning, setLoopRunning] = useState(false);
  const experiments = useQuery({ queryKey: ["experiments", agentId], queryFn: () => listExperiments(agentId), refetchInterval: loopRunning ? LOOP_POLL_MS : false });
  const ids = useMemo(() => experiments.data?.map((e) => e.id) ?? [], [experiments.data]);
  const runs = useQuery({
    queryKey: ["experiment-runs", ids],
    queryFn: () => listExperimentRuns(ids),
    enabled: ids.length > 0,
    refetchInterval: (q) => runsPollInterval(loopRunning, q.state.data),
  });

  // Without the Loop list (it loads, or it failed), a backend Loop shows the start of its id.
  const loops = useQuery(allLoopsQuery(agentId));

  const labels = useMemo(() => experimentLabels(experiments.data ?? [], loops.data), [experiments.data, loops.data]);
  // The Loop of each experiment that belongs to one. Each Loop loads once,
  // with the query and the poll of the experiment page.
  const loopOf = useMemo(() => new Map((experiments.data ?? []).flatMap((e) => { const of = backendLoopOf(e.name); return of ? [[e.id, of] as const] : []; })), [experiments.data]);
  const loopIds = useMemo(() => [...new Set([...loopOf.values()].map((o) => o.loopId))], [loopOf]);
  const loopDetails = useQueries({ queries: loopIds.map((id) => ({ ...loopQuery(id), refetchInterval: (q: { state: { data?: Parameters<typeof loopDetailPollInterval>[0] } }) => loopDetailPollInterval(q.state.data, false) })) });
  const anyLoopRunning = loopDetails.some((q) => q.data?.status === "running");
  // When the last running Loop stops, its final run may have started and ended
  // between two reads of the runs, while the Loop's score already counts it:
  // read the experiments and the runs one last time.
  const queryClient = useQueryClient();
  const wasLoopRunning = useRef(false);
  useEffect(() => {
    if (wasLoopRunning.current && !anyLoopRunning) {
      void queryClient.invalidateQueries({ queryKey: ["experiments", agentId] });
      void queryClient.invalidateQueries({ queryKey: ["experiment-runs"] });
    }
    wasLoopRunning.current = anyLoopRunning;
    setLoopRunning(anyLoopRunning);
  }, [anyLoopRunning, agentId, queryClient]);
  const tabLoopOf = (experimentId: string): TabLoop => {
    const of = loopOf.get(experimentId);
    if (!of) return { kind: "none" };
    const q = loopDetails[loopIds.indexOf(of.loopId)];
    if (q?.data) return { kind: "ready", loop: q.data, experiment: of.experiment };
    return q?.isError ? { kind: "error" } : { kind: "loading" };
  };
  // The runs of each experiment, oldest first. The last one is the latest run.
  const runsOf = useMemo(() => runsByExperiment(runs.data ?? []), [runs.data]);
  const finishedRuns = useMemo(() => (runs.data ?? []).filter((r) => r.status !== "running"), [runs.data]);

  const aggs = useQueries({ queries: finishedRuns.map((run) => runAggregatesQuery(run)) });
  const aggregatesOf = new Map<string, EvalAggregate[]>();
  finishedRuns.forEach((run, i) => {
    const d = aggs[i]?.data;
    if (d) aggregatesOf.set(run.id, d);
  });

  const costQueries = useQueries({ queries: finishedRuns.map((run) => runCostQuery(run)) });
  // Per run: its cost, or null when it has none. No entry while the cost
  // loads, and none when the request failed: `costFailed` has that run.
  const costs = new Map<string, string | null>();
  const costFailed = new Set<string>();
  finishedRuns.forEach((run, i) => {
    const q = costQueries[i];
    if (q?.isSuccess) costs.set(run.id, q.data ?? null);
    else if (q?.isError) costFailed.add(run.id);
  });

  const preview = useEmptyPreview().on;
  const latestCreated = (e: Experiment) => runsOf.get(e.id)?.at(-1)?.created ?? e.created;
  const list = (preview ? [] : (experiments.data ?? []))
    .filter((e) => labelMatches(labels.get(e.id)!, e, search))
    .sort((a, b) => latestCreated(b).localeCompare(latestCreated(a)));

  return (
    <div className="tab-page">
      <div className="toolbar">
        <div className="toolbar-left">
          <label className="search-field">
            <Search size={16} aria-hidden className="search-icon" />
            <input
              className="ev-input search-input"
              type="search"
              placeholder="Search experiments"
              aria-label="Search experiments"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        <div className="toolbar-right">
          <Button
            variant="outline"
            icon={RefreshCw}
            onClick={() => {
              experiments.refetch();
              runs.refetch();
              // A Loop that failed to load does not retry or poll by itself.
              for (const q of loopDetails) void q.refetch();
            }}
            disabled={experiments.isFetching}
          >
            Refresh
          </Button>
        </div>
      </div>

      {experiments.isError ? (
        <Alert variant="destructive" title="Could not load experiments">
          {experiments.error.message}
        </Alert>
      ) : null}

      {experiments.isSuccess && (preview || experiments.data.length === 0) ? (
        <div className="empty-state">
          <FlaskConical size={24} aria-hidden />
          <p className="empty-title">No experiments yet</p>
          <p className="empty-text">An experiment replays a cohort of sessions with one change, then scores the results.</p>
        </div>
      ) : null}

      {list.length > 0 ? (
        <div className="table-card">
          <table className="data-table experiments-table">
            <colgroup>
              <col />
              <col className="experiment-changes-col" />
              <col className="experiment-runs-col" />
              <col className="experiment-reliability-col" />
              <col className="experiment-cost-col" />
              <col className="experiment-last-run-col" />
              <col className="experiment-actions-col" />
            </colgroup>
            <thead>
              <tr>
                <th>Experiment</th>
                <th>Changes</th>
                <th className="num">Runs</th>
                <th title="The Loop's score for this experiment, as on the Loop page">Reliability</th>
                <th className="num" title={REPLAY_COST_TITLE}>
                  Replay cost
                </th>
                <th>Last run</th>
                <th aria-label="Runs of the experiment" />
              </tr>
            </thead>
            <tbody>
              {list.map((e) => {
                const label = labels.get(e.id)!;
                const experimentRuns = runsOf.get(e.id) ?? [];
                const latest = experimentRuns.at(-1);
                const finished = experimentRuns.filter((r) => r.status !== "running");
                const tabLoop = tabLoopOf(e.id);
                // The latest run with results, for the failures under the score.
                const latestDone = finished.at(-1);
                const latestAggregates = latestDone ? aggregatesOf.get(latestDone.id) : undefined;
                const latestLine = latestDone ? tabRunLine(tabLoop, latestDone.id, latestAggregates, latestDone.status) : null;
                const limitNote = latestDone && latestAggregates ? replayLimitNote(casesListed(latestAggregates), latestDone.progress.total) : null;
                const costsLoaded = finished.every((r) => costs.has(r.id));
                // A total without one of the runs would be too low, so one failed request means no total.
                const costMissing = finished.some((r) => costFailed.has(r.id));
                const isOpen = experimentRuns.length > 0 && open.includes(e.id);
                const runsId = `experiment-${e.id}-runs`;
                return (
                  <Fragment key={e.id}>
                    <tr className="clickable-row" tabIndex={0} onClick={() => navigate(e.id)} onKeyDown={(ev) => ev.key === "Enter" && navigate(e.id)}>
                      <td>
                        <div className="exp-cell">
                          <span className="exp-name" title={label.kitaruName}>
                            {label.name}
                          </span>
                          {label.description ? <span className="exp-desc">{label.description}</span> : null}
                        </div>
                      </td>
                      <td>
                        <ChangeChips experiment={e} />
                      </td>
                      <td className="num mono">{experimentRuns.length}</td>
                      <td>
                        {tabLoop.kind === "none" && !latest ? (
                          <span className="muted">Never run</span>
                        ) : tabLoop.kind === "none" && latest?.status === "running" ? (
                          <span className="muted">Running…</span>
                        ) : (
                          <ReliabilityCell tabLoop={tabLoop} latestLine={latestLine} limitNote={limitNote} />
                        )}
                      </td>
                      <td className="num mono">
                        {finished.length === 0 ? (
                          "—"
                        ) : costMissing ? (
                          <span className="muted" title="The cost of a run could not be loaded, so there is no total">
                            {COST_NOT_LOADED}
                          </span>
                        ) : costsLoaded ? (
                          formatCost(totalCost(finished.map((r) => costs.get(r.id))))
                        ) : (
                          <span className="muted">…</span>
                        )}
                      </td>
                      <td className="muted" title={formatDateTime(latest?.created)}>
                        {latest ? formatRelative(latest.created) : "—"}
                      </td>
                      <td>
                        {experimentRuns.length > 0 ? (
                          <button
                            type="button"
                            className="text-button rs-toggle"
                            aria-expanded={isOpen}
                            aria-controls={runsId}
                            aria-label={`${isOpen ? "Hide" : "Show"} runs of ${label.name}`}
                            onClick={(ev) => {
                              // The row opens the experiment page. The button only opens the runs.
                              ev.stopPropagation();
                              toggle(e.id);
                            }}
                            onKeyDown={(ev) => ev.stopPropagation()}
                          >
                            {isOpen ? "Hide runs" : "Show runs"}
                            <ChevronDown size={14} aria-hidden className={isOpen ? "chev open" : "chev"} />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr id={runsId} className="exp-runs-row">
                        <td colSpan={COLUMNS}>
                          <div className="exp-runs">
                            {experimentRuns.map((run) => (
                              <RunLine key={run.id} experimentId={e.id} run={run} tabLoop={tabLoop} />
                            ))}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

// The Reliability cell of an experiment: for an experiment of a Loop, its
// reliability score as the Loop page shows it ("67%", or "Run 2 of 4" before
// it has one) and the change from the control experiment; "—" for an
// experiment with no Loop, and "—" with "Loop not available" when its Loop
// did not load. Under it, the evaluators that failed a case in the latest run. `limitNote` is for a run with more replays than the dashboard loads.
function ReliabilityCell({ tabLoop, latestLine, limitNote }: { tabLoop: TabLoop; latestLine: TabRunLine | null; limitNote: string | null }) {
  if (tabLoop.kind === "loading") return <span className="muted">…</span>;
  const reliability = tabLoop.kind === "ready" ? experimentReliability(tabLoop.loop, tabLoop.experiment) : null;
  const failures = latestLine?.kind === "line" ? latestRunText(latestLine.line) : null;
  return (
    <div className="latest-result stacked">
      <span className="pass-rate compact">
        <span className="latest-rate">{reliability?.cell ?? "—"}</span>
        {reliability?.controlPoints != null ? <Delta points={reliability.controlPoints} versus="vs control" title={CONTROL_DELTA_TITLE} /> : null}
      </span>
      {tabLoop.kind === "error" ? <span className="muted small">{LOOP_NOT_AVAILABLE}</span> : null}
      {failures ? <span className="muted small">{failures}</span> : null}
      {limitNote ? (
        <span className="muted small" title={REPLAY_LIMIT_TITLE}>
          {limitNote}
        </span>
      ) : null}
    </div>
  );
}

// One run of an open experiment: a link to the run, its status, its cost, and
// its results: the run line (see tabRunLine), then each evaluator.
function RunLine({ experimentId, run, tabLoop }: { experimentId: string; run: ExperimentRun; tabLoop: TabLoop }) {
  const running = run.status === "running";
  const aggregates = useQuery({ ...runAggregatesQuery(run), enabled: !running });
  const cost = useQuery({ ...runCostQuery(run), enabled: !running });
  const view = running || aggregates.isError ? null : tabRunLine(tabLoop, run.id, aggregates.data, run.status);
  // A run of a running Loop that the Loop has not collected yet: the words of the Loop page.
  const loopRunning = tabLoop.kind === "ready" ? loopRunningText(tabLoop.loop, tabLoop.experiment, run.id) : null;
  const limitNote = aggregates.data ? replayLimitNote(casesListed(aggregates.data), run.progress.total) : null;
  const when = run.ended_at ?? run.created;
  const confirmation = view?.kind === "line" ? view.line.confirmation : view?.kind === "loading" && view.confirmation;
  return (
    <div className="exp-run">
      <span className="exp-run-name">
        <Link to={`${experimentId}?run=${run.number}`} className="inline-link">
          Run #{run.number}
        </Link>
        {confirmation ? <span className="rs-kind rs-run-tag">Confirmation</span> : null}
      </span>
      <StatusLabel status={runStatus(run.status)} />
      <span className="muted" title={formatDateTime(when)}>
        {formatRelative(when)}
      </span>
      <span className="mono muted" title={REPLAY_COST_TITLE}>
        {running || cost.isPending ? "…" : cost.isError ? COST_NOT_LOADED : formatCost(cost.data)}
      </span>
      <div className="exp-run-results">
        {loopRunning && (running || !view || view.kind === "loading") ? (
          <span className="muted">{loopRunning}</span>
        ) : running ? (
          <span className="muted">Running…</span>
        ) : aggregates.isError ? (
          <span className="muted">Could not load the results of this run</span>
        ) : !view || view.kind === "loading" ? (
          <span className="muted">…</span>
        ) : view.kind === "message" ? (
          <span className="muted">{view.text}</span>
        ) : hasNoResults(view.line) ? (
          // The note says why the Loop's numbers are not here.
          <span className="muted">{["No results", ...(view.note ? [view.note] : [])].join(" · ")}</span>
        ) : (
          <>
            <span className="exp-run-overall">
              {[view.line.text, ...view.line.notes].join(" · ")}
              {view.line.detail ? <span className="muted"> · {view.line.detail}</span> : null}
              {view.note ? <span className="muted"> · {view.note}</span> : null}
            </span>
            {limitNote ? (
              <span className="muted" title={REPLAY_LIMIT_TITLE}>
                {limitNote}
              </span>
            ) : null}
            <span className="exp-run-evaluators">
              {view.line.evaluators.map((ev) => (
                <span key={ev.key} className="exp-run-evaluator">
                  <span className="mono">{ev.name}</span>
                  <PassRate passed={ev.counts.passed} scored={ev.counts.scored} baselinePoints={ev.baselinePoints} compact />
                </span>
              ))}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function ChangeChips({ experiment }: { experiment: Experiment }) {
  const fields = changedFields(experiment.override);
  if (fields.length === 0) return <span className="muted">Baseline, no changes</span>;
  return (
    <span className="chip-row">
      {fields.map((f) => (
        <span key={f.key} className="change-chip">
          {f.label}
        </span>
      ))}
    </span>
  );
}
