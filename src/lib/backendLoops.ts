// How the Loop pages read a backend Loop: a Loop that the Evalve backend owns.
// The backend keeps the status, the outcome, the Loop owner and the spend, and
// the dashboard shows them. Skill Loops are in loops.ts.
import type { JobStatus } from "../api/client";
import type { LoopDetail, LoopListItem } from "../api/evalve";
import { formatCost } from "./format";
import { lapSummary, type EvalveSetup, type SkillLoopRow } from "./loops";
import type { LapResult } from "./loopResults";
import { backendLoopOutcome, type LoopOutcome } from "./loopStatus";
import { targetWait, targetWaitText } from "./loopTarget";

// The Loop page and the list poll at this interval while a Loop is running.
export const LOOP_POLL_MS = 4000;

// Poll while one Loop or more is running, and stop at an end state.
export function loopPollInterval(statuses: LoopListItem["status"][]): number | false {
  return statuses.includes("running") ? LOOP_POLL_MS : false;
}

export function detailOutcome(loop: LoopDetail): LoopOutcome {
  const outcome = backendLoopOutcome({
    status: loop.status,
    outcome: loop.outcome,
    reason: loop.reason,
    nextAction: loop.next?.action ?? null,
    idleDeadline: loop.needs_target?.idle_deadline ?? loop.needs?.idle_deadline ?? null,
    passingExperiment: loop.winner?.experiment ?? null,
    requiredGreens: null,
  });
  return outcome.kind === "running" && targetWait(loop)?.kind === "first_change" ? { ...outcome, title: targetWaitText(loop) } : outcome;
}

export function listItemOutcome(item: LoopListItem): LoopOutcome {
  return backendLoopOutcome({
    status: item.status,
    outcome: item.outcome,
    reason: item.reason,
    nextAction: item.next_action,
    idleDeadline: null, // the list shows no idle deadline; the Loop page does
    // A list item has no `winner`. A Loop stops at the first Experiment that
    // passes, so that Experiment is the last one: `experiments` counts the
    // Control Experiment, which is Experiment 0.
    passingExperiment: item.outcome === "passed" ? item.experiments - 1 : null,
    requiredGreens: null,
  });
}

// The time at which a backend Loop ended, for the "Ended" line of the Loop
// page. Null while the Loop runs. The backend sets `updated_at` in the same
// write that ends the Loop.
export function loopEndedAt(loop: Pick<LoopDetail, "status" | "updated_at">): string | null {
  return loop.status === "running" ? null : loop.updated_at;
}

// The Loop page warns when a Loop has waited this long for the coding agent.
// The coding agent calls the Loop status about one time each minute (sc-484).
export const AGENT_WAIT_WARN_MINUTES = 15;

// When a running Loop began to wait for the coding agent, or null when it does
// not wait for it. For `replay` and `retry`: the time the last Run was collected.
// For `resume_start`: the time the Run was created. `start_control` has no Run
// to measure from, and a Loop does not reach it in practice.
export function agentWaitSince(loop: Pick<LoopDetail, "status" | "next" | "experiments">): string | null {
  const run = lastRun(loop);
  if (!run) return null;
  const action = loop.next?.action;
  if (action === "replay" || action === "retry") return run.collected_at;
  if (action === "resume_start") return run.submit_started_at;
  return null;
}

// The last Run of a running Loop, or null at an end state and before the first Run.
function lastRun(loop: Pick<LoopDetail, "status" | "experiments">): LoopDetail["experiments"][number]["runs"][number] | null {
  if (loop.status !== "running") return null;
  const runs = loop.experiments[loop.experiments.length - 1]?.runs ?? [];
  return runs[runs.length - 1] ?? null;
}

// True when the wait for the coding agent passed AGENT_WAIT_WARN_MINUTES.
export function agentWaitTooLong(since: string | null, now: number): boolean {
  if (!since) return false;
  return now - Date.parse(since) >= AGENT_WAIT_WARN_MINUTES * 60_000;
}

// What the Loop task of a running Loop does, for the Loop page: while it
// starts or did not start, the `message` of `loop_task`, as the backend wrote
// it. The dashboard makes no text of its own from the counts. `failed` is true
// for a failed start. A Loop at an end state shows its `reason` instead.
export function loopTaskHint(loop: Pick<LoopDetail, "status" | "loop_task">): { text: string; failed: boolean } | null {
  const task = loop.loop_task;
  if (loop.status !== "running" || !task?.message) return null;
  if (task.state !== "start_failed" && task.state !== "starting") return null;
  return { text: task.message, failed: task.state === "start_failed" };
}

// The Kitaru run whose claimed Replays the Loop page shows: the open Run (the
// last Run, while it has no result) of a running Loop that has a Loop task.
// Null when no Run is open, and for a Loop with no Loop task (the executor
// `kitaru`, or an older backend): its page shows nothing new.
export function claimedReplaysRunId(loop: Pick<LoopDetail, "status" | "experiments" | "loop_task">): string | null {
  const run = lastRun(loop);
  return loop.loop_task && run && !run.result ? run.run_id : null;
}

// How many Replays of the open Run a worker claimed, from the jobs of its
// Kitaru run: one job for each Replay, claimed when it is not `pending`. The
// backend does not see a Loop task that is alive and claims nothing, so the page shows this.
// Null while the Kitaru run has no jobs yet.
export function claimedReplaysText(jobs: { status: JobStatus }[]): string | null {
  if (jobs.length === 0) return null;
  const claimed = jobs.filter((job) => job.status !== "pending").length;
  return `${claimed} of ${jobs.length} ${jobs.length === 1 ? "Replay" : "Replays"} claimed`;
}

// The name of the Loop owner. "You" for the viewer's own Loop. Before the
// name loads, and when Kitaru refuses the call or has no such account, the
// first 8 characters of the account id.
export function ownerLabel(ownerAccountId: string, viewerAccountId: string | null | undefined, name: string | null | undefined): string {
  if (viewerAccountId && ownerAccountId === viewerAccountId) return "You";
  return name || ownerAccountId.slice(0, 8);
}

export function spendText(spend: LoopListItem["spend"]): string {
  return `${formatCost(spend.recorded_usd)} of ${formatCost(spend.budget_usd)}`;
}

// The setup of a backend Loop, in the shape that the setup card reads.
export function backendSetup(setup: LoopDetail["setup"]): EvalveSetup {
  return {
    name: setup.name,
    cohortVersionId: setup.cohort_version_id,
    agentVersionId: setup.agent_version ?? null,
    evaluators: setup.evaluators.map((e) => e.ref),
    allowedChanges: setup.allowed_changes,
    allowedModels: setup.allowed_models,
    requiredGreens: null,
    maxAttempts: null,
    n: setup.n ?? null,
    k: setup.k,
    target: setup.target ?? null,
    maxExperiments: setup.max_experiments,
    budgetUsd: setup.budget_usd,
  };
}

// The names of the evaluators that decide if a case passed: each ref is "<name>@<version>".
export function gatingEvaluatorNames(setup: LoopDetail["setup"]): string[] {
  return setup.evaluators.map((e) => e.ref.split("@")[0]);
}

// One row of the Loop list: a backend Loop or a Skill Loop.
export type LoopRow =
  | {
      kind: "backend";
      key: string;
      loopId: string;
      name: string;
      hypothesis: string | null;
      ownerAccountId: string;
      outcome: LoopOutcome;
      experimentsTried: number;
      spend: string;
      updatedAt: string;
    }
  | ({ kind: "skill"; key: string } & SkillLoopRow);

// The rows of the Loop list, newest first. The backend Loops are the pages
// loaded so far. "Only my Loops" hides the Skill Loops: they have no Loop owner.
export function loopListRows(backend: LoopListItem[], skill: SkillLoopRow[], onlyMine: boolean): LoopRow[] {
  const rows: LoopRow[] = [
    ...backend.map((item): LoopRow => ({
      kind: "backend",
      key: `loop:${item.loop_id}`,
      loopId: item.loop_id,
      name: item.name,
      hypothesis: item.hypothesis,
      ownerAccountId: item.owner_account_id,
      outcome: listItemOutcome(item),
      experimentsTried: Math.max(item.experiments - 1, 0), // without the Control Experiment
      spend: spendText(item.spend),
      updatedAt: item.updated_at,
    })),
    ...(onlyMine ? [] : skill.map((row): LoopRow => ({ kind: "skill", key: `skill:${row.slug}`, ...row }))),
  ];
  return rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

// The Results table of a backend Loop

type BackendExperimentSummary = LoopDetail["experiments"][number];
type BackendRun = BackendExperimentSummary["runs"][number];

// One Run of an Experiment, as the backend scored it (see "Green", "Red" and
// "Incomplete" in GLOSSARY.md). A Run with no result yet is running.
export type BackendRunRow = {
  runId: string | null;
  number: number;
  status: string | null; // the run status of the result; null while the Run has no result
  verdict: LapResult;
  detail: string | null; // why an incomplete Run has no full score
};

// What the backend knows about one Experiment, for its row of the Results table.
export type BackendExperiment = {
  number: number;
  experimentId: string | null; // the Kitaru experiment; null until the backend makes it
  kind: string | null; // "System prompt" or "Model"; null for the Control Experiment
  kindTitle: string | null; // the model name of a Model override, for a tooltip
  change: string;
  runs: BackendRunRow[]; // oldest first
};

const CHANGE_KIND: Record<string, string> = { system_prompt: "System prompt", model: "Model" };

const cases = (n: number) => `${n} ${n === 1 ? "case" : "cases"}`;

function runVerdict(result: BackendRun["result"]): Pick<BackendRunRow, "verdict" | "detail"> {
  if (!result) return { verdict: { label: "Running", tone: "neutral", title: "The Run has no result yet" }, detail: null };
  if (result.outcome === "complete") {
    const total = result.passed + result.failed;
    return { verdict: { label: `${result.passed} of ${total} sessions passed`, tone: "neutral", title: "Sessions with no applicable evaluator are excluded" }, detail: null };
  }
  const detail = result.run_error || (result.unscored ? `${cases(result.unscored)} ${result.unscored === 1 ? "has" : "have"} no score` : null);
  return { verdict: { label: "Incomplete", tone: "warning", title: detail ?? "The Run could not be fully scored" }, detail };
}

// The Experiments of a backend Loop, in number order, with the change and the Runs of each.
export function backendExperiments(experiments: BackendExperimentSummary[]): BackendExperiment[] {
  return [...experiments]
    .sort((a, b) => a.number - b.number)
    .map((e) => {
      const keys = Object.keys(e.override).filter((k) => CHANGE_KIND[k]);
      return {
        number: e.number,
        experimentId: e.experiment_id,
        kind: e.number === 0 || keys.length === 0 ? null : keys.map((k) => CHANGE_KIND[k]).join(" and "),
        kindTitle: e.number > 0 && e.override.model ? e.override.model : null,
        change: e.number === 0 ? lapSummary(null, 0) : e.change,
        runs: [...e.runs]
          .sort((a, b) => a.number - b.number)
          .map((r) => ({ runId: r.run_id ?? r.result?.run_id ?? null, number: r.number, status: r.result?.run_status ?? null, ...runVerdict(r.result) })),
      };
    });
}
