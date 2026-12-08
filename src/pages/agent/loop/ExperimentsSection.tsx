import { Fragment, useId, useState, type SyntheticEvent, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Link, useParams } from "react-router";
import { ChevronDown, CircleHelp, GitCompareArrows } from "lucide-react";
import { Badge, Button, Checkbox } from "../../../design-system/components";
import { evidenceWarning, type EvaluatorColumn, type ExperimentRow, type ExperimentsView, type SessionSquare } from "../../../lib/loopExperiments";
import { experimentName } from "../../../lib/loops";

// The Experiments section of a backend Loop: one row for each Experiment, which
// opens to one row for each of its Runs. The view model (`experimentsSection`
// in loopExperiments.ts) makes all the text from the Loop detail. This
// component only lays it out. A Skill Loop has the Results table (ResultsSection.tsx).
// `open`: the Experiments whose Runs show; all closed at first. The page keeps
// it, as it loads the evidence of the Runs that show. `evidenceFailed`: the
// number of those Runs whose evidence could not load.
export function ExperimentsSection({
  view,
  attempts,
  open,
  onOpenChange,
  evidenceFailed,
  selected,
  onSelectionChange,
  onCompare,
}: {
  view: ExperimentsView;
  attempts: number;
  open: number[];
  onOpenChange: Dispatch<SetStateAction<number[]>>;
  evidenceFailed: number;
  selected: number[];
  onSelectionChange: (selection: number[]) => void;
  onCompare: (selection: number[]) => void;
}) {
  const { agentId = "", loopId = "" } = useParams();
  const toggle = (n: number) => onOpenChange((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]));
  const selection = view.rows.map((row) => row.number).filter((number) => selected.includes(number));
  const canCompare = selection.length === 2;

  return (
    <section className="panel" aria-label="Experiments">
      <div className="panel-head">
        <h3 className="panel-title">Experiments</h3>
        <Button variant="outline" size="sm" icon={GitCompareArrows} disabled={!canCompare} onClick={() => onCompare(selection)}>
          Compare experiments
        </Button>
      </div>

      <div className="rs-legend" aria-label="Session colors">
        {view.squareLegend.map((entry) => (
          <span key={entry.state}>
            <span className={`rs-square ${entry.state}`} aria-hidden /> {entry.label}
          </span>
        ))}
      </div>
      {evidenceFailed ? <p className="field-hint field-hint-warning">{evidenceWarning(evidenceFailed)}</p> : null}
      <div className="results-wrap" role="region" aria-label="Experiment results" tabIndex={0}>
        <table className="results-table">
          <thead>
            <tr>
              <th aria-label="Select experiments to compare" />
              <th>Experiment</th>
              <th>
                <ColumnHelp label="Reliability score" helpLabel="What is Reliability score?">
                  How likely a session is to pass {attempts === 1 ? "one attempt" : `all ${attempts} attempts`}, averaged across the sessions scored.
                </ColumnHelp>
              </th>
              <th>
                <ColumnHelp label="Sessions" helpLabel="What do the session colors mean?">
                  <span className="session-color-key">
                    {view.legend.map((entry) => (
                      <span key={entry.state}>
                        <span className={`rs-square ${entry.state}`} aria-hidden />
                        {entry.state === "no-group" ? "Waiting for enough Runs" : entry.label}
                      </span>
                    ))}
                  </span>
                </ColumnHelp>
              </th>
              <th>State</th>
              <th aria-label="Runs of the Experiment" />
            </tr>
          </thead>
          <tbody>
            {view.rows.map((row) => {
              const canOpen = row.runs.length > 0;
              const isOpen = canOpen && open.includes(row.number);
              const runIds = row.runs.map((r) => `experiment-${row.number}-run-${r.number}`);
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
                      <ExperimentCell to={`/agents/${agentId}/loop/${loopId}/experiments/${row.number}`} row={row} />
                    </td>
                    <td className="rs-rate">
                      <span className={row.meanTone ? `reliability-${row.meanTone}` : undefined}>{row.mean}</span>
                      {row.confirmation ? <div className="rs-run-detail">Confirmation <span className={row.confirmation.tone ? `reliability-${row.confirmation.tone}` : undefined}>{row.confirmation.score}</span></div> : null}
                      {row.rounding ? <div className="rs-run-detail reliability-rounding">{row.rounding}</div> : null}
                    </td>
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
                        {canOpen ? (
                          <button type="button" className="text-button rs-toggle" aria-expanded={isOpen} aria-controls={runIds.join(" ")} aria-label={`${isOpen ? "Hide" : "Show"} runs of ${experimentName(row.number, "inline")}`} onClick={() => toggle(row.number)}>
                            {isOpen ? "Hide runs" : "Show runs"}
                            <ChevronDown size={14} aria-hidden className={isOpen ? "chev open" : "chev"} />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {isOpen
                    ? row.runs.map((run, i) => (
                        <Fragment key={run.number}>
                          {run.confirmation && !row.runs[i - 1]?.confirmation ? (
                            <tr className="rs-run rs-confirmation-heading">
                              <td className="rs-run-name" colSpan={6}>Confirmation runs</td>
                            </tr>
                          ) : null}
                          <tr id={runIds[i]} className="rs-run rs-experiment-run">
                            <td className="rs-run-name" colSpan={2}>{run.name}</td>
                            <td>
                              {run.text}
                              {run.detail ? <p className="rs-run-detail">{run.detail}</p> : null}
                            </td>
                            <td colSpan={3}>
                              <RunEvaluators columns={run.evaluators} />
                            </td>
                          </tr>
                        </Fragment>
                      ))
                    : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ColumnHelp({ label, helpLabel, children }: { label: string; helpLabel: string; children: ReactNode }) {
  const id = useId();
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const show = (event: SyntheticEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const left = Math.max(8, Math.min(box.left, window.innerWidth - 248));
    setPosition(window.innerHeight - box.bottom < 160 && box.top >= 160
      ? { bottom: window.innerHeight - box.top + 4, left }
      : { top: box.bottom + 4, left });
  };
  const hide = () => setPosition(null);
  return (
    <span className="loop-column-help" onMouseLeave={hide}>
      {label}
      <button type="button" className="text-button" aria-label={helpLabel} aria-describedby={id}
        onMouseEnter={show} onFocus={show} onClick={show} onBlur={hide}
        onKeyDown={(event) => { if (event.key === "Escape") hide(); }}>
        <CircleHelp size={14} aria-hidden />
      </button>
      <span id={id} role="tooltip" className="ev-tooltip rs-tip loop-column-tooltip" hidden={!position} style={position ?? undefined}>
        {children}
      </span>
    </span>
  );
}

function ExperimentCell({ to, row }: { to: string; row: ExperimentRow }) {
  const edit = row.detail.edit;
  return (
    <div className="rs-backend-name">
      <span className="rs-name-line">
        <Link to={to} className="inline-link">{row.name}</Link>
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
