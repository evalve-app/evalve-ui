import { describe, expect, it } from "vitest";
import type { LoopDetail } from "../api/evalve";
import { INCOMPLETE, noScoreText } from "./experimentRuns";
import { casesWarning, cohortCases, compareExperimentSettings, compareExperimentSummaries, confirmationRuns, evidenceWarning, experimentsSection, meanCell, promptDiffOf, runResultText, shownRuns, type DetailPrompt, type ExperimentsInput } from "./loopExperiments";

type Experiment = LoopDetail["experiments"][number];
type Run = Experiment["runs"][number];
type Result = NonNullable<Run["result"]>;
type Session = Experiment["sessions"][number];

const N = 3;

const result = (over: Partial<Result> = {}): Result => ({
  run_id: "run", run_status: "completed", outcome: "complete", passed: 2, failed: 1, unscored: 0, missing_session_ids: [], recorded_cost_usd: "0.4", cost_usd: "0.4", kitaru_cost_usd: "0.4", repriced_cost_usd: "0.4", judge_recorded_usd: "0", judge_estimate_usd: "0", cost_incomplete: false, run_error: null, sessions: [],
  ...over,
});
const run = (number: number, r: Result | null = result()): Run => ({ number, run_id: r ? `run-${number}` : null, result: r, provisional: null, agent_version_id: "av", cohort_version_id: "cv", collected_at: null, estimated_cost_usd: "0.4", submit_started_at: "2026-12-03T10:00:00Z" });
const complete = (count: number, from = 1) => Array.from({ length: count }, (_, i) => run(from + i));
const session = (id: string, over: Partial<Session> = {}): Session => ({
  session_id: id, counts: true, group: "consistent_pass", pass_k: "1.0000", passes: N, runs: N, cost_usd: "0.3", cost_runs: N, control_cost_usd: "0.3", control_cost_runs: N,
  ...over,
});
const experiment = (number: number, over: Partial<Experiment> = {}): Experiment => ({
  number, name: `evalve-loop-exp-${number}`, experiment_id: `exp-${number}`, override: number === 0 ? {} : { system_prompt: `Prompt ${number}` },
  system_prompt_omitted: false, proposed_system_prompt_omitted: false, change: number === 0 ? "" : `Change ${number}`, base_experiment: number === 0 ? null : number - 1, state: "complete", mean: "0.6000", confirmation_mean: null,
  worse_sessions: number === 0 ? [] : null, sessions: [], runs: complete(N),
  ...over,
});
const loop = (experiments: Experiment[], over: Partial<LoopDetail> = {}): LoopDetail => ({
  loop_id: "loop-657", name: "Refunds", slug: "refunds", agent_id: "agent", owner_account_id: "owner", status: "completed", outcome: "max_experiments", reason: null,
  created_at: "2026-12-03T11:00:00Z", updated_at: "2026-12-03T12:00:00Z",
  setup: { name: "Refunds", cohort_version_id: "cohort", evaluators: [{ ref: "policy@1" }], tool_policy: { default: { type: "mock" } }, allowed_changes: ["system_prompt"], allowed_models: [], n: N, k: 2, target: "0.8000", effective_target: "0.8000", max_experiments: 4, budget_usd: "5", allow_live_tools: false, draft_pr: false },
  next: null, needs: null, task_size: { cpu: 1024, max_replays: 2, memory: 2048, reason: "default" },
  spend: { recorded_usd: "1", accounted_usd: "1", repriced_usd: "1", judge_recorded_usd: "0", judge_estimate_usd: "0", budget_usd: "5" }, runs: { used: 6, max: 45 },
  experiments, winner: null, best_experiment: null, no_experiment_did_better: false,
  ...over,
});
const cases = [{ id: "s1", name: "refund-1" }, { id: "s2", name: "refund-2" }, { id: "s3", name: "refund-3" }];
const section = (l: LoopDetail) => experimentsSection({ loop: l, cases });
const row = (l: LoopDetail, number: number) => section(l).rows.find((r) => r.number === number)!;
// The diff that the detail panel builds when it opens.
const opened = (prompt: DetailPrompt) => {
  if (prompt.kind !== "diff") throw new Error(`expected a diff, got ${prompt.kind}`);
  const { lines, countLine } = promptDiffOf(prompt);
  return { lines, countLine };
};

describe("settings on the backend Compare page", () => {
  it("compares selected Experiments even when one inherits from an unselected base", () => {
    const l = loop([
      experiment(0),
      experiment(1, { override: { system_prompt: "Base prompt" } }),
      experiment(2, { override: { model: "candidate-model" } }),
      experiment(3, { base_experiment: 0, override: { system_prompt: "Different prompt" } }),
    ]);
    l.setup.control_model = "control-model";

    const [comparison] = compareExperimentSettings(l, [2, 3]);
    expect(comparison.prompt).toEqual({ kind: "diff", before: "Base prompt", after: "Different prompt" });
    expect(comparison.before.settings.model).toBe("candidate-model");
    expect(comparison.after.settings.model).toBe("control-model");
  });

  it("keeps adjacent pairs and identifies either missing prompt", () => {
    const l = loop([experiment(0), experiment(1), experiment(2, { base_experiment: 0, override: {} })]);
    const comparisons = compareExperimentSettings(l, [0, 1, 2]);

    expect(comparisons.map(({ before, after }) => [before.number, after.number])).toEqual([[0, 1], [1, 2]]);
    expect(comparisons.map(({ prompt }) => prompt)).toEqual([
      { kind: "full", text: "Prompt 1", note: "The system prompt for Control experiment is unavailable." },
      { kind: "full", text: "Prompt 1", note: "The system prompt for Experiment 2 is unavailable." },
    ]);
  });
});

describe("experiment comparison scores", () => {
  it("shows initial and confirmation percentages separately, including a missed target", () => {
    const candidates = [
      experiment(1, { mean: "0.97", state: "not_passed", confirmation_mean: "0.65" }),
      experiment(2, { mean: "0.92", state: "passed", confirmation_mean: "0.89996" }),
      experiment(3, { mean: "0.89", confirmation_mean: null }),
    ];
    const { rows } = compareExperimentSummaries(candidates, N, cases);
    expect(rows.map(({ mean, confirmation }) => [mean, confirmation])).toEqual([
      ["97%", "65%"], ["92%", "90%"], ["89%", null],
    ]);
  });
});

describe("the Experiment rows of a backend Loop", () => {
  it("has one row for each Experiment, in number order", () => {
    const rows = section(loop([experiment(2), experiment(0), experiment(1)])).rows;
    expect(rows.map((r) => [r.number, r.name])).toEqual([[0, "Control"], [1, "Experiment 1"], [2, "Experiment 2"]]);
  });

  it("shows the mean as a percentage", () => {
    expect(row(loop([experiment(0, { mean: "0.8250" })]), 0).mean).toBe("83%");
  });

  it("shows the confirmation mean next to the mean", () => {
    expect(row(loop([experiment(1, { state: "passed", mean: "0.9100", confirmation_mean: "0.8800" })]), 1)).toMatchObject({ mean: "91%", confirmation: { score: "88%" } });
  });

  // "Run x of n": x is the Run of the first n complete Runs that runs now. An incomplete Run gets a retry, so it does not count.
  it('shows "Run x of n" and no number while the Experiment has no mean', () => {
    const runs = [run(1), run(2, result({ outcome: "incomplete" })), run(3, null)];
    expect(row(loop([experiment(1, { state: "running", mean: null, runs })], { status: "running" }), 1).mean).toBe("Run 2 of 3");
    expect(row(loop([experiment(1, { state: "running", mean: null, runs: [] })], { status: "running" }), 1).mean).toBe("Run 1 of 3");
  });

  it('counts only the complete Runs of an Experiment that ended with no mean', () => {
    const runs = [run(1), run(2, result({ outcome: "incomplete" })), run(3, result({ outcome: "incomplete" }))];
    expect(row(loop([experiment(1, { state: "incomplete", mean: null, runs })]), 1).mean).toBe("Run 1 of 3");
  });

  it('shows the base of each Experiment, and none for the Control Experiment', () => {
    const l = loop([experiment(0), experiment(1, { base_experiment: 0 }), experiment(2, { base_experiment: 1 })]);
    expect(section(l).rows.map((r) => r.base)).toEqual([null, "Base: Control Experiment", "Base: Experiment 1"]);
  });

  it("shows the rationale for the Experiment the proposer chose", () => {
    const l = loop([experiment(0), experiment(1), experiment(2, {
      base_experiment: 0, base_rationale: "Keeps the original model and scope rules.",
    })]);
    expect(row(l, 2).detail.base).toEqual({
      name: "Control Experiment", rationale: "Keeps the original model and scope rules.",
    });
  });

  it("shows the change of each Experiment, and a replay with no changes for the Control Experiment", () => {
    expect(section(loop([experiment(0), experiment(1)])).rows.map((r) => r.change)).toEqual(["Replay with no changes", "Change 1"]);
  });

  it.each([
    ["running", "Running"],
    ["confirming", "Confirming"],
    ["passed", "Passed"],
    ["not_passed", "Did not hold in confirmation"],
    ["complete", "Below target"],
    ["incomplete", "Incomplete"],
  ] as const)("gives the state %s the badge %s", (state, label) => {
    expect(row(loop([experiment(0), experiment(1, { state })]), 1).badge?.label).toBe(label);
  });

  it("marks only the Experiment that passed as the winner", () => {
    const winner = { experiment: 2, experiment_id: "exp-2", override: {}, change: "", mean: "0.92", confirmation_mean: "0.90" };
    const rows = section(loop([experiment(0), experiment(1, { state: "not_passed" }), experiment(2, { state: "passed" })], { outcome: "passed", winner })).rows;
    expect(rows.map((r) => r.winner)).toEqual([false, false, true]);
  });

  it("shows Control passed, with a green score and no Winner", () => {
    expect(row(loop([experiment(0, { state: "complete" })], { outcome: "already_passing" }), 0)).toMatchObject({
      winner: false, meanTone: "success", badge: { label: "Control passed" },
    });
  });

  it("colors lower scores red and a target-reaching score green", () => {
    const rows = section(loop([
      experiment(0, { mean: "0.60" }),
      experiment(1, { mean: "0.50" }),
      experiment(2, { state: "confirming", mean: "0.79996" }),
    ], { status: "running", outcome: null })).rows;
    expect(rows.map((r) => r.meanTone)).toEqual([undefined, "destructive", "success"]);
    expect(rows[2]).toMatchObject({ mean: "80%", winner: false });
  });

  it('gives the Control Experiment no "Below target" badge', () => {
    expect(row(loop([experiment(0, { state: "complete" })]), 0).badge).toBeNull();
    expect(row(loop([experiment(0, { state: "running" })], { status: "running" }), 0).badge?.label).toBe("Running");
  });
});

describe("the Suggested base tag", () => {
  const suggested = { label: "Suggested base", title: "The backend recommends this Experiment as the Base for the next change." };
  const needs = (base: number): NonNullable<LoopDetail["needs"]> => ({
    experiment: 2, base_experiment: base, system_prompt: null, system_prompt_omitted: false, model: null, mean: null,
    sessions: [], allowed_changes: ["system_prompt"], allowed_models: [], overrides_tried: [],
    failed_cases: [], passing_cases: [], idle_deadline: null, eligible_bases: [],
  });
  const experiments = [experiment(0), experiment(1, { base_experiment: 0 })];
  const tags = (l: LoopDetail) => section(l).rows.map((r) => r.baseTag);

  it("uses the backend recommendation and preserves the Base already chosen for an Experiment", () => {
    const l = loop(experiments, { status: "running", needs: needs(1) });
    expect(tags(l)).toEqual([null, suggested]);
    expect(row(l, 1).base).toBe("Base: Control Experiment");
    expect(tags(loop(experiments, { status: "running", needs: needs(0) }))).toEqual([suggested, null]);
  });

  it("shows no recommendation when no change is requested or the Loop ended", () => {
    expect(tags(loop(experiments, { status: "running" }))).toEqual([null, null]);
    expect(tags(loop(experiments, { status: "completed", needs: needs(1) }))).toEqual([null, null]);
  });
});

describe("the Sessions squares of an Experiment", () => {
  const squares = (sessions: Session[], c = cases) => experimentsSection({ loop: loop([experiment(1, { sessions })]), cases: c }).rows[0].sessions;

  it("colours each session by its group, and names it by its case", () => {
    const list = squares([session("s1"), session("s2", { group: "inconsistent" }), session("s3", { group: "consistent_fail" })]);
    expect(list.map((sq) => [sq.sessionId, sq.state, sq.label])).toEqual([
      ["s1", "pass", "refund-1: Consistent pass"],
      ["s2", "inconsistent", "refund-2: Inconsistent"],
      ["s3", "fail", "refund-3: Consistent fail"],
    ]);
  });

  it("shows grey for a session that does not count, whatever its group", () => {
    expect(squares([session("s1", { counts: false, group: null }), session("s2", { counts: false })]).map((sq) => [sq.state, sq.label])).toEqual([
      ["not-counted", "refund-1: Not counted"],
      ["not-counted", "refund-2: Not counted"],
    ]);
  });

  it("shows an empty outline for a session that counts and has no group yet", () => {
    expect(squares([session("s1", { group: null })])[0]).toMatchObject({ state: "no-group", label: "refund-1: No group yet" });
  });

  it("puts the sessions in case order, and a session with no case after them by its id", () => {
    const list = squares([session("s9"), session("s3"), session("s1")]);
    expect(list.map((sq) => sq.label)).toEqual(["refund-1: Consistent pass", "refund-3: Consistent pass", "s9: Consistent pass"]);
  });
});

describe("the legend of the Experiments section", () => {
  it("names each square with the words of the Loop rules", () => {
    expect(section(loop([experiment(0)])).legend).toEqual([
      { state: "pass", label: "Consistent pass" },
      { state: "inconsistent", label: "Inconsistent" },
      { state: "fail", label: "Consistent fail" },
      { state: "not-counted", label: "Not counted" },
      { state: "no-group", label: "After 3 Runs" },
    ]);
  });
});

describe("the visible session color legend", () => {
  it("places the amber square between Pass and Fail", () => {
    expect(section(loop([experiment(0)])).squareLegend).toEqual([
      { state: "pass", label: "Pass" },
      { state: "inconsistent", label: "Mixed" },
      { state: "fail", label: "Fail" },
      { state: "not-counted", label: "Not counted" },
      { state: "unscored", label: "No score" },
      { state: "pending", label: "Pending" },
    ]);
  });

  it('has "Pending" as its last entry, also for a Loop that is not running', () => {
    const last = (status: LoopDetail["status"]) => section(loop([experiment(0)], { status })).squareLegend.at(-1);
    expect([last("running"), last("completed")]).toEqual([{ state: "pending", label: "Pending" }, { state: "pending", label: "Pending" }]);
  });
});

describe("the Run rows of an Experiment", () => {
  const runsOf = (runs: Run[], n: number | null = N) => {
    const l = loop([experiment(1, { runs })]);
    return experimentsSection({ loop: { ...l, setup: { ...l.setup, n } }, cases }).rows[0].runs;
  };

  it("lists each Run in number order, with how many sessions passed", () => {
    const list = runsOf([run(2, result({ passed: 17, failed: 3 })), run(1, result({ passed: 20, failed: 0 }))]);
    expect(list.map((r) => [r.name, r.runId, r.text, r.detail])).toEqual([
      ["Run #1", "run-1", "20 of 20 sessions passed", null],
      ["Run #2", "run-2", "17 of 20 sessions passed", null],
    ]);
  });

  it("shows an incomplete Run with its run error", () => {
    expect(runsOf([run(1, result({ outcome: "incomplete", run_error: "The replay timed out." }))])[0]).toMatchObject({ text: "Incomplete", detail: "The replay timed out." });
  });

  it("shows an incomplete Run with no run error with the sessions that have no score", () => {
    const details = [1, 2, 0].map((unscored) => runsOf([run(1, result({ outcome: "incomplete", unscored }))])[0].detail);
    expect(details).toEqual(["1 session has no score", "2 sessions have no score", null]);
  });

  it("shows a Run with no result of a Loop that is not running as Running", () => {
    expect(runsOf([run(1, null)])[0]).toMatchObject({ runId: null, text: "Running", detail: null });
  });

  it("marks the Runs after the first n complete Runs as Confirmation", () => {
    const runs = [run(1), run(2, result({ outcome: "incomplete" })), run(3), run(4), run(5), run(6, result({ outcome: "incomplete" })), run(7, null)];
    expect(runsOf(runs).map((r) => [r.number, r.confirmation])).toEqual([[1, false], [2, false], [3, false], [4, false], [5, true], [6, true], [7, true]]);
  });

  it("marks no Run as Confirmation when the Loop settings have no n", () => {
    expect(runsOf(complete(4), null).map((r) => r.confirmation)).toEqual([false, false, false, false]);
  });
});

// The Experiments tab shows these too, so they are tested on their own.
describe("the shared words of an Experiment and its Runs", () => {
  it("gives the text of a Run with a result as its Run row does", () => {
    expect(runResultText(result({ passed: 2, failed: 1 }))).toEqual({ text: "2 of 3 sessions passed", detail: null });
    expect(runResultText(result({ passed: 1, failed: 0 }))).toEqual({ text: "1 of 1 session passed", detail: null });
    expect(runResultText(result({ outcome: "incomplete", unscored: 1 }))).toEqual({ text: "Incomplete", detail: "1 session has no score" });
  });

  it("gives an incomplete Run the words that a run of Kitaru's results uses (kitaruRunLine)", () => {
    for (const unscored of [1, 3]) expect(runResultText(result({ outcome: "incomplete", unscored })).detail).toBe(noScoreText(unscored));
    expect(runResultText(result({ outcome: "incomplete", unscored: 1 })).text).toBe(INCOMPLETE);
  });

  it("finds the confirmation Runs after the first n complete Runs; an incomplete Run does not move the count", () => {
    const runs = [run(1), run(2, result({ outcome: "incomplete" })), run(3), run(4), run(5), run(6, null)];
    expect([...confirmationRuns({ runs }, N)]).toEqual([5, 6]);
    expect([...confirmationRuns({ runs: [...runs].reverse() }, N)]).toEqual([5, 6]);
    expect(confirmationRuns({ runs }, null).size).toBe(0);
  });

  it("gives the reliability score, or the Run it waits for", () => {
    expect(meanCell(experiment(1, { mean: "0.6667" }), N)).toBe("67%");
    expect(meanCell(experiment(1, { state: "running", mean: null, runs: complete(1) }), N)).toBe("Run 2 of 3");
    expect(meanCell(experiment(1, { state: "incomplete", mean: null, runs: complete(2) }), N)).toBe("Run 2 of 3");
  });
});

describe("the detail of an Experiment", () => {
  const edit = (over: Partial<Experiment>) => row(loop([experiment(0), experiment(1, over)]), 1).detail.edit;

  it('labels a prompt edit "System prompt", with no tooltip', () => {
    expect(edit({ proposed_edit: { system_prompt: "Refund in full." }, override: { system_prompt: "Refund in full.", model: "claude-sonnet-5-5" } })).toEqual({ label: "System prompt", title: null });
  });

  it('labels a model edit "Model", with the proposed model as its tooltip', () => {
    expect(edit({ proposed_edit: { model: "claude-opus-5-5" }, override: { system_prompt: "Refund.", model: "claude-opus-5-5" } })).toEqual({ label: "Model", title: "claude-opus-5-5" });
  });

  it("falls back to the override when the backend gives no proposed edit", () => {
    expect(edit({ proposed_edit: null, override: { model: "claude-sonnet-5-5" } })).toEqual({ label: "Model", title: "claude-sonnet-5-5" });
    expect(edit({ override: { system_prompt: "Refund." } })).toEqual({ label: "System prompt", title: null });
  });

  it("names only the fields that differ from the base when the override gives the prompt and the model", () => {
    const l = loop([
      experiment(0),
      experiment(1, { base_experiment: 0, override: { system_prompt: "Refund.", model: "claude-sonnet-5-5" } }),
      experiment(2, { base_experiment: 1, proposed_edit: null, override: { system_prompt: "Refund.", model: "claude-opus-5-5" } }),
      experiment(3, { base_experiment: 1, proposed_edit: null, override: { system_prompt: "Refund in full.", model: "claude-sonnet-5-5" } }),
      experiment(4, { base_experiment: 1, proposed_edit: null, override: { system_prompt: "Refund in full.", model: "claude-opus-5-5" } }),
    ]);
    expect([2, 3, 4].map((n) => row(l, n).detail.edit)).toEqual([
      { label: "Model", title: "claude-opus-5-5" },
      { label: "System prompt", title: null },
      { label: "System prompt and Model", title: "claude-opus-5-5" },
    ]);
  });

  it("compares the override with the Control settings when the base is the Control Experiment", () => {
    const l = loop([experiment(0), experiment(1, { base_experiment: 0, proposed_edit: null, override: { system_prompt: "Refund.", model: "claude-opus-5-5" } })]);
    l.setup.control_prompt = "Refund.";
    l.setup.control_model = "claude-sonnet-5-5";
    expect(row(l, 1).detail.edit).toEqual({ label: "Model", title: "claude-opus-5-5" });
  });

  it("gives the Control Experiment no edit", () => {
    expect(row(loop([experiment(0, { override: { system_prompt: "Agent prompt" } })]), 0).detail.edit).toBeNull();
  });

  it("diffs the prompt against the base's override, line by line", () => {
    const l = loop([experiment(0), experiment(1, { override: { system_prompt: "Be kind.\nRefund." } }), experiment(2, { base_experiment: 1, override: { system_prompt: "Be kind.\nRefund in full.\n" } })]);
    const prompt = row(l, 2).detail.prompt;
    expect(prompt).toEqual({ kind: "diff", before: "Be kind.\nRefund.", after: "Be kind.\nRefund in full.\n" });
    expect(opened(prompt)).toEqual({
      lines: [
        { kind: "same", oldNumber: 1, newNumber: 1, sign: " ", text: "Be kind." },
        { kind: "del", oldNumber: 2, newNumber: null, sign: "−", text: "Refund." },
        { kind: "add", oldNumber: null, newNumber: 2, sign: "+", text: "Refund in full." },
      ],
      countLine: "1 line added · 1 removed · 1 unchanged",
    });
  });

  it("diffs against the Control prompt of the Loop settings when the base is the Control Experiment", () => {
    const l = loop([experiment(0, { override: { system_prompt: "Not this one." } }), experiment(1, { base_experiment: 0, override: { system_prompt: "Refund in full." } })]);
    l.setup.control_prompt = "Refund.";
    const prompt = row(l, 1).detail.prompt;
    expect(prompt).toEqual({ kind: "diff", before: "Refund.", after: "Refund in full." });
    expect(opened(prompt)).toEqual({
      lines: [
        { kind: "del", oldNumber: 1, newNumber: null, sign: "−", text: "Refund." },
        { kind: "add", oldNumber: null, newNumber: 1, sign: "+", text: "Refund in full." },
      ],
      countLine: "1 line added · 1 removed · 0 unchanged",
    });
  });

  it("shows the new prompt with a note when the Control prompt is not known", () => {
    const l = loop([experiment(0), experiment(1, { base_experiment: 0, override: { system_prompt: "Refund in full." } })]);
    l.setup.control_prompt = null;
    expect(row(l, 1).detail.prompt).toEqual({ kind: "full", text: "Refund in full.", note: "The Control Experiment's prompt is not known yet" });
  });

  it("shows the prompt of the Control Experiment in full, or the note when it is not known", () => {
    const l = loop([experiment(0)]);
    l.setup.control_prompt = "Refund.";
    expect(row(l, 0).detail.prompt).toEqual({ kind: "full", text: "Refund.", note: null });
    l.setup.control_prompt = null;
    expect(row(l, 0).detail.prompt).toEqual({ kind: "unknown", note: "The Control Experiment's prompt is not known yet" });
  });

  it("shows the prompt in full when the Experiment did not change it", () => {
    const l = loop([experiment(0), experiment(1, { proposed_edit: { model: "claude-opus-5-5" }, override: { model: "claude-opus-5-5" } })]);
    l.setup.control_prompt = "Refund.";
    expect(row(l, 1).detail.prompt).toEqual({ kind: "full", text: "Refund.", note: "The same prompt as the base" });
  });

  it("takes a field that the override does not give from its base, along the base chain", () => {
    const l = loop([
      experiment(0),
      experiment(1, { base_experiment: 0, override: { system_prompt: "Refund.", model: "claude-sonnet-5-5" } }),
      experiment(2, { base_experiment: 1, override: { model: "claude-opus-5-5" } }),
      experiment(3, { base_experiment: 2, override: { system_prompt: "Refund in full." } }),
    ]);
    l.setup.control_prompt = "Be kind.";
    l.setup.control_model = "claude-haiku-5-5";
    expect(row(l, 2).detail.prompt).toEqual({ kind: "full", text: "Refund.", note: "The same prompt as the base" });
    expect(row(l, 2).detail.model).toBe("claude-sonnet-5-5 → claude-opus-5-5");
    expect(row(l, 3).detail.model).toBe("claude-opus-5-5");
    expect(opened(row(l, 3).detail.prompt).countLine).toBe("1 line added · 1 removed · 0 unchanged");
  });

  it("builds no prompt diff until the detail opens", () => {
    const long = (word: string) => Array.from({ length: 3000 }, (_, i) => `${word} ${i}`).join("\n");
    const l = loop([experiment(0), experiment(1, { override: { system_prompt: long("old") } }), experiment(2, { base_experiment: 1, override: { system_prompt: long("new") } })]);
    const prompt = row(l, 2).detail.prompt;
    expect(prompt).toEqual({ kind: "diff", before: long("old"), after: long("new") });
    expect(prompt).not.toHaveProperty("lines");
  });

  it('shows a model change as "old → new"', () => {
    const l = loop([experiment(0), experiment(1, { base_experiment: 0, override: { model: "claude-sonnet-5-5" } }), experiment(2, { base_experiment: 1, override: { model: "claude-opus-5-5" } })]);
    l.setup.control_model = "claude-haiku-5-5";
    expect(section(l).rows.map((r) => r.detail.model)).toEqual(["claude-haiku-5-5", "claude-haiku-5-5 → claude-sonnet-5-5", "claude-sonnet-5-5 → claude-opus-5-5"]);
  });

  it("shows the model alone when it did not change, or when the base model is not known", () => {
    const l = loop([experiment(0), experiment(1, { override: { system_prompt: "Refund." } }), experiment(2, { base_experiment: 0, override: { model: "claude-opus-5-5" } })]);
    l.setup.control_model = "claude-haiku-5-5";
    expect(row(l, 1).detail.model).toBe("claude-haiku-5-5");
    l.setup.control_model = null;
    expect(section(l).rows.map((r) => r.detail.model)).toEqual(["The Control Experiment's model is not known yet", "The Control Experiment's model is not known yet", "claude-opus-5-5"]);
  });

  it("lists the sessions that did worse by their case names, in case order", () => {
    const l = loop([experiment(0), experiment(1, { worse_sessions: ["s3", "s1", "s9"] })]);
    expect(row(l, 1).detail.worse).toEqual({ sessions: ["refund-1", "refund-3", "s9"], note: null });
  });

  it("says when no session did worse, or when it is not known yet", () => {
    expect(row(loop([experiment(0), experiment(1, { worse_sessions: [] })]), 1).detail.worse).toEqual({ sessions: [], note: "No session did worse than in the Control Experiment" });
    expect(row(loop([experiment(0), experiment(1, { state: "running", mean: null, worse_sessions: null })]), 1).detail.worse).toEqual({ sessions: [], note: "Known after the first 3 complete Runs" });
  });

  it("hides the sessions that did worse for the Control Experiment", () => {
    expect(row(loop([experiment(0, { worse_sessions: ["s1"] })]), 0).detail.worse).toBeNull();
  });

  it("shows the cost of each session next to its cost in the Control Experiment, in case order", () => {
    const sessions = [
      session("s2", { cost_usd: "1.5", cost_runs: 1, control_cost_usd: "0.003", control_cost_runs: 1 }),
      session("s1", { cost_usd: "0.42", cost_runs: 6, control_cost_usd: "0.3", control_cost_runs: 5 }),
    ];
    expect(row(loop([experiment(0), experiment(1, { sessions })]), 1).detail.costs).toEqual([
      { sessionId: "s1", name: "refund-1", text: "$0.420 · 6 Runs | Control $0.300 · 5 Runs" },
      { sessionId: "s2", name: "refund-2", text: "$1.50 · 1 Run | Control $0.00300 · 1 Run" },
    ]);
  });

  it("shows the Control Experiment's cost of each session once", () => {
    const sessions = [session("s1", { cost_usd: "0.3", cost_runs: 3, control_cost_usd: "0.3", control_cost_runs: 3 })];
    expect(row(loop([experiment(0, { sessions })]), 0).detail.costs).toEqual([{ sessionId: "s1", name: "refund-1", text: "$0.300 · 3 Runs" }]);
  });

  it("lists each evaluator that the Control Experiment removed, with the reason", () => {
    const removed_evaluators = [{ evaluator: "tone@2", reason: "It gave no verdict for any session." }, { evaluator: "length@1", reason: "Every result was N/A." }];
    expect(row(loop([experiment(0, { removed_evaluators })]), 0).detail.removed).toEqual(["Removed: tone@2 — It gave no verdict for any session.", "Removed: length@1 — Every result was N/A."]);
    expect(row(loop([experiment(0)]), 0).detail.removed).toEqual([]);
  });

  it("lists removed evaluators only for the Control Experiment", () => {
    expect(row(loop([experiment(0), experiment(1, { removed_evaluators: [{ evaluator: "tone@2", reason: "No verdict." }] })]), 1).detail.removed).toEqual([]);
  });
});

describe("the cases of a backend Loop, from the cohort", () => {
  it("puts the sessions in the order of their number, and names each by its case", () => {
    const sessions = [
      { session: { id: "s3", name: "refund-3 run 1", number: 3 } },
      { session: { id: "s1", name: "refund-1", number: 1 } },
      { session: { id: "s2", name: null, number: 2 } },
    ];
    expect(cohortCases(sessions)).toEqual([{ id: "s1", name: "refund-1" }, { id: "s2", name: "#2" }, { id: "s3", name: "refund-3" }]);
  });
});

describe("the evaluator squares of a Run", () => {
  type RunSession = Result["sessions"][number];
  const evaluation = (passed: boolean | null, over: { counts?: boolean; n_a?: boolean } = {}) => ({ passed, counts: true, n_a: false, ...over });
  const runSession = (id: string, evaluations: RunSession["evaluations"], over: Partial<RunSession> = {}): RunSession => ({ session_id: id, result: "pass", cost_usd: "0.1", evaluations, ...over });
  const twoEvaluators = (l: LoopDetail) => ({ ...l, setup: { ...l.setup, evaluators: [{ ref: "policy@1" }, { ref: "tone@2" }] } });
  const columns = (sessions: RunSession[]) => section(twoEvaluators(loop([experiment(1, { runs: [run(1, result({ sessions }))] })]))).rows[0].runs[0].evaluators;
  const states = (sessions: RunSession[]) => columns(sessions).map((c) => [c.name, c.squares.map((sq) => [sq.sessionId, sq.state])]);

  it("has one column for each gating evaluator, with a square for each session in case order", () => {
    const sessions = [runSession("s2", { "policy@1": evaluation(true), "tone@2": evaluation(false) }), runSession("s1", { "policy@1": evaluation(false), "tone@2": evaluation(true) })];
    expect(columns(sessions).map((c) => [c.ref, c.name, c.removed])).toEqual([["policy@1", "policy", null], ["tone@2", "tone", null]]);
    expect(states(sessions)).toEqual([
      ["policy", [["s1", "fail"], ["s2", "pass"]]],
      ["tone", [["s1", "pass"], ["s2", "fail"]]],
    ]);
  });

  it("shows grey for a result that does not count, whatever the evaluator gave", () => {
    const sessions = [runSession("s1", { "policy@1": evaluation(true, { counts: false }), "tone@2": evaluation(false, { counts: false }) }, { result: "not_counted" })];
    expect(states(sessions)).toEqual([["policy", [["s1", "not-counted"]]], ["tone", [["s1", "not-counted"]]]]);
  });

  it("shows red for an N/A of an evaluator that applies, and grey for one that does not", () => {
    const sessions = [runSession("s1", { "policy@1": evaluation(null, { n_a: true }), "tone@2": evaluation(null, { n_a: true, counts: false }) }, { result: "fail" })];
    expect(states(sessions)).toEqual([["policy", [["s1", "fail"]]], ["tone", [["s1", "not-counted"]]]]);
  });

  it("names each square by its case, its evaluator and what the evaluation gave", () => {
    const sessions = [
      runSession("s1", { "policy@1": evaluation(true), "tone@2": evaluation(false) }, { result: "fail" }),
      runSession("s2", { "policy@1": evaluation(null, { n_a: true }), "tone@2": evaluation(true, { counts: false }) }, { result: "fail" }),
    ];
    expect(columns(sessions).map((c) => c.squares.map((sq) => sq.label))).toEqual([
      ["refund-1 · policy: Pass", "refund-2 · policy: N/A, which counts as a fail"],
      ["refund-1 · tone: Fail", "refund-2 · tone: Not counted"],
    ]);
  });

  // A session with two replays has evaluations, but the Run could not score it.
  it("hatches each square of a session that the Run could not score, whatever the evaluator gave", () => {
    const sessions = [runSession("s1", {}, { result: "unscored" }), runSession("s2", { "policy@1": evaluation(true), "tone@2": evaluation(false) }, { result: "unscored" })];
    expect(states(sessions)).toEqual([["policy", [["s1", "unscored"], ["s2", "unscored"]]], ["tone", [["s1", "unscored"], ["s2", "unscored"]]]]);
    expect(columns(sessions)[0].squares[0].label).toBe("refund-1 · policy: No score");
  });

  // A Loop can end while a Run is open. That Run is never collected, so its squares would stay pending for good.
  it("has columns with no squares for a Run with no result of a Loop that is not running", () => {
    const l = twoEvaluators(loop([experiment(1, { sessions: [session("s1"), session("s2")], runs: [run(1, null)] })], { status: "cancelled" }));
    const r = section(l).rows[0].runs[0];
    expect([r.text, r.evaluators.map((c) => [c.name, c.squares])]).toEqual(["Running", [["policy", []], ["tone", []]]]);
  });

  // The backend sends null there. The page does not rely on that.
  it("shows no Provisional results for a Run with no result of a Loop that is not running", () => {
    const provisional = [{ session_id: "s1", result: "pass" as const, evaluations: { "policy@1": evaluation(true), "tone@2": evaluation(true) } }];
    const l = twoEvaluators(loop([experiment(1, { sessions: [session("s1"), session("s2")], runs: [{ ...run(1, null), provisional }] })], { status: "cancelled" }));
    const r = section(l).rows[0].runs[0];
    expect([r.text, r.evaluators.map((c) => [c.name, c.squares])]).toEqual(["Running", [["policy", []], ["tone", []]]]);
  });

  // The open Run (see "Open Run" in GLOSSARY.md). The cohort order of the
  // Experiment differs from the case order s1, s2, s3.
  describe("the open Run of a running Loop", () => {
    type Provisional = NonNullable<Run["provisional"]>;
    const cohort = [session("s2"), session("s3"), session("s1")];
    const passes = { "policy@1": evaluation(true), "tone@2": evaluation(true) };
    const openLoop = (r: Run, over: Partial<LoopDetail> = {}, sessions = cohort) =>
      twoEvaluators(loop([experiment(1, { state: "running", mean: null, sessions, runs: [r] })], { status: "running", outcome: null, ...over }));
    const openRun = (provisional: Provisional | null): Run => ({ ...run(1, null), provisional });
    const shown = (l: LoopDetail) => {
      const r = section(l).rows[0].runs[0];
      return { text: r.text, squares: r.evaluators.map((c) => [c.name, c.squares.map((sq) => [sq.sessionId, sq.state])]) };
    };

    // `provisional` is null before the first read of the open Run. A backend
    // before Provisional results sends no `provisional` field.
    it("shows each session as pending when the backend gives no Provisional results", () => {
      const older = openRun(null) as Partial<Run>;
      delete older.provisional;
      const pending = {
        text: "Running",
        squares: [
          ["policy", [["s1", "pending"], ["s2", "pending"], ["s3", "pending"]]],
          ["tone", [["s1", "pending"], ["s2", "pending"], ["s3", "pending"]]],
        ],
      };
      expect(shown(openLoop(openRun(null)))).toEqual(pending);
      expect(shown(openLoop(older as Run))).toEqual(pending);
    });

    it("counts no scored session when the Provisional results are empty", () => {
      expect(shown(openLoop(openRun([])))).toEqual({
        text: "Running, 0 of 3 sessions scored",
        squares: [
          ["policy", [["s1", "pending"], ["s2", "pending"], ["s3", "pending"]]],
          ["tone", [["s1", "pending"], ["s2", "pending"], ["s3", "pending"]]],
        ],
      });
    });

    it("fills the square of each session that has a Provisional result, and leaves the others pending", () => {
      const provisional: Provisional = [
        { session_id: "s3", result: "not_counted", evaluations: { "policy@1": evaluation(true, { counts: false }), "tone@2": evaluation(null, { n_a: true, counts: false }) } },
        { session_id: "s1", result: "fail", evaluations: { "policy@1": evaluation(true), "tone@2": evaluation(false) } },
      ];
      expect(shown(openLoop(openRun(provisional)))).toEqual({
        text: "Running, 2 of 3 sessions scored",
        squares: [
          ["policy", [["s1", "pass"], ["s2", "pending"], ["s3", "not-counted"]]],
          ["tone", [["s1", "fail"], ["s2", "pending"], ["s3", "not-counted"]]],
        ],
      });
    });

    it("has no pending square when each session has a Provisional result", () => {
      const provisional: Provisional = [
        { session_id: "s2", result: "pass", evaluations: passes },
        { session_id: "s3", result: "fail", evaluations: { "policy@1": evaluation(false), "tone@2": evaluation(null, { n_a: true }) } },
        { session_id: "s1", result: "pass", evaluations: passes },
      ];
      expect(shown(openLoop(openRun(provisional)))).toEqual({
        text: "Running, 3 of 3 sessions scored",
        squares: [
          ["policy", [["s1", "pass"], ["s2", "pass"], ["s3", "fail"]]],
          ["tone", [["s1", "pass"], ["s2", "pass"], ["s3", "fail"]]],
        ],
      });
    });

    // The backend leaves a session with no score out of the Provisional results. The page shows one that it gets.
    it("hatches the square of a Provisional result with no score, and counts it", () => {
      const provisional: Provisional = [{ session_id: "s2", result: "unscored", evaluations: {} }];
      expect(shown(openLoop(openRun(provisional)))).toEqual({
        text: "Running, 1 of 3 sessions scored",
        squares: [
          ["policy", [["s1", "pending"], ["s2", "unscored"], ["s3", "pending"]]],
          ["tone", [["s1", "pending"], ["s2", "unscored"], ["s3", "pending"]]],
        ],
      });
    });

    it("writes one session in the singular", () => {
      expect(shown(openLoop(openRun([]), {}, [session("s1")])).text).toBe("Running, 0 of 1 session scored");
    });

    // The backend saves the row of a Run before it sends the Run to Kitaru (ADR 0014 of `evalve-deploy`, point 2).
    it("shows the same squares before and after the Run gets its Kitaru run", () => {
      const started = { ...openRun([]), run_id: "run-1" };
      expect(shown(openLoop(started))).toEqual(shown(openLoop(openRun([]))));
    });

    // No square moves when the backend collects the Run.
    it("puts the squares in case order, in the order of the squares of the collected Run", () => {
      const ids = ["s2", "s3", "s1"];
      const order = (r: Run) => section(openLoop(r)).rows[0].runs[0].evaluators.map((c) => c.squares.map((sq) => sq.sessionId));
      const open = order(openRun(ids.map((id) => ({ session_id: id, result: "pass", evaluations: passes }))));
      const collected = order(run(1, result({ sessions: ids.map((id) => runSession(id, passes)) })));
      expect(open).toEqual([["s1", "s2", "s3"], ["s1", "s2", "s3"]]);
      expect(collected).toEqual(open);
    });

    it("names a pending square by its case and its evaluator, and gives no square of the open Run a link", () => {
      const provisional: Provisional = [{ session_id: "s1", result: "pass", evaluations: passes }];
      const squares = section(openLoop(openRun(provisional))).rows[0].runs[0].evaluators[0].squares;
      expect(squares.map((sq) => [sq.label, sq.resultSessionId])).toEqual([
        ["refund-1 · policy: Pass", null],
        ["refund-2 · policy: Pending", null],
        ["refund-3 · policy: Pending", null],
      ]);
    });

    // The text counts each entry: the page does not filter the Provisional results.
    it("gives no square to a Provisional result whose session is not in the Experiment", () => {
      const provisional: Provisional = [{ session_id: "s9", result: "pass", evaluations: passes }];
      expect(shown(openLoop(openRun(provisional), {}, [session("s1")]))).toEqual({
        text: "Running, 1 of 1 session scored",
        squares: [["policy", [["s1", "pending"]]], ["tone", [["s1", "pending"]]]],
      });
    });

    it("has no squares in the column of an evaluator removed after the Control Experiment", () => {
      const control = experiment(0, { removed_evaluators: [{ evaluator: "tone@2", reason: "It applies to no session." }] });
      const l = loop([control, experiment(1, { state: "running", mean: null, sessions: cohort, runs: [openRun([])] })], { status: "running", outcome: null });
      expect(section(l).rows[1].runs[0].evaluators.map((c) => [c.name, c.removed, c.squares.map((sq) => sq.state)])).toEqual([
        ["policy", null, ["pending", "pending", "pending"]],
        ["tone", "Removed after the Control Experiment", []],
      ]);
    });

    // The Experiment has three sessions, and the result of the Run has two.
    it("takes the squares of a collected Run from its result, as for a Loop that is not running", () => {
      const sessions = [runSession("s2", { "policy@1": evaluation(false), "tone@2": evaluation(true) }, { result: "fail" }), runSession("s1", passes)];
      const collected = run(1, result({ sessions }));
      const expected = { text: "2 of 3 sessions passed", squares: [["policy", [["s1", "pass"], ["s2", "fail"]]], ["tone", [["s1", "pass"], ["s2", "pass"]]]] };
      expect(shown(openLoop(collected))).toEqual(expected);
      expect(shown(openLoop(collected, { status: "completed", outcome: "max_experiments" }))).toEqual(expected);
    });
  });

  // The removed evaluator leaves the Loop settings when the Loop goes on to a change.
  it('shows "Removed after the Control Experiment" and no squares in the column of a removed evaluator after the Control Experiment', () => {
    const sessions = [runSession("s1", { "policy@1": evaluation(true), "tone@2": evaluation(null, { n_a: true, counts: false }) })];
    const control = experiment(0, { runs: [run(1, result({ sessions }))], removed_evaluators: [{ evaluator: "tone@2", reason: "It applies to no session." }] });
    const later = experiment(1, { runs: [run(1, result({ sessions: [runSession("s1", { "policy@1": evaluation(true) })] }))] });
    const rows = section(loop([control, later])).rows;
    const cols = (r: number) => rows[r].runs[0].evaluators.map((c) => [c.name, c.removed, c.squares.map((sq) => sq.state)]);
    expect(cols(0)).toEqual([["policy", null, ["pass"]], ["tone", null, ["not-counted"]]]);
    expect(cols(1)).toEqual([["policy", null, ["pass"]], ["tone", "Removed after the Control Experiment", []]]);
  });

  describe("the links of the squares", () => {
    type RunDetail = NonNullable<ExperimentsInput["evidence"]>[number];
    type Evidence = NonNullable<RunDetail["evidence"]>[number];
    const caseEvidence = (baseline: string, resultSession: string | null): Evidence => ({
      baseline_session_id: baseline, result_session_id: resultSession, case: baseline, cost_usd: "0.1", counts: true, error: null, evaluations: {}, passed: true, replay_id: `replay-${baseline}`, replay_status: "completed", reply: null, result_status: "completed",
    });
    const detail = (experimentNumber: number, number: number, evidence: Evidence[] | null): RunDetail => ({
      loop_id: "loop-657", experiment_number: experimentNumber, number, evidence, failed_count: 0, failed_cases: [], result: null, provisional: null, run_id: `run-${number}`, agent_version_id: "av", cohort_version_id: "cv", collected_at: null, estimated_cost_usd: "0.4", submit_started_at: "2026-12-03T10:00:00Z",
    });
    const sessions = [runSession("s1", { "policy@1": evaluation(true) }), runSession("s2", { "policy@1": evaluation(false) }, { result: "fail" })];
    const l = loop([experiment(0, { runs: [run(1, result({ sessions }))] }), experiment(1, { runs: [run(1, result({ sessions })), run(2, result({ sessions }))] })]);
    const links = (evidence?: RunDetail[]) => experimentsSection({ loop: l, cases, evidence }).rows.map((r) => r.runs.map((run) => run.evaluators[0].squares.map((sq) => [sq.state, sq.resultSessionId])));

    it("has no links before the evidence of a Run loads, and the same colours", () => {
      expect(links()).toEqual([[[["pass", null], ["fail", null]]], [[["pass", null], ["fail", null]], [["pass", null], ["fail", null]]]]);
    });

    it("links each square of a Run whose evidence loaded to its result session", () => {
      const evidence = [detail(1, 2, [caseEvidence("s2", "result-2"), caseEvidence("s1", "result-1")])];
      expect(links(evidence)).toEqual([[[["pass", null], ["fail", null]]], [[["pass", null], ["fail", null]], [["pass", "result-1"], ["fail", "result-2"]]]]);
    });

    it("has no link for a session whose replay has no result session yet, or that the evidence does not list", () => {
      const evidence = [detail(0, 1, [caseEvidence("s1", null)]), detail(1, 1, null)];
      expect(links(evidence)).toEqual([[[["pass", null], ["fail", null]]], [[["pass", null], ["fail", null]], [["pass", null], ["fail", null]]]]);
    });
  });
});

describe("the Runs whose evidence the page loads", () => {
  const l = loop([experiment(0), experiment(1, { runs: [run(1), run(2, result({ outcome: "incomplete" })), run(3, null)] }), experiment(2)]);

  it("loads nothing while no Experiment shows its Runs", () => {
    expect(shownRuns(l, [])).toEqual([]);
  });

  it("loads each Run with a result of each Experiment that shows its Runs", () => {
    expect(shownRuns(l, [1])).toEqual([{ experiment: 1, run: 1 }, { experiment: 1, run: 2 }]);
    expect(shownRuns(l, [2, 0]).map((r) => [r.experiment, r.run])).toEqual([[0, 1], [0, 2], [0, 3], [2, 1], [2, 2], [2, 3]]);
  });
});

describe("the warnings of a backend Loop page", () => {
  it("says that the page shows session ids when the cases of the cohort could not load", () => {
    expect(casesWarning(true)).toBe("Could not load the names of the cohort's sessions, so the page shows their ids.");
    expect(casesWarning(false)).toBeNull();
  });

  it("counts the Runs whose result sessions could not load", () => {
    expect(evidenceWarning(0)).toBeNull();
    expect(evidenceWarning(1)).toBe("Could not load the result sessions of 1 Run, so their squares have no links.");
    expect(evidenceWarning(3)).toBe("Could not load the result sessions of 3 Runs, so their squares have no links.");
  });
});
