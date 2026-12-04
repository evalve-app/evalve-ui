import { Fragment, useState, type Dispatch, type SetStateAction } from "react";
import { Link, useParams } from "react-router";
import { ChevronDown, GitCompareArrows } from "lucide-react";
import { Badge, Button, Checkbox } from "../../../design-system/components";
import { evidenceWarning, type EvaluatorColumn, type ExperimentRow, type ExperimentsView, type SessionSquare } from "../../../lib/loopExperiments";
import { experimentName } from "../../../lib/loops";
import { ExperimentDetailPanel } from "./ExperimentDetailPanel";

// The Experiments section of a backend Loop: one row for each Experiment, which
// opens to one row for each of its Runs. The view model (`experimentsSection`
// in loopExperiments.ts) makes all the text from the Loop detail. This
// component only lays it out. A Skill Loop has the Results table (ResultsSection.tsx).
// `open`: the Experiments whose Runs show; all closed at first. The page keeps
// it, as it loads the evidence of the Runs that show. `evidenceFailed`: the
// number of those Runs whose evidence could not load.
export function ExperimentsSection({
  view,
  open,
  onOpenChange,
  evidenceFailed,
  selected,
  onSelectionChange,
  onCompare,
}: {
  view: ExperimentsView;
  open: number[];
  onOpenChange: Dispatch<SetStateAction<number[]>>;
  evidenceFailed: number;
  selected: number[];
  onSelectionChange: (selection: number[]) => void;
  onCompare: (selection: number[]) => void;
}) {
  const { agentId = "" } = useParams();
  const toggle = (n: number) => onOpenChange((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]));
  // The detail loads nothing, so its open state stays here.
  const [openDetail, setOpenDetail] = useState<number[]>([]); // the Experiments whose detail shows; all closed at first
  const toggleDetail = (n: number) => setOpenDetail((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]));
  const selection = view.rows.map((row) => row.number).filter((number) => selected.includes(number));
  const canCompare = selection.length === 2;

  return (
    <section className="panel" aria-label="Experiments">
      <div className="panel-head">
        <div>
          <div className="panel-title">Experiments</div>
          <div className="panel-sub">One row for each Experiment, with its mean pass^k and one square for each session of the cohort.</div>
        </div>
        <Button variant="outline" size="sm" icon={GitCompareArrows} disabled={!canCompare} onClick={() => onCompare(selection)}>
          Compare experiments
        </Button>
      </div>
      <SessionLegend entries={view.legend} />
      {open.length ? (
        <div className="rs-legend" aria-label="The squares of a Run">
          {view.runLegend.map((entry) => (
            <span key={entry.state}>
              <span className={`rs-square ${entry.state}`} aria-hidden /> {entry.label}
            </span>
          ))}
        </div>
      ) : null}
      {evidenceFailed ? <p className="field-hint field-hint-warning">{evidenceWarning(evidenceFailed)}</p> : null}
      <div className="results-wrap">
        <table className="results-table">
          <thead>
            <tr>
              <th aria-label="Select experiments to compare" />
              <th>Experiment</th>
              <th>Mean pass^k</th>
              <th>Sessions</th>
              <th>State</th>
              <th aria-label="Runs of the Experiment" />
            </tr>
          </thead>
          <tbody>
            {view.rows.map((row) => {
              const canOpen = row.runs.length > 0;
              const isOpen = canOpen && open.includes(row.number);
              const runIds = row.runs.map((r) => `experiment-${row.number}-run-${r.number}`);
              const detailOpen = openDetail.includes(row.number);
              const detailId = `experiment-${row.number}-detail`;
              return (
                <Fragment key={row.number}>
                  <tr>
                    <td>
                      <Checkbox
                        aria-label={`Select ${experimentName(row.number)}`}
                        checked={selection.includes(row.number)}
                        disabled={canCompare && !selection.includes(row.number)}
                        onCheckedChange={(checked) => onSelectionChange(checked ? [...selection, row.number] : selection.filter((number) => number !== row.number))}
                      />
                    </td>
                    <td className="rs-experiment">
                      <ExperimentCell agentId={agentId} row={row} />
                    </td>
                    <td className="rs-rate">{row.mean}</td>
                    <td>
                      <SessionSquares squares={row.sessions} />
                    </td>
                    <td>
                      <div className="rs-state-cell">
                        {row.badge ? (
                          <span title={row.badge.title}>
                            <Badge variant={row.badge.tone} dot={row.badge.tone !== "neutral"}>
                              {row.badge.label}
                            </Badge>
                          </span>
                        ) : null}
                        {row.winner ? <span className="winner-mark">★ Winner</span> : null}
                      </div>
                    </td>
                    <td>
                      <div className="rs-toggles">
                        <button type="button" className="text-button rs-toggle" aria-expanded={detailOpen} aria-controls={detailId} aria-label={`${detailOpen ? "Hide" : "Show"} the detail of ${experimentName(row.number, "inline")}`} onClick={() => toggleDetail(row.number)}>
                          {detailOpen ? "Hide detail" : "Show detail"}
                          <ChevronDown size={14} aria-hidden className={detailOpen ? "chev open" : "chev"} />
                        </button>
                        {canOpen ? (
                          <button type="button" className="text-button rs-toggle" aria-expanded={isOpen} aria-controls={runIds.join(" ")} aria-label={`${isOpen ? "Hide" : "Show"} runs of ${experimentName(row.number, "inline")}`} onClick={() => toggle(row.number)}>
                            {isOpen ? "Hide runs" : "Show runs"}
                            <ChevronDown size={14} aria-hidden className={isOpen ? "chev open" : "chev"} />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {detailOpen ? (
                    <tr id={detailId} className="rs-detail-row">
                      <td colSpan={6}>
                        <ExperimentDetailPanel detail={row.detail} />
                      </td>
                    </tr>
                  ) : null}
                  {isOpen
                    ? row.runs.map((run, i) => (
                        <tr key={run.number} id={runIds[i]} className="rs-run">
                          <td className="rs-run-name" colSpan={2}>
                            {run.name}
                            {run.confirmation ? <span className="rs-kind rs-run-tag">Confirmation</span> : null}
                          </td>
                          <td>
                            {run.text}
                            {run.detail ? <p className="rs-run-detail">{run.detail}</p> : null}
                          </td>
                          <td colSpan={3}>
                            <RunEvaluators columns={run.evaluators} />
                          </td>
                        </tr>
                      ))
                    : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="rs-footer">
        "Show detail" shows the field that the Experiment changed, its model and its prompt against its base, and the cost of each session. "Show runs" lists each Run of the Experiment, with how many sessions passed and one square for each session and each gating evaluator. A square opens the result session of its replay in a new tab. A session to which no evaluator applies is in neither count.
      </p>
    </section>
  );
}

// The name of the Experiment, a link to its Kitaru experiment once there is
// one, then the Base tag, the field that it changed, its base and its change.
function ExperimentCell({ agentId, row }: { agentId: string; row: ExperimentRow }) {
  const edit = row.detail.edit;
  return (
    <div className="rs-backend-name">
      <span className="rs-name-line">
        {row.experimentId ? (
          <Link to={`/agents/${agentId}/experiments/${row.experimentId}`} className="inline-link">
            {row.name}
          </Link>
        ) : (
          <span>{row.name}</span>
        )}
        {row.baseTag ? (
          <span title={row.baseTag.title}>
            <Badge variant="teal">{row.baseTag.label}</Badge>
          </span>
        ) : null}
      </span>
      {edit ? (
        <span className="rs-kind" title={edit.title ?? undefined}>
          {edit.label}
        </span>
      ) : null}
      {row.base ? <span className="rs-base">{row.base}</span> : null}
      <span className="rs-change" title={row.change}>
        {row.change}
      </span>
    </div>
  );
}

export function SessionLegend({ entries }: { entries: ExperimentsView["legend"] }) {
  return (
    <div className="rs-legend">
      {entries.map((entry) => (
        <span key={entry.state}>
          <span className={`rs-square ${entry.state}`} aria-hidden /> {entry.label}
        </span>
      ))}
    </div>
  );
}

// One square for each session of the cohort.
export function SessionSquares({ squares }: { squares: SessionSquare[] }) {
  if (!squares.length) return <span className="muted">—</span>;
  return (
    <div className="rs-squares">
      {squares.map((sq) => (
        <span key={sq.sessionId} className={`rs-square ${sq.state}`} role="img" title={sq.label} aria-label={sq.label} />
      ))}
    </div>
  );
}

// One column for each gating evaluator of a Run, with one square for each
// session. A square links to the result session of its replay once the
// evidence of the Run loads.
function RunEvaluators({ columns }: { columns: EvaluatorColumn[] }) {
  return (
    <div className="rs-run-evaluators">
      {columns.map((col) => (
        <div key={col.ref} className="rs-run-evaluator">
          <span className="rs-run-evaluator-name" title={col.ref}>
            {col.name}
          </span>
          {col.removed ? (
            <span className="rs-run-detail">{col.removed}</span>
          ) : col.squares.length ? (
            <div className="rs-squares">
              {col.squares.map((sq) =>
                sq.resultSessionId ? (
                  <Link key={sq.sessionId} to={`/sessions/${sq.resultSessionId}`} target="_blank" rel="noreferrer" className={`rs-square ${sq.state}`} title={sq.label} aria-label={sq.label} />
                ) : (
                  <span key={sq.sessionId} className={`rs-square ${sq.state}`} role="img" title={sq.label} aria-label={sq.label} />
                ),
              )}
            </div>
          ) : (
            <span className="muted">—</span>
          )}
        </div>
      ))}
    </div>
  );
}
