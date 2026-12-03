import { describe, expect, it } from "vitest";
import { loopEnd, meanText, type LoopEndLoop } from "./loopEnd";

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
    setup: { n: 5, k: 3, target: "0.9000", max_experiments: 6 },
    created_at: "2026-12-03T10:00:00Z",
    updated_at: "2026-12-03T12:10:00Z",
    ...over,
  }) as LoopEndLoop;

const names: Record<string, string> = { s1: "refund-01", s2: "refund-02" };
const sessionName = (id: string) => names[id] ?? id;

describe("the mean of the backend", () => {
  it("shows a percentage with up to two decimals, and a dash for a missing value", () => {
    expect(meanText("0.8250")).toBe("82.5%");
    expect(meanText("0.82555")).toBe("82.56%");
    expect(meanText("1")).toBe("100%");
    expect(meanText(null)).toBe("—");
  });

  it("never shows an actual mean below its target as the target", () => {
    expect(meanText("0.996", "1.0")).toBe("99.6%");
    expect(meanText("0.99996", "1.0")).toBe("99.996%");
  });
});

describe("the Final results of a backend Loop", () => {
  it("shows nothing while the Loop runs", () => {
    expect(loopEnd(loop({ status: "running", outcome: null }))).toBeNull();
  });

  it("names the winner of a passed Loop, with the mean of its first n Runs and of its confirmation Runs", () => {
    const winner = { experiment: 2, experiment_id: "exp-2", override: {}, change: "", mean: "0.8200", confirmation_mean: "0.8000" };
    const r = loopEnd(loop({ outcome: "passed", winner, experiments: [experiment(0), experiment(1), experiment(2, { worse_sessions: ["s1"] })] }), sessionName)!;
    expect(r.badge).toEqual({ label: "Passed", tone: "success" });
    expect(r.line).toBe("Experiment 2 is the winner. The Loop ran for 2 h 10 min.");
    expect(r.cards.slice(0, 2)).toEqual([
      { label: "First 5 Runs", value: "82%", sub: "mean" },
      { label: "Confirmation 5 Runs", value: "80%", sub: "mean" },
    ]);
    expect(r.cards.map((c) => c.label)).not.toContain("Control Experiment");
    expect(r.worse).toEqual({ text: "1 session did worse than in the Control Experiment", sessions: [{ id: "s1", name: "refund-01" }] });
    expect(r.note).toEqual({ title: "Nothing was changed in your agent", text: "The Loop only changed its own copy. The change of the winner is in the Experiments section." });
  });

  it("says that the Control Experiment already met the target, with its mean and the target", () => {
    const winner = { experiment: 0, experiment_id: "exp-0", override: {}, change: "", mean: "0.9300", confirmation_mean: null };
    const r = loopEnd(loop({ outcome: "already_passing", winner, experiments: [experiment(0, { mean: "0.9300" })] }))!;
    expect(r.badge).toEqual({ label: "Passed", tone: "success" });
    expect(r.line).toBe("The Control Experiment already met the target. The Loop ran for 2 h 10 min.");
    expect(r.cards).toEqual([
      { label: "Control Experiment", value: "93%", sub: "mean over 5 Runs" },
      { label: "Target", value: "90%", sub: "set when the Loop started" },
    ]);
    expect(r.rounding).toEqual([]);
    expect(r.worse).toBeUndefined();
    expect(r.line).not.toMatch(/winner/i);
  });

  it("shows the actual Control mean of 0.996 against the default target, and explains the rounding", () => {
    const winner = { experiment: 0, experiment_id: "exp-0", override: {}, change: "", mean: "0.996", confirmation_mean: null };
    const r = loopEnd(loop({ outcome: "already_passing", winner, setup: { n: 5, k: 3, target: "1.0", max_experiments: 6 } as LoopEndLoop["setup"], experiments: [experiment(0, { mean: "0.996" })] }))!;
    expect(r.cards.map((c) => c.value)).toEqual(["99.6%", "100%"]);
    expect(r.rounding).toEqual(["Met the target after rounding: 99.6% rounds to 100% for the target check."]);
  });

  it("explains which mean of a passed winner met a custom target after rounding", () => {
    const winner = { experiment: 1, experiment_id: "exp-1", override: {}, change: "", mean: "0.82", confirmation_mean: "0.79996" };
    const r = loopEnd(loop({ outcome: "passed", winner, setup: { n: 5, k: 3, target: "0.80", max_experiments: 6 } as LoopEndLoop["setup"] }))!;
    expect(r.cards.slice(0, 2).map((c) => c.value)).toEqual(["82%", "79.996%"]);
    expect(r.rounding).toEqual(["Confirmation 5 Runs: Met the target after rounding: 79.996% rounds to 80% for the target check."]);
  });

  const best = { experiment: 2, experiment_id: "exp-2", override: {}, change: "", mean: "0.6400", runs: 5, control_mean: "0.5100", control_runs: 5 };

  it("names the best Experiment after the limit on Experiments, and does not call it a winner", () => {
    const r = loopEnd(loop({ outcome: "max_experiments", best_experiment: best, experiments: [experiment(0), experiment(1), experiment(2, { worse_sessions: ["s1", "s2"] })] }), sessionName)!;
    expect(r.badge).toEqual({ label: "Not passed", tone: "neutral" });
    expect(r.line).toBe("The limit on Experiments ended the Loop. Best Experiment: Experiment 2. The Loop ran for 2 h 10 min.");
    expect(r.cards).toEqual([
      { label: "Experiment 2", value: "64%", sub: "mean over 5 Runs" },
      { label: "Control Experiment", value: "51%", sub: "mean over 5 Runs" },
      { label: "Experiments", value: "2", sub: "after the Control Experiment · limit 6" },
    ]);
    expect(r.worse).toEqual({ text: "2 sessions did worse than in the Control Experiment", sessions: [{ id: "s1", name: "refund-01" }, { id: "s2", name: "refund-02" }] });
    expect(JSON.stringify(r)).not.toMatch(/winner/i);
  });

  it("names the best Experiment after the budget", () => {
    const r = loopEnd(loop({ outcome: "budget_reached", best_experiment: { ...best, runs: 10 } }))!;
    expect(r.line).toBe("The budget ended the Loop. Best Experiment: Experiment 2. The Loop ran for 2 h 10 min.");
    expect(r.cards[0]).toEqual({ label: "Experiment 2", value: "64%", sub: "mean over 10 Runs" });
  });

  it("says when no Experiment did better than the Control Experiment", () => {
    const r = loopEnd(loop({ outcome: "max_experiments", no_experiment_did_better: true }))!;
    expect(r.line).toBe("The limit on Experiments ended the Loop. No Experiment did better than the Control Experiment. The Loop ran for 2 h 10 min.");
    expect(r.cards[0]).toEqual({ label: "Control Experiment", value: "51%", sub: "mean over 5 Runs" });
    expect(r.worse).toBeUndefined();
  });

  it("says when a limit ended the Loop before any Experiment finished all of its Runs", () => {
    const r = loopEnd(loop({ outcome: "budget_reached", experiments: [experiment(0, { mean: "0.5100" }), experiment(1, { state: "running", mean: null, runs: [completeRun(1)] })] }))!;
    expect(r.line).toBe("The budget ended the Loop before any Experiment finished all of its Runs. The Loop ran for 2 h 10 min.");
    expect(r.cards).toEqual([
      { label: "Control Experiment", value: "51%", sub: "mean over 5 Runs" },
      { label: "Experiments", value: "1", sub: "after the Control Experiment · limit 6" },
    ]);
  });

  it.each([
    ["cancelled", "stopped_by_user", "The Loop owner canceled the Loop."],
    ["cancelled", "stopped_idle", "No change came before the wait limit."],
    ["failed", "error", "The Loop ended with an error."],
  ] as const)("says that a %s Loop (%s) did not finish, with no best Experiment", (status, outcome, reason) => {
    const r = loopEnd(loop({ status, outcome, best_experiment: best }))!;
    expect(r).toEqual({ badge: null, line: `The Loop did not finish. ${reason}`, cards: [], worse: null, note: null });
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
