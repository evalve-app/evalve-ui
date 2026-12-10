import { describe, expect, it } from "vitest";
import type { LoopDetail, LoopListItem } from "../api/evalve";
import { agentWaitSince, agentWaitTooLong, claimedReplaysText, backendSetup, detailOutcome, gatingEvaluatorNames, listItemOutcome, loopEndedAt, loopListRows, loopPollInterval, loopDetailPollInterval, claimedReplaysRunId, loopTaskHint, ownerLabel, spendText, spendTooltip } from "./backendLoops";
import type { SkillLoopRow } from "./loops";

type BackendRunResult = LoopDetail["experiments"][number]["runs"][number]["result"];

const item = (over: Partial<LoopListItem> = {}): LoopListItem => ({
  loop_id: "01JD8",
  name: "Refunds",
  slug: "refunds",
  agent_id: "agent",
  owner_account_id: "8f2c41d0-aaaa-bbbb-cccc-000000000000",
  status: "running",
  outcome: null,
  reason: null,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-02T10:00:00Z",
  hypothesis: "Refunds fail on day 30.",
  experiments: 3,
  control_mean: null,
  winner_mean: null,
  spend: { recorded_usd: "1.2", accounted_usd: "1.2", repriced_usd: "1.2", judge_recorded_usd: "0", judge_estimate_usd: "0", budget_usd: "5" },
  next_action: "replay",
  ...over,
});

const setup = {
  name: "Refunds",
  cohort_version_id: "cv",
  agent_version: null,
  allow_live_tools: false,
  allowed_changes: ["system_prompt"],
  allowed_models: [],
  budget_usd: "5.00",
  evaluators: [{ ref: "action-correct@3" }, { ref: "tone@1" }],
  max_experiments: 10, n: 5, k: 3, target: "0.8",
  tool_policy: {},
} as unknown as LoopDetail["setup"];

const passedLoop = {
  status: "completed",
  outcome: "passed",
  setup: { ...setup, draft_pr: true },
  draft_pr: null,
  winner: { experiment: 1, experiment_id: "e1", override: {}, change: "", mean: "0.9", confirmation_mean: "0.9" },
  experiments: [],
  updated_at: "2026-11-18T14:58:00Z",
} as const satisfies Pick<LoopDetail, "status" | "outcome" | "setup" | "draft_pr" | "winner" | "experiments" | "updated_at">;

describe("polling a backend Loop", () => {
  it("polls every 4 seconds while a Loop runs, and stops at an end state", () => {
    expect(loopPollInterval(["completed", "running"])).toBe(4000);
    expect(loopPollInterval(["completed", "failed", "cancelled"])).toBe(false);
    expect(loopPollInterval([])).toBe(false);
  });

  it("keeps polling the main Loop page while a report is pending or can be retried", () => {
    expect(loopDetailPollInterval(passedLoop, true)).toBe(4000);
    expect(loopDetailPollInterval({ ...passedLoop, draft_pr: undefined }, true)).toBe(4000);
    expect(loopDetailPollInterval({ ...passedLoop, draft_pr: { state: "failed" } }, true)).toBe(4000);
  });

  it.each(["opened", "not_created"] as const)("stops polling after the %s report", (state) => {
    expect(loopDetailPollInterval({ ...passedLoop, draft_pr: { state } }, true)).toBe(false);
  });

  it("limits draft PR polling to opted-in passed Loops on the main Loop page", () => {
    expect(loopDetailPollInterval(passedLoop, false)).toBe(false);
    expect(loopDetailPollInterval({ ...passedLoop, setup: { ...setup, draft_pr: false } }, true)).toBe(false);
    expect(loopDetailPollInterval({ ...passedLoop, outcome: "already_passing" }, true)).toBe(false);
    expect(loopDetailPollInterval({ ...passedLoop, status: "running", outcome: null }, false)).toBe(4000);
    expect(loopDetailPollInterval(undefined, true)).toBe(false);
  });
});

describe("the outcome of a backend Loop", () => {
  it("takes the passing Experiment of the list from the count of Experiments", () => {
    expect(listItemOutcome(item({ status: "completed", outcome: "passed", experiments: 3, next_action: null }))).toMatchObject({ title: "Experiment 2 passed", winnerLap: 2 });
  });

  it("shows Waits for a change in the list, with no idle deadline", () => {
    expect(listItemOutcome(item({ next_action: "needs_change" }))).toEqual({ kind: "running", title: "Waits for a change", idleDeadline: null });
  });

  it("takes the winning Experiment and the idle deadline from the Loop detail", () => {
    const base = { ...item(), setup, runs: { used: 2, max: 10 }, experiments: [], next: null, needs: null, winner: null } as unknown as LoopDetail;
    expect(detailOutcome({ ...base, status: "completed", outcome: "passed", winner: { experiment: 1, experiment_id: "e1", override: {}, change: "x", mean: "0.9000", confirmation_mean: "0.9000" } })).toMatchObject({ title: "Experiment 1 passed", winnerLap: 1 });
    const waiting = { ...base, next: { action: "needs_change" }, needs: { idle_deadline: "2026-11-03T10:00:00Z" } } as unknown as LoopDetail;
    expect(detailOutcome(waiting)).toEqual({ kind: "running", title: "Waits for a change", idleDeadline: "2026-11-03T10:00:00Z" });
  });
});

describe("the end time of a backend Loop", () => {
  it.each(["completed", "cancelled", "failed"] as const)("is the time of the last update for a Loop with the status %s", (status) => {
    expect(loopEndedAt({ ...passedLoop, status, outcome: null })).toBe(passedLoop.updated_at);
  });

  it("is null while the Loop runs", () => {
    expect(loopEndedAt({ ...passedLoop, status: "running", outcome: null })).toBeNull();
  });

  it("uses the Winner’s final Confirmation Run time even after a later draft PR report", () => {
    const collected_at = "2026-11-18T14:40:00Z";
    const experiments = [{ number: 1, runs: [{ collected_at: "2026-11-18T14:33:00Z" }, { collected_at }] }] as LoopDetail["experiments"];
    expect(loopEndedAt({ ...passedLoop, experiments })).toBe(collected_at);
    expect(loopEndedAt({ ...passedLoop, experiments, updated_at: "2026-11-18T15:10:00Z" })).toBe(collected_at);
  });

  it("omits the end time when the final Confirmation Run has no collection time", () => {
    expect(loopEndedAt(passedLoop)).toBeNull();
    const experiments = [{ number: 1, runs: [{ collected_at: "2026-11-18T14:33:00Z" }, { collected_at: null }] }] as LoopDetail["experiments"];
    expect(loopEndedAt({ ...passedLoop, experiments })).toBeNull();
  });
});

describe("the name of the Loop owner", () => {
  const owner = "8f2c41d0-aaaa-bbbb-cccc-000000000000";

  it("says You for the viewer's own Loop", () => {
    expect(ownerLabel(owner, owner, "Jack")).toBe("You");
  });

  it("shows the account name from Kitaru", () => {
    expect(ownerLabel(owner, "someone-else", "Alyssa")).toBe("Alyssa");
  });

  it("shows the first 8 characters of the account id with no name", () => {
    expect(ownerLabel(owner, "someone-else", null)).toBe("8f2c41d0");
    expect(ownerLabel(owner, undefined, undefined)).toBe("8f2c41d0");
  });
});

describe("the rows of the Loop list", () => {
  const skill: SkillLoopRow = { slug: "greeting", hypothesis: "", experimentsTried: 1, outcome: { kind: "no_result" }, updatedAt: "2026-11-03T10:00:00Z" };

  it("mixes the backend Loops and the Skill Loops, newest first", () => {
    const rows = loopListRows([item({ loop_id: "old", updated_at: "2026-11-01T10:00:00Z" }), item({ loop_id: "new", updated_at: "2026-11-04T10:00:00Z" })], [skill], false);
    expect(rows.map((r) => r.key)).toEqual(["loop:new", "skill:greeting", "loop:old"]);
  });

  it("shows the confirmed Winner's initial score from the list contract", () => {
    const [row] = loopListRows([item({ status: "completed", outcome: "passed", control_mean: "0.50", winner_mean: "0.92" })], [], false);
    expect(row).toMatchObject({ kind: "backend", controlScore: "50%", winnerScore: "92%", spend: "$1.20 of $5.00", spendTooltip: null });
  });

  it.each(["max_experiments", "already_passing", null] as const)("leaves the Winner empty for %s", (outcome) => {
    const [row] = loopListRows([item({ outcome, control_mean: "0.50", winner_mean: null })], [], false);
    expect(row).toMatchObject({ controlScore: "50%", winnerScore: null });
  });

  it("hides the Skill Loops for Only my Loops", () => {
    expect(loopListRows([item()], [skill], true).map((r) => r.kind)).toEqual(["backend"]);
  });
});

describe("the setup of a backend Loop", () => {
  it("fills the setup card from the backend setup", () => {
    expect(backendSetup(setup)).toEqual({
      name: "Refunds", cohortVersionId: "cv", agentVersionId: null, evaluators: ["action-correct@3", "tone@1"],
      allowedChanges: ["system_prompt"], allowedModels: [], requiredGreens: null, maxAttempts: null, n: 5, k: 3, target: "0.8", maxExperiments: 10, budgetUsd: "5.00",
    });
  });

  it("names the gating evaluators without their versions", () => {
    expect(gatingEvaluatorNames(setup)).toEqual(["action-correct", "tone"]);
  });
});

describe("the spend of a Loop", () => {
  it("shows the accounted spend of the budget", () => {
    expect(spendText({ recorded_usd: "0.5", accounted_usd: "0.75", repriced_usd: "0.05", judge_estimate_usd: "0.2", budget_usd: "2.5" })).toBe("$0.750 of $2.50");
  });

  const spend = { recorded_usd: "0.5", accounted_usd: "0.75", repriced_usd: "0", budget_usd: "2.5" };

  it("says how much of the spend is the Judge cost estimate", () => {
    expect(spendText({ ...spend, judge_estimate_usd: "0.25", judge_cost_unknown: [] })).toBe("$0.750 of $2.50");
    expect(spendTooltip({ ...spend, judge_estimate_usd: "0.25", judge_cost_unknown: [] })).toBe("Includes $0.250 Judge cost estimate");
  });

  it("counts the evaluators whose Judge cost is unknown", () => {
    expect(spendText({ ...spend, judge_estimate_usd: "0", judge_cost_unknown: ["tone@1"] })).toBe("$0.750 of $2.50");
    expect(spendTooltip({ ...spend, judge_estimate_usd: "0", judge_cost_unknown: ["tone@1"] })).toBe("Judge cost unknown for 1 evaluator");
    expect(spendTooltip({ ...spend, judge_estimate_usd: "0", judge_cost_unknown: ["tone@1", "style@2"] })).toBe("Judge cost unknown for 2 evaluators");
  });

  it("gives the estimate and the unknown Judge cost together", () => {
    expect(spendTooltip({ ...spend, judge_estimate_usd: "0.25", judge_cost_unknown: ["tone@1"] })).toBe("Includes $0.250 Judge cost estimate · Judge cost unknown for 1 evaluator");
  });

  it("has no tooltip for a Loop with no Judge", () => {
    expect(spendText({ ...spend, judge_estimate_usd: "0", judge_cost_unknown: [] })).toBe("$0.750 of $2.50");
    expect(spendTooltip({ ...spend, judge_estimate_usd: "0", judge_cost_unknown: [] })).toBeNull();
  });

  it("shows the accounted spend and no tooltip for a Loop stored before the judge fields", () => {
    expect(spendText(spend)).toBe("$0.750 of $2.50");
    expect(spendTooltip(spend)).toBeNull();
  });

  it("shows metered Judge spend and the estimate separately", () => {
    expect(spendTooltip({ ...spend, judge_recorded_usd: "0.10", judge_estimate_usd: "0.25" }))
      .toBe("Includes $0.100 metered Judge cost · Includes $0.250 Judge cost estimate");
  });
});

describe("the wait for the coding agent", () => {
  const run = { number: 1, run_id: "r1", result: null, collected_at: "2026-11-25T10:00:00Z", submit_started_at: "2026-11-25T09:50:00Z" };
  const loop = (action: string | null, over: Partial<LoopDetail> = {}) =>
    ({ status: "running", next: action ? { action } : null, experiments: [{ number: 0, runs: [run] }], ...over }) as unknown as LoopDetail;

  it("starts when the last Run was collected, for replay and retry", () => {
    expect(agentWaitSince(loop("replay"))).toBe("2026-11-25T10:00:00Z");
    expect(agentWaitSince(loop("retry"))).toBe("2026-11-25T10:00:00Z");
  });

  it("starts when the Run was created, for resume_start", () => {
    expect(agentWaitSince(loop("resume_start"))).toBe("2026-11-25T09:50:00Z");
  });

  it("has no start when the Loop does not wait for the coding agent", () => {
    for (const action of ["collect", "needs_change", "start_control", null]) expect(agentWaitSince(loop(action))).toBeNull();
    expect(agentWaitSince(loop("replay", { status: "completed" }))).toBeNull();
    expect(agentWaitSince(loop("replay", { experiments: [] }))).toBeNull();
  });

  it("warns from 15 minutes on", () => {
    const since = "2026-11-25T10:00:00Z";
    expect(agentWaitTooLong(since, Date.parse("2026-11-25T10:14:59Z"))).toBe(false);
    expect(agentWaitTooLong(since, Date.parse("2026-11-25T10:15:00Z"))).toBe(true);
    expect(agentWaitTooLong(null, Date.parse("2026-11-25T12:00:00Z"))).toBe(false);
  });
});

describe("the Loop task of a backend Loop", () => {
  const failedStart = "The Loop task did not start (start 2 of 3 failed): CannotPullContainerError: image not found. Call the status again in a minute.";
  const loop = (loopTask: LoopDetail["loop_task"], status: LoopDetail["status"] = "running") => ({ status, loop_task: loopTask });

  it("shows the message of a failed start as the backend wrote it, with the count and the reason", () => {
    expect(loopTaskHint(loop({ state: "start_failed", failed_starts: 2, failed_start_limit: 3, message: failedStart }))).toEqual({ text: failedStart, failed: true });
  });

  it("shows that the Loop task starts", () => {
    expect(loopTaskHint(loop({ state: "starting", failed_starts: 0, failed_start_limit: 3, message: "The Loop task starts." }))).toEqual({ text: "The Loop task starts.", failed: false });
  });

  it("shows nothing while the Loop task is alive, or before the Loop has one", () => {
    expect(loopTaskHint(loop({ state: "alive", failed_starts: 0, failed_start_limit: 3, message: null }))).toBeNull();
    expect(loopTaskHint(loop({ state: "none", failed_starts: 1, failed_start_limit: 3, message: null }))).toBeNull();
  });

  it("shows nothing for a Loop with no Loop task: the executor kitaru, or an older backend", () => {
    expect(loopTaskHint(loop(null))).toBeNull();
    expect(loopTaskHint({ status: "running" } as Pick<LoopDetail, "status" | "loop_task">)).toBeNull();
  });

  it.each(["failed", "completed", "cancelled"] as const)("shows nothing for a Loop with the status %s: the page shows the reason, as before", (status) => {
    expect(loopTaskHint(loop({ state: "start_failed", failed_starts: 3, failed_start_limit: 3, message: failedStart }, status))).toBeNull();
  });
});

describe("the Run whose claimed Replays the Loop page shows", () => {
  const result = { run_id: "r1", outcome: "complete" } as unknown as BackendRunResult;
  const alive = { state: "alive", failed_starts: 0, failed_start_limit: 3, message: null } as const;
  const loop = (runs: { run_id: string | null; result: BackendRunResult | null }[], status: LoopDetail["status"] = "running", loopTask: LoopDetail["loop_task"] = alive) =>
    ({ status, loop_task: loopTask, experiments: [{ number: 0, runs: [{ run_id: "r0", result }] }, { number: 1, runs }] }) as unknown as Pick<LoopDetail, "status" | "experiments" | "loop_task">;

  it("is the Kitaru run of the open Run: the last Run, while it has no result", () => {
    expect(claimedReplaysRunId(loop([{ run_id: "r1", result }, { run_id: "r2", result: null }]))).toBe("r2");
  });

  it("is null when the last Run has a result, or before its Kitaru run is created", () => {
    expect(claimedReplaysRunId(loop([{ run_id: "r1", result }]))).toBeNull();
    expect(claimedReplaysRunId(loop([{ run_id: null, result: null }]))).toBeNull();
    expect(claimedReplaysRunId({ status: "running", loop_task: alive, experiments: [] })).toBeNull();
  });

  it("is null for a Loop at an end state", () => {
    expect(claimedReplaysRunId(loop([{ run_id: "r2", result: null }], "cancelled"))).toBeNull();
  });

  it("is null for a Loop with no Loop task (the executor kitaru, or an older backend), so its page shows nothing new", () => {
    expect(claimedReplaysRunId(loop([{ run_id: "r2", result: null }], "running", null))).toBeNull();
  });
});

describe("the claimed Replays of the open Run", () => {
  it("counts each job that is not pending as a claimed Replay", () => {
    const jobs = [...Array(7).fill("pending"), "running", "completed", "failed"].map((status) => ({ status }));
    expect(claimedReplaysText(jobs)).toBe("3 of 10 Replays claimed");
  });

  it("says Replay for a Run of one Replay", () => {
    expect(claimedReplaysText([{ status: "pending" }])).toBe("0 of 1 Replay claimed");
  });

  it("shows nothing before Kitaru has the jobs of the Run", () => {
    expect(claimedReplaysText([])).toBeNull();
  });
});
