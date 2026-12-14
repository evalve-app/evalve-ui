// The Experiments section of a backend Loop: one row for each Experiment, which
// opens to one row for each of its Runs. Every number and every square comes
// from the Loop detail of the Evalve backend (ADR 0010). This file only puts
// them into words: it has no rule of its own. Kitaru gives only the names and
// the order of the cases. The Skill Loop keeps its Results table (`resultsTable`
// in loopResults.ts).
import type { LoopDetail, RunDetail } from "../api/evalve";
import { cachedPromptDiff, type PromptDiff } from "./diff";
import { formatCost } from "./format";
import { compareDecimal, loopTarget, reachesAfterRounding, reliabilityPercent, reliabilityRoundingNote, reliabilityTone, requiresPerfectCandidate } from "./loopTarget";
import type { CaseInfo } from "./loopResults";
import { caseName } from "./experiments";
import { runCount } from "./loopEnd";
import { CHANGE_FIELD_LABELS, experimentName, lapSummary, type ChangeField } from "./loops";

type Experiment = LoopDetail["experiments"][number];
type Session = Experiment["sessions"][number];
type Run = Experiment["runs"][number];
type RunSession = NonNullable<Run["result"]>["sessions"][number];
// The result of one session in a Run, as a square reads it: from the result of
// a collected Run, or a Provisional result of the open Run.
export type SessionResult = Pick<RunSession, "session_id" | "result" | "evaluations">;
// A session that gets a square in a Run. `result` is null while it is pending.
type SquareSession = { id: string; result: SessionResult | null };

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

// What the square of one session and one evaluator in a Run shows. "pending"
// (an empty outline): the open Run has no Provisional result for the session yet.
export type RunSquareState = "pass" | "fail" | "not-counted" | "unscored" | "pending";

// One session of the cohort in one Run, for one evaluator. `resultSessionId` is
// the session of its replay, for the link; null until the evidence of the Run
// loads, and for each square of the open Run, which has no evidence.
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
  // "17 of 20 sessions passed", "Incomplete", or while the Run has no result:
  // "Running", or "Running, 4 of 20 sessions scored" with Provisional results.
  text: string;
  detail: string | null; // why a Run is incomplete
  confirmation: boolean; // Runs n+1 to 2n: after the first n complete Runs
  evaluators: EvaluatorColumn[]; // one for each gating evaluator
};

// The prompt of an Experiment, against the prompt of its base.
export type DetailPrompt =
  // The prompt changed. The panel builds the diff when it opens (`promptDiffOf`):
  // a long prompt costs nothing while its detail is closed.
  | { kind: "diff"; before: string; after: string }
  // The prompt with no diff: the Control Experiment's, one that did not change,
  // or one whose base prompt is not known. `note` says why there is no diff.
  | { kind: "full"; text: string; note: string | null }
  // The backend does not know the prompt.
  | { kind: "unknown"; note: string };

// What an Experiment opens to show, next to "Show runs".
export type ExperimentDetail = {
  base: { name: string; rationale: string | null } | null;
  // The field that the Experiment changed: "System prompt", or "Model" with the
  // proposed model as a tooltip. Null for the Control Experiment.
  edit: { label: string; title: string | null } | null;
  prompt: DetailPrompt;
  model: string; // the model, "old → new" when it changed, or a note when it is not known
  // "Sessions that did worse": each session that passed in fewer of the first n
  // Runs than in the Control Experiment, by case name, in case order. `note`
  // stands in for an empty list. Null for the Control Experiment.
  worse: { sessions: string[]; note: string | null } | null;
  // The recorded cost of each session, in case order: "$0.420 · 6 Runs | Control $0.300 · 5 Runs".
  // The Control Experiment shows its own cost once.
  costs: { sessionId: string; name: string; text: string }[];
  // The Control Experiment only: "Removed: name — reason" for each evaluator that applies to no session.
  removed: string[];
};

// The badge of an Experiment's state. `tone` is a Badge variant.
export type ExperimentBadge = { label: string; tone: "success" | "info" | "warning" | "neutral"; title: string };

export type ExperimentRow = {
  number: number;
  name: string; // "Control", or the number of a later Experiment
  mean: string;
  meanTone: ReturnType<typeof reliabilityTone>;
  confirmation: { score: string; tone: ReturnType<typeof reliabilityTone> } | null;
  rounding: string | null;
  base: string | null; // "Base: Experiment 1"; null for the Control Experiment
  change: string; // the reason for the change
  badge: ExperimentBadge | null; // null: the Control Experiment that is complete
  winner: boolean;
  baseTag: { label: string; title: string } | null; // the backend recommendation when the Loop needs a change
  sessions: SessionSquare[]; // the "Sessions" column, in case order
  runs: RunRow[]; // what "Show runs" lists, in number order
  detail: ExperimentDetail;
};

export type ExperimentsView = {
  rows: ExperimentRow[]; // in number order
  legend: { state: SessionSquareState; label: string }[];
  squareLegend: { state: RunSquareState | "inconsistent"; label: string }[];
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
  baseTagged: number | null; // the recommended Base when the Loop needs a change
  experiment: (n: number) => Experiment | undefined; // an Experiment of the Loop by its number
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

// The fields that the detail shows, and so the fields that an edit label names.
const EDIT_FIELDS = ["system_prompt", "model"] as const satisfies readonly ChangeField[];
type EditField = (typeof EDIT_FIELDS)[number];

const BASE_TAG = { label: "Suggested base", title: "The backend recommends this Experiment as the Base for the next change." };

const completeRuns = (e: Experiment) => e.runs.filter((r) => r.result?.outcome === "complete").length;

// The initial reliability score. With no mean yet,
// the Run of the first n complete Runs that runs now: an incomplete Run gets a
// retry, so it does not count. An Experiment that ended with no mean shows its
// complete Runs. The Experiments tab shows it too (ExperimentsTab.tsx).
export function meanCell(e: Experiment, n: number | null): string {
  if (e.mean == null) {
    const x = completeRuns(e) + (e.state === "running" ? 1 : 0);
    return n == null ? `Run ${x}` : `Run ${Math.min(x, n)} of ${n}`;
  }
  return reliabilityPercent(e.mean);
}

// The badge of the state. The Control Experiment has no target to reach, so it gets no "Below target".
function badge(e: Experiment): ExperimentBadge | null {
  return e.number === 0 && e.state === "complete" ? null : BADGE[e.state];
}

function baseName(e: Experiment): string | null {
  if (e.number === 0 || e.base_experiment == null) return null;
  return e.base_experiment === 0 ? CONTROL : experimentName(e.base_experiment);
}

function baseText(e: Experiment): string | null {
  const name = baseName(e);
  return name ? `Base: ${name}` : null;
}

function sessionSquare(s: Session, ctx: Pick<Context, "caseName">): SessionSquare {
  const { state, label } = !s.counts ? NOT_COUNTED : s.group ? GROUP[s.group] : NO_GROUP;
  return { sessionId: s.session_id, state, label: `${ctx.caseName(s.session_id)}: ${label}` };
}

// Sessions in case order; `id` gives the session of an item. The backend gives
// the cohort order, which a stable sort keeps for the sessions with no case.
function inCaseOrder<T>(items: readonly T[], ctx: Pick<Context, "casePlace">, id: (item: T) => string): T[] {
  return [...items].sort((a, b) => ctx.casePlace(id(a)) - ctx.casePlace(id(b)));
}
const sessionId = (s: { session_id: string }) => s.session_id;

const sessionCount = (count: number) => `${count} ${count === 1 ? "session" : "sessions"}`;

// The square of one session and one evaluator in a Run. A session of the open
// Run with no Provisional result yet is pending. A session that the Run could
// not score is hatched in each column, as it made the Run incomplete. Else only
// an evaluation that counts colours it, and then only a pass is green: an N/A
// of an evaluator that applies counts as a fail (see "Applies" in GLOSSARY.md).
function runSquare(s: SquareSession, column: { ref: string; name: string }, links: Map<string, string | null>, ctx: Context): RunSquare {
  const [state, text] = runSquareState(s.result, column.ref);
  return { sessionId: s.id, state, label: `${ctx.caseName(s.id)} · ${column.name}: ${text}`, resultSessionId: links.get(s.id) ?? null };
}

// The state and the words of one square: also the cards of the experiment page
// for an experiment that belongs to a Loop (loopSquare in loopSessionResults.ts).
export function runSquareState(s: SessionResult | null, ref: string): [RunSquareState, string] {
  if (!s) return ["pending", "Pending"];
  if (s.result === "unscored") return ["unscored", "No score"];
  const evaluation: SessionResult["evaluations"][string] | undefined = s.evaluations[ref];
  if (!evaluation?.counts) return ["not-counted", "Not counted"];
  if (evaluation.passed === true) return ["pass", "Pass"];
  return ["fail", evaluation.n_a ? "N/A, which counts as a fail" : "Fail"];
}

const REMOVED = "Removed after the Control Experiment";

const SQUARE_LEGEND: ExperimentsView["squareLegend"] = [
  { state: "pass", label: "Pass" },
  { state: "inconsistent", label: "Mixed" },
  { state: "fail", label: "Fail" },
  { state: "not-counted", label: "Not counted" },
  { state: "unscored", label: "No score" },
  { state: "pending", label: "Pending" },
];

// The open Run: the Run of a running Loop that has no result (see "Open Run" in
// GLOSSARY.md). A Run with no result of a Loop that is not running is never collected.
const isOpenRun = (r: Run, ctx: Pick<Context, "loop">) => !r.result && ctx.loop.status === "running";

// The sessions that get a square in one Run of Experiment `e`, in case order.
// A Run with a result: the sessions of its result. The open Run: each session
// of the Experiment, with its Provisional result when it has one. Each other
// Run with no result gets no squares.
function squareSessions(e: Experiment, r: Run, ctx: Context): SquareSession[] {
  if (r.result) return inCaseOrder(r.result.sessions, ctx, sessionId).map((s) => ({ id: s.session_id, result: s }));
  if (!isOpenRun(r, ctx)) return [];
  const provisional = new Map((r.provisional ?? []).map((p) => [p.session_id, p]));
  return inCaseOrder(e.sessions, ctx, sessionId).map((s) => ({ id: s.session_id, result: provisional.get(s.session_id) ?? null }));
}

// The column of each gating evaluator in one Run of Experiment `e`. An
// evaluator removed after the Control Experiment did not run in a later Experiment.
function evaluatorColumns(e: Experiment, r: Run, ctx: Context): EvaluatorColumn[] {
  const sessions = squareSessions(e, r, ctx);
  const links = ctx.resultSessions(e.number, r.number);
  return ctx.evaluators.map((ref) => {
    const column = { ref, name: ref.split("@")[0] };
    if (e.number !== 0 && ctx.removed.has(ref)) return { ...column, removed: REMOVED, squares: [] };
    return { ...column, removed: null, squares: sessions.map((s) => runSquare(s, column, links, ctx)) };
  });
}

// The text of a Run with no result. For the open Run with Provisional results,
// it counts each session that has one, also a session that does not count.
export function runningText(e: Experiment, r: Run, ctx: Pick<Context, "loop">): string {
  const provisional = isOpenRun(r, ctx) ? (r.provisional ?? null) : null; // an older backend sends no field
  return provisional ? `Running, ${provisional.length} of ${sessionCount(e.sessions.length)} scored` : "Running";
}

// One Run row. `confirmation`: the first n complete Runs came before this Run.
function runRow(e: Experiment, r: Run, confirmation: boolean, ctx: Context): RunRow {
  const common = { number: r.number, name: `Run #${r.number}`, runId: r.run_id ?? r.result?.run_id ?? null, confirmation, evaluators: evaluatorColumns(e, r, ctx) };
  return { ...common, ...(r.result ? runResultText(r.result) : { text: runningText(e, r, ctx), detail: null }) };
}

// The text of a Run with a result: "17 of 20 sessions passed", or
// "Incomplete" with why. The Experiments tab shows it too (ExperimentsTab.tsx).
export function runResultText(res: NonNullable<Run["result"]>): { text: string; detail: string | null } {
  if (res.outcome === "complete") return { text: `${res.passed} of ${sessionCount(res.passed + res.failed)} passed`, detail: null };
  return { text: "Incomplete", detail: res.run_error || (res.unscored ? `${sessionCount(res.unscored)} ${res.unscored === 1 ? "has" : "have"} no score` : null) };
}

// The numbers of the confirmation Runs of an Experiment: each Run after its
// first n complete Runs, in number order. An incomplete Run gets a retry, so it
// does not move the count. None when the Loop settings have no n.
export function confirmationRuns(e: Pick<Experiment, "runs">, n: number | null): Set<number> {
  const confirmation = new Set<number>();
  let complete = 0;
  for (const r of [...e.runs].sort((a, b) => a.number - b.number)) {
    if (n != null && complete >= n) confirmation.add(r.number);
    if (r.result?.outcome === "complete") complete += 1;
  }
  return confirmation;
}

// The Run rows of an Experiment, in number order. An incomplete Run gets a
// retry, so the confirmation starts after the first n complete Runs.
function runRows(e: Experiment, ctx: Context): RunRow[] {
  const confirmation = confirmationRuns(e, ctx.n);
  return [...e.runs].sort((a, b) => a.number - b.number).map((r) => runRow(e, r, confirmation.has(r.number), ctx));
}

// The prompt and the model with which an Experiment ran. Null when the backend does not know it.
type RanWith = Record<EditField, string | null>;

// The field that the Experiment changed, from its proposed edit. An older
// Experiment has no proposed edit (sc-614): its override gives both fields
// after a later change, so the label names each field of the override that
// differs from what the base ran with.
function editLabel(e: Experiment, before: RanWith): ExperimentDetail["edit"] {
  const fields = e.proposed_edit
    ? EDIT_FIELDS.filter((f) => e.proposed_edit?.[f] != null)
    : EDIT_FIELDS.filter((f) => e.override[f] != null && e.override[f] !== before[f]);
  if (!fields.length) return null;
  const model = fields.includes("model") ? ((e.proposed_edit ?? e.override).model ?? null) : null;
  return { label: fields.map((f) => CHANGE_FIELD_LABELS[f]).join(" and "), title: model };
}

// What an Experiment ran with: its override, and for a field that the
// override does not give, what its base ran with, along the base chain. The
// Control Experiment ran with the Control prompt and Control model of the
// Loop settings. A base always has a lower number, which ends the chain.
function ranWith(number: number, ctx: Pick<Context, "loop" | "experiment">): RanWith {
  if (number === 0) return { system_prompt: ctx.loop.setup.control_prompt ?? null, model: ctx.loop.setup.control_model ?? null };
  const e = ctx.experiment(number);
  if (!e) return { system_prompt: null, model: null };
  const base = e.base_experiment != null && e.base_experiment < number ? e.base_experiment : 0;
  const missing = EDIT_FIELDS.some((f) => e.override[f] == null);
  const before = missing ? ranWith(base, ctx) : null;
  return { system_prompt: e.override.system_prompt ?? before?.system_prompt ?? null, model: e.override.model ?? before?.model ?? null };
}

const NO_CONTROL_PROMPT = "The Control Experiment's prompt is not known yet";

// The prompt of an Experiment against the prompt of its base. The Control
// Experiment has no base (`before` undefined).
function detailPrompt(after: string | null, before: string | null | undefined): DetailPrompt {
  if (after == null) return { kind: "unknown", note: NO_CONTROL_PROMPT };
  if (before === undefined) return { kind: "full", text: after, note: null };
  if (before == null) return { kind: "full", text: after, note: NO_CONTROL_PROMPT };
  if (before === after) return { kind: "full", text: after, note: "The same prompt as the base" };
  return { kind: "diff", before, after };
}

// The diff of a changed prompt, with its numbered lines and its count line.
// Kept for the next render, so a Loop poll does not build it again.
export function promptDiffOf(prompt: Extract<DetailPrompt, { kind: "diff" }>): PromptDiff {
  return cachedPromptDiff(prompt.before, prompt.after);
}

export function compareExperimentSettings(loop: LoopDetail, numbers: number[]) {
  const ctx = { loop, experiment: (number: number) => loop.experiments.find((e) => e.number === number) };
  const selected = numbers.map((number) => ({
    number,
    name: experimentName(number),
    settings: ranWith(number, ctx),
  }));
  return selected.slice(1).map((after, index) => {
    const before = selected[index];
    const oldPrompt = before.settings.system_prompt;
    const newPrompt = after.settings.system_prompt;
    const knownPrompt = newPrompt ?? oldPrompt;
    let prompt: DetailPrompt;
    if (oldPrompt != null && newPrompt != null) {
      prompt = oldPrompt === newPrompt
        ? { kind: "full", text: newPrompt, note: "Both Experiments use the same system prompt." }
        : { kind: "diff", before: oldPrompt, after: newPrompt };
    } else if (knownPrompt != null) {
      const missing = oldPrompt == null ? before : after;
      prompt = { kind: "full", text: knownPrompt, note: `The system prompt for ${missing.name} is unavailable.` };
    } else {
      prompt = { kind: "unknown", note: "The system prompt is unavailable for both Experiments." };
    }

    return { before, after, prompt };
  });
}

// The model of an Experiment, with the model of its base when it changed.
function detailModel(after: string | null, before: string | null | undefined): string {
  if (after == null) return "The Control Experiment's model is not known yet";
  return before == null || before === after ? after : `${before} → ${after}`;
}

// The sessions that did worse than in the Control Experiment. The backend
// knows them after the first n complete Runs.
function worseSessions(e: Experiment, ctx: Pick<Context, "n" | "caseName" | "casePlace">): ExperimentDetail["worse"] {
  if (e.number === 0) return null;
  if (e.worse_sessions == null) return { sessions: [], note: ctx.n == null ? "Not known yet" : `Known after the first ${ctx.n} complete Runs` };
  const sessions = inCaseOrder(e.worse_sessions, ctx, (id) => id).map(ctx.caseName);
  return { sessions, note: sessions.length ? null : "No session did worse than in the Control Experiment" };
}

// The cost of each session, as the backend adds it up. The page divides nothing.
function sessionCosts(e: Experiment, ctx: Context): ExperimentDetail["costs"] {
  return inCaseOrder(e.sessions, ctx, sessionId).map((s) => {
    const own = `${formatCost(s.cost_usd)} · ${runCount(s.cost_runs)}`;
    const text = e.number === 0 ? own : `${own} | Control ${formatCost(s.control_cost_usd)} · ${runCount(s.control_cost_runs)}`;
    return { sessionId: s.session_id, name: ctx.caseName(s.session_id), text };
  });
}

// The detail of one Experiment. Its base is an Experiment of the Loop, or the
// Control Experiment, whose prompt and model come from the Loop settings.
function experimentDetail(e: Experiment, ctx: Context): ExperimentDetail {
  const now = ranWith(e.number, ctx);
  const before = e.number === 0 ? undefined : ranWith(e.base_experiment ?? 0, ctx);
  const base = baseName(e);
  return {
    base: base ? { name: base, rationale: e.base_rationale ?? null } : null,
    edit: before ? editLabel(e, before) : null,
    prompt: detailPrompt(now.system_prompt, before?.system_prompt),
    model: detailModel(now.model, before?.model),
    worse: worseSessions(e, ctx),
    costs: sessionCosts(e, ctx),
    removed: e.number === 0 ? (e.removed_evaluators ?? []).map((r) => `Removed: ${r.evaluator} — ${r.reason}`) : [],
  };
}

function experimentSummary(e: Experiment, ctx: Pick<Context, "n" | "caseName" | "casePlace">) {
  return {
    number: e.number,
    name: e.number === 0 ? "Control" : experimentName(e.number),
    mean: meanCell(e, ctx.n),
    sessions: inCaseOrder(e.sessions, ctx, sessionId).map((s) => sessionSquare(s, ctx)),
  };
}

// One Experiment row.
function experimentRow(e: Experiment, ctx: Context): ExperimentRow {
  const { outcome, winner, setup } = ctx.loop;
  const target = loopTarget(setup);
  const controlMean = ctx.experiment(0)?.mean ?? null;
  const controlPassed = e.number === 0 && outcome === "already_passing";
  const qualifiedBeforeStop = e.state === "incomplete" && e.mean != null && target != null
    && (requiresPerfectCandidate(setup) ? compareDecimal(e.mean, "1") === 0 : reachesAfterRounding(e.mean, target));
  const initialQualified = controlPassed || qualifiedBeforeStop || e.state === "confirming" || e.state === "passed" || e.state === "not_passed";
  const won = outcome === "passed" && winner?.experiment === e.number;
  return {
    ...experimentSummary(e, ctx),
    meanTone: reliabilityTone(e.mean, controlMean, initialQualified),
    confirmation: e.confirmation_mean == null ? null : {
      score: reliabilityPercent(e.confirmation_mean),
      tone: reliabilityTone(e.confirmation_mean, controlMean, won),
    },
    rounding: initialQualified ? reliabilityRoundingNote(e.mean, target) : null,
    base: baseText(e),
    change: e.number === 0 ? lapSummary(null, 0) : e.change,
    badge: controlPassed ? { label: "Control passed", tone: "success", title: "Control met the target" } : badge(e),
    winner: won,
    baseTag: e.number === ctx.baseTagged ? BASE_TAG : null,
    runs: runRows(e, ctx),
    detail: experimentDetail(e, ctx),
  };
}

// The key of one Run of one Experiment, for a map.
const runKey = (experiment: number, run: number) => `${experiment}:${run}`;

function summaryContext(n: number | null, cases: CaseInfo[]) {
  const names = new Map(cases.map((c) => [c.id, c.name]));
  const places = new Map(cases.map((c, i) => [c.id, i]));
  return {
    n,
    caseName: (id: string) => names.get(id) ?? id,
    casePlace: (id: string) => places.get(id) ?? cases.length,
  };
}

function sessionLegend(n: number | null): ExperimentsView["legend"] {
  return [...Object.values(GROUP), NOT_COUNTED, { state: NO_GROUP.state, label: n == null ? NO_GROUP.label : `After ${n} Runs` }];
}

export function compareExperimentSummaries(experiments: Experiment[], n: number | null, cases: CaseInfo[]) {
  const ctx = summaryContext(n, cases);
  return {
    rows: experiments.map((experiment) => ({
      ...experimentSummary(experiment, ctx),
      confirmation: experiment.confirmation_mean == null ? null : reliabilityPercent(experiment.confirmation_mean),
      worse: worseSessions(experiment, ctx),
    })),
    legend: sessionLegend(n),
  };
}

// The view model of the Experiments section of a backend Loop.
export function experimentsSection({ loop, cases, evidence = [] }: ExperimentsInput): ExperimentsView {
  const n = loop.setup.n ?? null;
  // The backend takes a removed evaluator out of the Loop settings when the Loop goes on to a change, and reports it on the Control Experiment.
  const gating = loop.setup.evaluators.map((e) => e.ref);
  const removed = (loop.experiments.find((e) => e.number === 0)?.removed_evaluators ?? []).map((r) => r.evaluator);
  // The result session of each session in a Run, from its evidence. A session with two replays keeps the first.
  const resultSessions = new Map(
    evidence.map((d) => [runKey(d.experiment_number, d.number), new Map([...(d.evidence ?? [])].reverse().map((c) => [c.baseline_session_id, c.result_session_id]))]),
  );
  const ctx: Context = {
    loop,
    ...summaryContext(n, cases),
    evaluators: [...gating, ...removed.filter((ref) => !gating.includes(ref))],
    removed: new Set(removed),
    resultSessions: (experiment, run) => resultSessions.get(runKey(experiment, run)) ?? new Map(),
    baseTagged: loop.status === "running" ? loop.needs?.base_experiment ?? null : null,
    experiment: (number) => loop.experiments.find((e) => e.number === number),
  };
  const experiments = [...loop.experiments].sort((a, b) => a.number - b.number);
  return {
    rows: experiments.map((e) => experimentRow(e, ctx)),
    legend: sessionLegend(n),
    squareLegend: SQUARE_LEGEND,
  };
}

// The warning of a page whose cohort sessions could not load: the page names each session by its id.
export function casesWarning(failed: boolean): string | null {
  return failed ? "Could not load the names of the cohort's sessions, so the page shows their ids." : null;
}

// The warning of the Experiments section when the evidence of `failed` Runs could not load.
export function evidenceWarning(failed: number): string | null {
  return failed ? `Could not load the result sessions of ${runCount(failed)}, so their squares have no links.` : null;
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
