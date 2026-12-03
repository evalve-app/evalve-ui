// The Experiments section of a backend Loop: one row for each Experiment, which
// opens to one row for each of its Runs. Every number and every square comes
// from the Loop detail of the Evalve backend (ADR 0010). This file only puts
// them into words: it has no rule of its own. Kitaru gives only the names and
// the order of the cases. The Skill Loop keeps its Results table (`resultsTable`
// in loopResults.ts).
import type { LoopDetail, RunDetail } from "../api/evalve";
import { meanText } from "./format";
import type { CaseInfo } from "./loopResults";
import { caseName } from "./experiments";
import { experimentName, lapSummary } from "./loops";

type Experiment = LoopDetail["experiments"][number];
type Session = Experiment["sessions"][number];
type Run = Experiment["runs"][number];
type RunSession = NonNullable<Run["result"]>["sessions"][number];

export type ExperimentsInput = {
  loop: LoopDetail;
  cases: CaseInfo[]; // the cases of the cohort in case order; empty while they load
  // The Runs whose evidence has loaded: the Runs that "Show runs" shows (see `shownRuns`).
  // Their squares link to the result sessions.
  evidence?: RunDetail[];
};

// What the square of a session shows: its group, "not-counted" (grey) when no
// evaluator applies to it, or "no-group" (an empty outline) when it counts and
// the Experiment does not have its first n complete Runs yet.
export type SessionSquareState = "pass" | "inconsistent" | "fail" | "not-counted" | "no-group";

// One session of the cohort in one Experiment. `label` names the case and its group.
export type SessionSquare = { sessionId: string; state: SessionSquareState; label: string };

// What the square of one session and one evaluator in a Run shows.
export type RunSquareState = "pass" | "fail" | "not-counted" | "unscored";

// One session of the cohort in one Run, for one evaluator. `resultSessionId` is
// the session of its replay, for the link; null until the evidence of the Run loads.
export type RunSquare = { sessionId: string; state: RunSquareState; label: string; resultSessionId: string | null };

// The column of one gating evaluator in a Run row.
export type EvaluatorColumn = {
  ref: string; // "policy@1", the key of the evaluation
  name: string; // "policy"
  removed: string | null; // why the column has no squares
  squares: RunSquare[]; // in case order
};

// One Run of an Experiment, in the open row. A Run has no colour (see "Run" in GLOSSARY.md).
export type RunRow = {
  number: number;
  name: string; // "Run #1"
  runId: string | null; // the Kitaru run; null until the Run starts
  text: string; // "17 of 20 sessions passed", "Incomplete", or "Running" while the Run has no result
  detail: string | null; // why a Run is incomplete
  confirmation: boolean; // Runs n+1 to 2n: after the first n complete Runs
  evaluators: EvaluatorColumn[]; // one for each gating evaluator
};

// What an Experiment opens to show, next to "Show runs". sc-659 adds the
// prompt and the model, the diff against the base, the sessions that did
// worse, the cost of each session and the removed evaluators here.
export type ExperimentDetail = {
  // The field that the Experiment changed: "System prompt", or "Model" with the
  // proposed model as a tooltip. Null for the Control Experiment.
  edit: { label: string; title: string | null } | null;
};

// The badge of an Experiment's state. `tone` is a Badge variant.
export type ExperimentBadge = { label: string; tone: "success" | "info" | "warning" | "neutral"; title: string };

export type ExperimentRow = {
  number: number;
  name: string; // "Control", or the number of a later Experiment
  experimentId: string | null; // the Kitaru experiment, for the link; null until the backend makes it
  mean: string; // "0.82", "0.91 · confirmed 0.88", or "Run 2 of 5" while the Experiment has no mean
  base: string | null; // "Base: Experiment 1"; null for the Control Experiment
  change: string; // the reason for the change
  badge: ExperimentBadge | null; // null: the Control Experiment that is complete
  winner: boolean; // the Experiment passed: "★ Winner"
  baseTag: { label: string; title: string } | null; // while the Loop runs: the next change builds on this Experiment
  sessions: SessionSquare[]; // the "Sessions" column, in case order
  runs: RunRow[]; // what "Show runs" lists, in number order
  detail: ExperimentDetail;
};

export type ExperimentsView = {
  rows: ExperimentRow[]; // in number order
  legend: { state: SessionSquareState; label: string }[];
  runLegend: { state: RunSquareState; label: string }[]; // the squares of the Run rows
};

// What the Loop knows that each row needs.
type Context = {
  loop: LoopDetail;
  caseName: (id: string) => string; // the id while the cases load
  casePlace: (id: string) => number; // the place in case order; a session with no case goes last
  n: number | null; // Runs in a set of an Experiment, from the Loop settings
  evaluators: string[]; // the refs of the gating evaluators, "name@version", with the removed ones
  removed: Set<string>; // the refs of the evaluators removed after the Control Experiment
  resultSessions: (experiment: number, run: number) => Map<string, string | null>; // empty until the evidence of the Run loads
  base: number | null; // the Experiment that gets the Base tag; null once the Loop ended
};

const CONTROL = "Control Experiment";

const BADGE: Record<Experiment["state"], ExperimentBadge> = {
  running: { label: "Running", tone: "neutral", title: "The Experiment does not have its first n complete Runs yet" },
  confirming: { label: "Confirming", tone: "info", title: "The mean reached the target, and the Experiment gets n confirmation Runs" },
  passed: { label: "Passed", tone: "success", title: "The mean of the confirmation Runs also reached the target" },
  not_passed: { label: "Did not hold in confirmation", tone: "neutral", title: "The mean reached the target, but the mean of the confirmation Runs did not" },
  complete: { label: "Below target", tone: "neutral", title: "The mean did not reach the target" },
  incomplete: { label: "Incomplete", tone: "warning", title: "Two incomplete Runs in a row ended the Experiment" },
};

const GROUP: Record<NonNullable<Session["group"]>, { state: SessionSquareState; label: string }> = {
  consistent_pass: { state: "pass", label: "Consistent pass" },
  inconsistent: { state: "inconsistent", label: "Inconsistent" },
  consistent_fail: { state: "fail", label: "Consistent fail" },
};
const NOT_COUNTED = { state: "not-counted", label: "Not counted" } as const;
const NO_GROUP = { state: "no-group", label: "No group yet" } as const;

const EDIT_LABEL: Record<string, string> = { system_prompt: "System prompt", model: "Model" };

const BASE_TAG = { label: "Base", title: "The next change builds on this Experiment" };

const completeRuns = (e: Experiment) => e.runs.filter((r) => r.result?.outcome === "complete").length;

// The mean, with the confirmation mean when there is one. With no mean yet,
// the Run of the first n complete Runs that runs now: an incomplete Run gets a
// retry, so it does not count. An Experiment that ended with no mean shows its
// complete Runs.
function meanCell(e: Experiment, n: number | null): string {
  if (e.mean == null) {
    const x = completeRuns(e) + (e.state === "running" ? 1 : 0);
    return n == null ? `Run ${x}` : `Run ${Math.min(x, n)} of ${n}`;
  }
  return e.confirmation_mean == null ? meanText(e.mean) : `${meanText(e.mean)} · confirmed ${meanText(e.confirmation_mean)}`;
}

// The badge of the state. The Control Experiment has no target to reach, so it gets no "Below target".
function badge(e: Experiment): ExperimentBadge | null {
  return e.number === 0 && e.state === "complete" ? null : BADGE[e.state];
}

function baseText(e: Experiment): string | null {
  if (e.number === 0 || e.base_experiment == null) return null;
  return `Base: ${e.base_experiment === 0 ? CONTROL : experimentName(e.base_experiment)}`;
}

function sessionSquare(s: Session, ctx: Context): SessionSquare {
  const { state, label } = !s.counts ? NOT_COUNTED : s.group ? GROUP[s.group] : NO_GROUP;
  return { sessionId: s.session_id, state, label: `${ctx.caseName(s.session_id)}: ${label}` };
}

const sessionCount = (count: number) => `${count} ${count === 1 ? "session" : "sessions"}`;

// The square of one session and one evaluator in a Run. A session that the Run
// could not score is hatched in each column, as it made the Run incomplete.
// Else only an evaluation that counts colours it, and then only a pass is
// green: an N/A of an evaluator that applies counts as a fail (see "Applies" in GLOSSARY.md).
function runSquare(s: RunSession, column: { ref: string; name: string }, links: Map<string, string | null>, ctx: Context): RunSquare {
  const [state, text] = runSquareState(s, s.evaluations[column.ref]);
  return { sessionId: s.session_id, state, label: `${ctx.caseName(s.session_id)} · ${column.name}: ${text}`, resultSessionId: links.get(s.session_id) ?? null };
}

function runSquareState(s: RunSession, evaluation: RunSession["evaluations"][string] | undefined): [RunSquareState, string] {
  if (s.result === "unscored") return ["unscored", "No score"];
  if (!evaluation?.counts) return ["not-counted", "Not counted"];
  if (evaluation.passed === true) return ["pass", "Pass"];
  return ["fail", evaluation.n_a ? "N/A, which counts as a fail" : "Fail"];
}

const REMOVED = "Removed after the Control Experiment";

const RUN_LEGEND: ExperimentsView["runLegend"] = [
  { state: "pass", label: "Pass" },
  { state: "fail", label: "Fail, or N/A where the evaluator applies" },
  { state: "not-counted", label: "Not counted" },
  { state: "unscored", label: "No score" },
];

// The column of each gating evaluator in one Run of Experiment `e`. An
// evaluator removed after the Control Experiment did not run in a later Experiment.
function evaluatorColumns(e: Experiment, r: Run, ctx: Context): EvaluatorColumn[] {
  const sessions = [...(r.result?.sessions ?? [])].sort((a, b) => ctx.casePlace(a.session_id) - ctx.casePlace(b.session_id));
  const links = ctx.resultSessions(e.number, r.number);
  return ctx.evaluators.map((ref) => {
    const column = { ref, name: ref.split("@")[0] };
    if (e.number !== 0 && ctx.removed.has(ref)) return { ...column, removed: REMOVED, squares: [] };
    return { ...column, removed: null, squares: sessions.map((s) => runSquare(s, column, links, ctx)) };
  });
}

// One Run row. `confirmation`: the first n complete Runs came before this Run.
function runRow(e: Experiment, r: Run, confirmation: boolean, ctx: Context): RunRow {
  const base = { number: r.number, name: `Run #${r.number}`, runId: r.run_id ?? r.result?.run_id ?? null, confirmation, evaluators: evaluatorColumns(e, r, ctx) };
  const res = r.result;
  if (!res) return { ...base, text: "Running", detail: null };
  if (res.outcome === "complete") return { ...base, text: `${res.passed} of ${sessionCount(res.passed + res.failed)} passed`, detail: null };
  const detail = res.run_error || (res.unscored ? `${sessionCount(res.unscored)} ${res.unscored === 1 ? "has" : "have"} no score` : null);
  return { ...base, text: "Incomplete", detail };
}

// The Run rows of an Experiment, in number order. An incomplete Run gets a
// retry, so the confirmation starts after the first n complete Runs.
function runRows(e: Experiment, ctx: Context): RunRow[] {
  let complete = 0;
  return [...e.runs]
    .sort((a, b) => a.number - b.number)
    .map((r) => {
      const row = runRow(e, r, ctx.n != null && complete >= ctx.n, ctx);
      if (r.result?.outcome === "complete") complete += 1;
      return row;
    });
}

// The field that the Experiment changed, from its proposed edit, or from its
// override for an older Experiment that has no proposed edit (sc-614).
function editLabel(e: Experiment): ExperimentDetail["edit"] {
  if (e.number === 0) return null;
  const edit = e.proposed_edit ?? e.override;
  const keys = Object.keys(edit).filter((k) => EDIT_LABEL[k]);
  if (!keys.length) return null;
  return { label: keys.map((k) => EDIT_LABEL[k]).join(" and "), title: edit.model ?? null };
}

// The detail of one Experiment.
function experimentDetail(e: Experiment): ExperimentDetail {
  return { edit: editLabel(e) };
}

// One Experiment row.
function experimentRow(e: Experiment, ctx: Context): ExperimentRow {
  return {
    number: e.number,
    name: experimentName(e.number, "short"),
    experimentId: e.experiment_id,
    mean: meanCell(e, ctx.n),
    base: baseText(e),
    change: e.number === 0 ? lapSummary(null, 0) : e.change,
    badge: badge(e),
    winner: e.state === "passed",
    baseTag: e.number === ctx.base ? BASE_TAG : null,
    // The backend gives the cohort order, which a stable sort keeps for the sessions with no case.
    sessions: [...e.sessions].sort((a, b) => ctx.casePlace(a.session_id) - ctx.casePlace(b.session_id)).map((s) => sessionSquare(s, ctx)),
    runs: runRows(e, ctx),
    detail: experimentDetail(e),
  };
}

// The view model of the Experiments section of a backend Loop.
export function experimentsSection({ loop, cases, evidence = [] }: ExperimentsInput): ExperimentsView {
  const names = new Map(cases.map((c) => [c.id, c.name]));
  const places = new Map(cases.map((c, i) => [c.id, i]));
  const n = loop.setup.n ?? null;
  // The backend takes a removed evaluator out of the Loop settings when the Loop goes on to a change, and reports it on the Control Experiment.
  const gating = loop.setup.evaluators.map((e) => e.ref);
  const removed = (loop.experiments.find((e) => e.number === 0)?.removed_evaluators ?? []).map((r) => r.evaluator);
  // The result session of each session in a Run, from its evidence. A session with two replays keeps the first.
  const resultSessions = new Map(
    evidence.map((d) => [`${d.experiment_number}:${d.number}`, new Map([...(d.evidence ?? [])].reverse().map((c) => [c.baseline_session_id, c.result_session_id]))]),
  );
  // While the Loop runs, the next change builds on the best Experiment, or on the Control Experiment when no Experiment did better.
  const ctx: Context = {
    loop,
    caseName: (id) => names.get(id) ?? id,
    casePlace: (id) => places.get(id) ?? cases.length,
    n,
    evaluators: [...gating, ...removed.filter((ref) => !gating.includes(ref))],
    removed: new Set(removed),
    resultSessions: (experiment, run) => resultSessions.get(`${experiment}:${run}`) ?? new Map(),
    base: loop.status === "running" ? (loop.best_experiment?.experiment ?? 0) : null,
  };
  const experiments = [...loop.experiments].sort((a, b) => a.number - b.number);
  return {
    rows: experiments.map((e) => experimentRow(e, ctx)),
    legend: [...Object.values(GROUP), NOT_COUNTED, { state: NO_GROUP.state, label: n == null ? NO_GROUP.label : `After ${n} Runs` }],
    runLegend: RUN_LEGEND,
  };
}

// The Runs whose evidence the page loads: each Run with a result of each
// Experiment in `open`, the Experiments that show their Runs. The evidence of a
// Run comes with its result, so a Run with no result has none to load yet.
export function shownRuns(loop: LoopDetail, open: number[]): { experiment: number; run: number }[] {
  return [...loop.experiments]
    .filter((e) => open.includes(e.number))
    .sort((a, b) => a.number - b.number)
    .flatMap((e) => e.runs.filter((r) => r.result).map((r) => ({ experiment: e.number, run: r.number })));
}

// The cases of the cohort of a backend Loop, from its recorded sessions: in the
// order of their number, then by name, each named by its case.
export function cohortCases(sessions: { session: { id: string; name?: string | null; number: number } }[]): CaseInfo[] {
  return sessions
    .map(({ session: s }) => ({ id: s.id, name: caseName(s.name) || `#${s.number}`, number: s.number }))
    .sort((a, b) => a.number - b.number || a.name.localeCompare(b.name))
    .map(({ id, name }) => ({ id, name }));
}
