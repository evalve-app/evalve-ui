import { describe, expect, it } from "vitest";
import { loopEnd, type LoopEndLoop } from "./loopEnd";

type Experiment = LoopEndLoop["experiments"][number];
type Run = Experiment["runs"][number];

const completeRun = (number: number) => ({ number, result: { outcome: "complete" } }) as unknown as Run;

const experiment = (number: number, over: Partial<Experiment> = {}): Experiment =>
  ({ number, name: `evalve-loop-exp-${number}`, experiment_id: `exp-${number}`, override: {}, change: "", state: "complete", mean: "0.5000", confirmation_mean: null, worse_sessions: number === 0 ? [] : null, sessions: [], runs: [1, 2, 3, 4, 5].map(completeRun), ...over }) as Experiment;

const loop = (over: Partial<LoopEndLoop> = {}): LoopEndLoop =>
  ({
    status: "completed",
    outcome: "max_experiments",
    reason: null,
    winner: null,
    best_experiment: null,
    no_experiment_did_better: false,
    experiments: [experiment(0, { mean: "0.5100" }), experiment(1), experiment(2)],
    setup: { n: 5, k: 3, target: "0.9000", max_experiments: 6, draft_pr: false },
    created_at: "2026-12-03T10:00:00Z",
    updated_at: "2026-12-03T12:10:00Z",
    ...over,
  }) as LoopEndLoop;

const names: Record<string, string> = { s1: "refund-01", s2: "refund-02" };
const sessionName = (id: string) => names[id] ?? id;

describe("the Final results of a backend Loop", () => {
  it("shows nothing while the Loop runs", () => {
    expect(loopEnd(loop({ status: "running", outcome: null }))).toBeNull();
  });

  it("names the winner of a passed Loop, with the mean of its first n Runs and of its confirmation Runs", () => {
    const winner = { experiment: 2, experiment_id: "exp-2", override: {}, change: "", mean: "0.8200", confirmation_mean: "0.8000" };
    const r = loopEnd(loop({ outcome: "passed", winner, experiments: [experiment(0), experiment(1), experiment(2, { worse_sessions: ["s1"] })] }), sessionName)!;
    expect(r.badge).toEqual({ label: "Completed", tone: "success" });
    expect(r.line).toBe("Experiment 2 is the winner. The Loop ran for 2 h 10 min.");
    expect(r.cards.slice(0, 2)).toEqual([
      { label: "Winner score", value: "82%", sub: "First 5 Runs", tone: "success" },
      { label: "Confirmation score", value: "80%", sub: "5 Runs to confirm", tone: "success" },
    ]);
    expect(r.cards.map((c) => c.label)).not.toContain("Control Experiment");
    expect(r.worse).toEqual({ text: "1 session did worse than in the Control Experiment", sessions: [{ id: "s1", name: "refund-01" }] });
    expect(r.note).toEqual({ title: "Nothing was changed in your agent", text: "The Loop only changed its own copy." });
  });

  const passed = (draft_pr: LoopEndLoop["draft_pr"]) => loop({
    outcome: "passed",
    setup: { ...loop().setup, draft_pr: true },
    winner: { experiment: 1, experiment_id: "exp-1", override: {}, change: "", mean: "0.92", confirmation_mean: "0.90" },
    experiments: [experiment(0), experiment(1, {
      runs: [{ ...completeRun(1), collected_at: "2026-12-03T12:10:00Z" }],
    })],
    updated_at: "2026-12-03T13:10:00Z",
    draft_pr,
  });

  it("replaces the note with the opened draft PR and keeps the Winner and Loop duration", () => {
    const url = "https://github.com/example/agent/pull/42";
    const branch = "evalve-loop-42";
    const commit = "0123456789abcdef0123456789abcdef01234567";
    const view = loopEnd(passed({ state: "opened", url, branch, commit }));
    expect(view?.badge?.label).toBe("Completed");
    expect(view?.line).toBe("Experiment 1 is the winner. The Loop ran for 2 h 10 min.");
    expect(view?.note).toEqual({
      title: "Draft PR opened", prUrl: url, prDetails: [{ label: "Branch", value: branch }, { label: "Commit", value: commit }],
    });
  });

  it("explains why a draft PR was not created", () => {
    const reason = "The Winner has no system prompt change.";
    expect(loopEnd(passed({ state: "not_created", reason }))?.note).toEqual({ title: "No draft PR was created", text: reason });
  });

  it("explains why a draft PR attempt failed and when the coding agent will try again", () => {
    expect(loopEnd(passed({ state: "failed", reason: "GitHub could not be reached." }))?.note).toEqual({
      title: "The draft PR hasn’t been created yet",
      text: "GitHub could not be reached. The Loop owner’s coding agent will try again the next time it checks the Loop’s status.",
    });
  });

  it("waits for the Loop owner's coding agent when no report is stored", () => {
    expect(loopEnd(passed(null))?.note).toEqual({
      title: "Waiting for a draft PR result", text: "Waiting for the Loop owner’s coding agent to check status and report the draft PR result.",
    });
  });

  it("shows no draft PR result for a different Loop outcome", () => {
    expect(loopEnd({ ...passed(null), outcome: "already_passing" })?.note).toEqual({
      title: "Nothing was changed in your agent", text: "The Loop only changed its own copy.",
    });
  });

  it("says that the Control Experiment already met the target, with its mean and the target", () => {
    const winner = { experiment: 0, experiment_id: "exp-0", override: {}, change: "", mean: "0.9300", confirmation_mean: null };
    const r = loopEnd(loop({ outcome: "already_passing", winner, experiments: [experiment(0, { mean: "0.9300" })] }))!;
    expect(r.badge).toEqual({ label: "Completed", tone: "success" });
    expect(r.line).toBe("The Control Experiment already met the target. The Loop ran for 2 h 10 min.");
    expect(r.cards).toEqual([
      { label: "Control Experiment", value: "93%", sub: "5 Runs", tone: "success" },
      { label: "Target", value: "90%", tone: "success", sub: "set when the Loop started" },
    ]);
    expect(r.rounding).toEqual([]);
    expect(r.worse).toBeUndefined();
    expect(r.line).not.toMatch(/winner/i);
  });

  it("displays the effective target for a relative Loop that is already passing", () => {
    const r = loopEnd(loop({
      outcome: "already_passing",
      setup: { ...loop().setup, target: null, effective_target: "1.00" },
      experiments: [experiment(0, { mean: "1.0" })],
    }))!;
    expect(r.cards[1]).toEqual({
      label: "Target", value: "100%", tone: "success", sub: "based on Control",
    });
  });

  it("shows the actual Control mean of 0.996 against the default target, and explains the rounding", () => {
    const winner = { experiment: 0, experiment_id: "exp-0", override: {}, change: "", mean: "0.996", confirmation_mean: null };
    const r = loopEnd(loop({ outcome: "already_passing", winner, setup: { n: 5, k: 3, target: "1.0", max_experiments: 6 } as LoopEndLoop["setup"], experiments: [experiment(0, { mean: "0.996" })] }))!;
    expect(r.cards.map((c) => c.value)).toEqual(["99.6%", "100%"]);
    expect(r.rounding).toEqual(["Met the target after rounding to 100% for the target check."]);
  });

  it("explains which mean of a passed winner met a relative Target after rounding", () => {
    const winner = { experiment: 1, experiment_id: "exp-1", override: {}, change: "", mean: "0.90", confirmation_mean: "0.8571428571428571428571428571" };
    const r = loopEnd(loop({ outcome: "passed", winner, setup: { n: 5, k: 3, target: null, effective_target: "0.86", improvement_over_control: "0.5", max_experiments: 6 } as LoopEndLoop["setup"] }))!;
    expect(r.cards.slice(0, 2).map((c) => c.value)).toEqual(["90%", "86%"]);
    expect(r.rounding).toEqual(["Confirmation score: Met the target after rounding to 86% for the target check."]);
  });

  it("shows one note when the Winner and Confirmation scores both reach the Target after rounding", () => {
    const mean = "0.8571428571428571428571428571";
    const winner = { experiment: 1, experiment_id: "exp-1", override: {}, change: "", mean, confirmation_mean: mean };
    const setup = { ...loop().setup, target: null, effective_target: "0.86", improvement_over_control: "0.5" };
    const results = loopEnd(loop({ outcome: "passed", winner, setup }))!;
    expect(results.cards.slice(0, 2).map((card) => card.value)).toEqual(["86%", "86%"]);
    expect(results.rounding).toEqual(["Met the target after rounding to 86% for the target check."]);
  });

  const best = { experiment: 2, experiment_id: "exp-2", override: {}, change: "", mean: "0.6400", runs: 5, control_mean: "0.5100", control_runs: 5, system_prompt_omitted: false };

  it("names the best Experiment after the limit on Experiments, and does not call it a winner", () => {
    const r = loopEnd(loop({ outcome: "max_experiments", best_experiment: best, experiments: [experiment(0), experiment(1), experiment(2, { worse_sessions: ["s1", "s2"] })] }), sessionName)!;
    expect(r.badge).toEqual({ label: "Stopped", tone: "neutral" });
    expect(r.line).toBe("The limit on Experiments ended the Loop. Best Experiment: Experiment 2. The Loop ran for 2 h 10 min.");
    expect(r.cards).toEqual([
      { label: "Experiment 2", value: "64%", sub: "5 Runs" },
      { label: "Control Experiment", value: "51%", sub: "5 Runs" },
      { label: "Experiments", value: "2", sub: "after the Control Experiment · limit 6" },
    ]);
    expect(r.worse).toEqual({ text: "2 sessions did worse than in the Control Experiment", sessions: [{ id: "s1", name: "refund-01" }, { id: "s2", name: "refund-02" }] });
    expect(JSON.stringify(r)).not.toMatch(/winner/i);
  });

  it("names the best Experiment after the budget", () => {
    const r = loopEnd(loop({ outcome: "budget_reached", best_experiment: { ...best, runs: 10 } }))!;
    expect(r.line).toBe("The budget ended the Loop. Best Experiment: Experiment 2. The Loop ran for 2 h 10 min.");
    expect(r.cards[0]).toEqual({ label: "Experiment 2", value: "64%", sub: "10 Runs" });
  });

  it("says when no Experiment did better than the Control Experiment", () => {
    const r = loopEnd(loop({ outcome: "max_experiments", no_experiment_did_better: true }))!;
    expect(r.line).toBe("The limit on Experiments ended the Loop. No Experiment did better than the Control Experiment. The Loop ran for 2 h 10 min.");
    expect(r.cards[0]).toEqual({ label: "Control Experiment", value: "51%", sub: "5 Runs" });
    expect(r.worse).toBeUndefined();
  });

  it("says when a limit ended the Loop before any Experiment finished all of its Runs", () => {
    const r = loopEnd(loop({ outcome: "budget_reached", experiments: [experiment(0, { mean: "0.5100" }), experiment(1, { state: "running", mean: null, runs: [completeRun(1)] })] }))!;
    expect(r.line).toBe("The budget ended the Loop before any Experiment finished all of its Runs. The Loop ran for 2 h 10 min.");
    expect(r.cards).toEqual([
      { label: "Control Experiment", value: "51%", sub: "5 Runs" },
      { label: "Experiments", value: "1", sub: "after the Control Experiment · limit 6" },
    ]);
  });

  it.each([
    ["cancelled", "stopped_by_user", "The Loop owner canceled the Loop."],
    ["cancelled", "stopped_idle", "No change came before the wait limit."],
    ["failed", "error", "The Loop ended with an error."],
  ] as const)("says that a %s Loop (%s) did not finish, with no best Experiment", (status, outcome, reason) => {
    const r = loopEnd(loop({ status, outcome, best_experiment: best }))!;
    expect(r).toEqual({ badge: status === "failed" ? { label: "Failed", tone: "destructive" } : { label: "Canceled", tone: "neutral" }, line: `The Loop did not finish. ${reason}`, cards: [], worse: null, note: null });
  });

  it("gives the reason of the backend for a Loop that did not finish", () => {
    expect(loopEnd(loop({ status: "failed", outcome: "error", reason: "Kitaru refused the replay." }))!.line).toBe("The Loop did not finish. Kitaru refused the replay.");
  });

  it("says when no session did worse", () => {
    const winner = { experiment: 1, experiment_id: "exp-1", override: {}, change: "", mean: "0.9000", confirmation_mean: "0.9000" };
    const r = loopEnd(loop({ outcome: "passed", winner, experiments: [experiment(0), experiment(1, { worse_sessions: [] })] }))!;
    expect(r.worse).toEqual({ text: "No session did worse than in the Control Experiment.", sessions: [] });
  });

  it("keeps the id of each session that did worse, also when two sessions have the same name", () => {
    const winner = { experiment: 1, experiment_id: "exp-1", override: {}, change: "", mean: "0.9000", confirmation_mean: "0.9000" };
    const r = loopEnd(loop({ outcome: "passed", winner, experiments: [experiment(0), experiment(1, { worse_sessions: ["s1", "s2"] })] }), () => "refund")!;
    expect(r.worse!.sessions).toEqual([{ id: "s1", name: "refund" }, { id: "s2", name: "refund" }]);
  });

  it("leaves the duration out when the times are missing", () => {
    expect(loopEnd(loop({ outcome: "max_experiments", no_experiment_did_better: true, updated_at: "" }))!.line).toBe("The limit on Experiments ended the Loop. No Experiment did better than the Control Experiment.");
  });
});
