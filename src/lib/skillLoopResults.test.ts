import { describe, expect, it } from "vitest";
import { finalResults, type FinalResultsLoop } from "./skillLoopResults";

describe("finalResults", () => {
  type FinalLap = FinalResultsLoop["laps"][number];
  const CASE_IDS = ["s1", "s2", "s3", "s4"];

  // One lap from the pass (1) and fail (0) results of each gating evaluator, in case order.
  function finalLap(lap: number, results: Record<string, number[]>, more: Partial<FinalLap> = {}): FinalLap {
    return {
      lap,
      runs: [],
      evaluatorReplays: Object.entries(results).map(([evaluator, passes]) => ({
        evaluator,
        replays: passes.map((p, i) => ({ caseId: CASE_IDS[i], caseName: `refund-0${i + 1}`, sessionId: null, passed: p === 1 })),
      })),
      ...more,
    };
  }

  const criteria = { max_rounds: 4 };
  const passed = { kind: "completed", passed: true, winnerLap: 2, title: "Experiment 2 passed", detail: "It met every check across 1 runs." } as const;
  const notPassed = { kind: "completed", passed: false, winnerLap: null, title: "No experiment passed", detail: "The loop ran all 4 experiments it was allowed after the control." } as const;

  // Lap 1 fixes two cases and breaks the fourth. Lap 2 passes each case.
  const laps = [
    finalLap(0, { "action-correct": [0, 0, 1, 1] }, { runs: [{ started_at: "2026-01-01T10:00:00Z", ended_at: "2026-01-01T10:03:00Z" }] }),
    finalLap(1, { "action-correct": [1, 1, 1, 0] }, { runs: [{ started_at: "2026-01-01T10:04:00Z", ended_at: "2026-01-01T10:08:00Z" }] }),
    finalLap(2, { "action-correct": [1, 1, 1, 1] }, { runs: [{ started_at: "2026-01-01T10:09:00Z", ended_at: "2026-01-01T10:12:05Z" }, { started_at: "2026-01-01T10:09:30Z", ended_at: null }] }),
  ];
  const passedLoop: FinalResultsLoop = { outcome: passed, laps, totalLaps: 3, criteria };
  // The first two laps in a loop that did not pass: lap 1 has the highest pass rate.
  const notPassedLoop: FinalResultsLoop = {
    outcome: notPassed,
    laps: [laps[0], laps[1], finalLap(2, { "action-correct": [1, 0, 1, 0] })],
    totalLaps: 3,
    criteria,
  };

  it("gives no section for a running loop and a canceled loop", () => {
    expect(finalResults({ ...passedLoop, outcome: { kind: "running", title: null, idleDeadline: null } })).toBeNull();
    expect(finalResults({ ...passedLoop, outcome: { kind: "canceled", title: null } })).toBeNull();
  });

  it("gives no section for a loop with no laps", () => {
    expect(finalResults({ ...passedLoop, laps: [], totalLaps: 0 })).toBeNull();
  });

  it("names the winning lap and the duration in the heading of a loop that passed", () => {
    const r = finalResults(passedLoop)!;
    expect(r.badge).toEqual({ label: "Passed", tone: "success" });
    expect(r.line).toBe("Experiment 2 passed · 12 min. It met every check across 1 runs.");
  });

  it("names the best lap in the heading of a loop that did not pass, with a neutral badge", () => {
    const r = finalResults(notPassedLoop)!;
    expect(r.badge).toEqual({ label: "Not passed", tone: "neutral" });
    expect(r.line).toBe("No experiment passed · Best experiment: experiment 1 · 8 min. The loop ran all 4 experiments it was allowed after the control.");
  });

  it("measures the duration from the earliest run start to the latest run end, in hours for a long loop", () => {
    const long = [
      finalLap(0, { "action-correct": [1, 1, 1, 1] }, { runs: [{ started_at: "2026-01-01T12:00:00Z", ended_at: "2026-01-01T12:30:00Z" }] }),
      finalLap(1, { "action-correct": [1, 1, 1, 1] }, { runs: [{ started_at: "2026-01-01T10:00:00Z", ended_at: "2026-01-01T11:00:00Z" }] }),
    ];
    expect(finalResults({ ...passedLoop, outcome: { ...passed, winnerLap: 1, title: "Experiment 1 passed" }, laps: long, totalLaps: 2 })!.line).toBe("Experiment 1 passed · 2 h 30 min. It met every check across 1 runs.");
  });

  it("leaves the duration out when no run has a start and an end", () => {
    const noTimes = laps.map((l) => ({ ...l, runs: [] }));
    expect(finalResults({ ...passedLoop, laps: noTimes })!.line).toBe("Experiment 2 passed. It met every check across 1 runs.");
  });

  it("gives one card for each gating evaluator with the count of the winning lap and of the baseline lap", () => {
    const two = [
      finalLap(0, { "action-correct": [0, 0, 1, 1], tone: [1, 1, 1, 0] }),
      finalLap(1, { "action-correct": [1, 1, 1, 1], tone: [1, 0, 1, 1] }),
    ];
    const r = finalResults({ ...passedLoop, outcome: { ...passed, winnerLap: 1 }, laps: two, totalLaps: 2 })!;
    expect(r.cards.slice(0, 2)).toEqual([
      { label: "action-correct", value: "100%", sub: "4 of 4 · was 2 of 4" },
      { label: "tone", value: "75%", sub: "3 of 4 · was 3 of 4" },
    ]);
    expect(r.cards.map((c) => c.label)).toEqual(["action-correct", "tone", "Got worse", "Experiments"]);
  });

  it("uses the best lap for the cards of a loop that did not pass", () => {
    expect(finalResults(notPassedLoop)!.cards[0]).toEqual({ label: "action-correct", value: "75%", sub: "3 of 4 · was 2 of 4" });
  });

  it("does not use the baseline lap as the best lap, also when no later lap has a higher pass rate", () => {
    const worse = { ...notPassedLoop, laps: [laps[0], finalLap(1, { "action-correct": [1, 0, 0, 0] })], totalLaps: 2 };
    const r = finalResults(worse)!;
    expect(r.line).toContain("Best experiment: experiment 1");
    expect(r.cards[0]).toEqual({ label: "action-correct", value: "25%", sub: "1 of 4 · was 2 of 4" });
  });

  it("does not count a case as got worse when a gating evaluator gave it no result", () => {
    const partial = finalLap(1, { "action-correct": [1, 1, 1, 1], tone: [1, 1] });
    const r = finalResults({ ...notPassedLoop, laps: [laps[0], partial], totalLaps: 2 })!;
    // No result is not a failure, so those cases did not get worse.
    expect(r.cards.find((c) => c.label === "Got worse")).toMatchObject({ value: "0" });
  });

  it("does not count a case as passed when a gating evaluator gave it no result", () => {
    // Experiment 1 has no failure, but two cases have no result from "tone": 2 of 4 passed. Experiment 2: 3 of 4.
    const partial = finalLap(1, { "action-correct": [1, 1, 1, 1], tone: [1, 1] });
    const full = finalLap(2, { "action-correct": [1, 1, 1, 0], tone: [1, 1, 1, 1] });
    const r = finalResults({ ...notPassedLoop, laps: [laps[0], partial, full] })!;
    expect(r.line).toContain("Best experiment: experiment 2");
  });

  it("names no best lap when only the baseline lap has a score", () => {
    const r = finalResults({ ...notPassedLoop, laps: [laps[0]], totalLaps: 1 })!;
    expect(r.line).not.toContain("Best experiment");
    expect(r.cards.map((c) => c.label)).toEqual(["Experiments"]);
  });

  it("counts the cases that got worse: passed in the baseline lap and failed in the lap in use", () => {
    expect(finalResults(passedLoop)!.cards[1]).toEqual({ label: "Got worse", value: "0", sub: "of 4 cases, control experiment to experiment 2" });
    expect(finalResults(notPassedLoop)!.cards[1]).toEqual({ label: "Got worse", value: "1", sub: "of 4 cases, control experiment to experiment 1" });
  });

  it("counts a case as got worse when it fails one of two gating evaluators", () => {
    const two = [
      finalLap(0, { "action-correct": [1, 1, 1, 1], tone: [1, 1, 1, 1] }),
      finalLap(1, { "action-correct": [1, 1, 1, 1], tone: [1, 0, 1, 1] }),
    ];
    const r = finalResults({ ...passedLoop, outcome: { ...passed, winnerLap: 1 }, laps: two, totalLaps: 2 })!;
    expect(r.cards.find((c) => c.label === "Got worse")!.value).toBe("1");
  });

  it("names no change and no second experiment when the control experiment is the winning experiment", () => {
    const r = finalResults({ ...passedLoop, outcome: { ...passed, winnerLap: 0, title: "The control passed" } })!;
    expect(r.cards.find((c) => c.label === "Got worse")).toEqual({ label: "Got worse", value: "0", sub: "of 4 cases" });
    expect(r.note.text).toBe("The loop only changed its own copy.");
  });

  it("gives the laps after the control experiment, with the limit from the loop settings", () => {
    expect(finalResults(passedLoop)!.cards[2]).toEqual({ label: "Experiments", value: "2", sub: "after the control experiment · limit 4" });
  });

  it("gives no limit on the Laps card for a loop with no settings", () => {
    expect(finalResults({ ...passedLoop, criteria: null })!.cards[2]).toEqual({ label: "Experiments", value: "2", sub: "after the control experiment" });
  });

  it("says that the agent was not changed, and points to the diff only for a loop that passed", () => {
    expect(finalResults(passedLoop)!.note).toEqual({ title: "Nothing was changed in your agent", text: "The loop only changed its own copy. The change of the winning experiment is below." });
    expect(finalResults(notPassedLoop)!.note).toEqual({ title: "Nothing was changed in your agent", text: "The loop only changed its own copy." });
  });
});
