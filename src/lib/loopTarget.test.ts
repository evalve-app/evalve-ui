import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoopDetail } from "../api/evalve";
import { boundedRequest, completeRuns, controlExperiment, controlView, deadlinePassed, evaluatorVerdict, firstChangeWait, reachesAfterRounding, meanDecimal, roundingNote, timeLeft } from "./loopTarget";

const DEADLINE = "2026-12-04T12:00:00Z";
const firstChange = { experiment: 1, idle_deadline: DEADLINE } as LoopDetail["needs"];
const control = (mean: string) => ({ number: 0, name: "Control", experiment_id: "control", override: {}, change: "", state: "complete", mean, confirmation_mean: null, worse_sessions: [], sessions: [], runs: [] }) as unknown as LoopDetail["experiments"][number];
// A Loop just after its Control Experiment, waiting for the coding agent's first change.
const loop = (over: Partial<LoopDetail> = {}): LoopDetail =>
  ({
    loop_id: "loop-647", name: "Refunds", agent_id: "agent", owner_account_id: "owner", status: "running", outcome: null, reason: null,
    setup: { n: 5, k: 3, target: "1.0", max_experiments: 4 },
    next: { action: "needs_change", runs: 5, recorded_cost_usd: "1", accounted_cost_usd: "1" },
    needs: firstChange,
    experiments: [control("0.6")],
    ...over,
  }) as LoopDetail;
const target = (value: string) => ({ ...loop().setup, target: value });

afterEach(() => vi.useRealTimers());

describe("means and targets as two decimals", () => {
  it.each([["0", "0.00"], ["0.6", "0.60"], ["0.6667", "0.67"], ["0.8055", "0.81"], ["0.804", "0.80"], ["1", "1.00"], ["1.0", "1.00"], ["0.6666666666666666666666666667", "0.67"]])("shows %s as %s", (score, label) => expect(meanDecimal(score)).toBe(label));

  it("rounds exact halves up from the decimal digits, not from a float", () => {
    expect(meanDecimal("0.665")).toBe("0.67");
    expect(meanDecimal("0.805")).toBe("0.81");
    expect(meanDecimal("0.6649999")).toBe("0.66");
  });

  it("shows an actual mean of 0.996 as 0.996, never as the 1.00 it compares as", () => {
    expect(meanDecimal("0.996", "1.0")).toBe("0.996");
  });

  it("adds just enough decimals when a mean below its target would show as the target", () => {
    expect(meanDecimal("0.99996", "1.0")).toBe("0.99996");
    expect(meanDecimal("0.9999996", "1.0")).toBe("0.9999996");
    expect(meanDecimal("0.79996", "0.80")).toBe("0.79996");
    expect(meanDecimal("0.7951", "0.7959")).toBe("0.795");
    expect(meanDecimal("0.99996")).toBe("1.00");
  });

  it("keeps two decimals for a mean at or above its target, or one that already shows apart", () => {
    expect(meanDecimal("0.85", "0.80")).toBe("0.85");
    expect(meanDecimal("0.994", "1.0")).toBe("0.99");
  });
});

describe("the backend's comparison rule, for wording only", () => {
  it.each([
    ["0.996", "1.0", true],
    ["0.79996", "0.80", true],
    ["0.805", "0.81", true],
    ["0.8049999", "0.81", false],
    ["0.994", "1.0", false],
    ["0", "0", true],
  ])("score %s against target %s reaches it: %s", (score, goal, reaches) => expect(reachesAfterRounding(score, goal)).toBe(reaches));

  it("explains a score that met its target only after rounding", () => {
    expect(roundingNote("0.996", "1.0")).toBe("Met the target after rounding: 0.996 rounds to 1.00 for the target check.");
    expect(roundingNote("0.79996", "0.80")).toBe("Met the target after rounding: 0.79996 rounds to 0.80 for the target check.");
    expect(roundingNote("0.7951", "0.7959")).toBe("Met the target after rounding: 0.795 rounds to 0.80 for the target check.");
  });

  it("has no note for a score at or above its target, one that missed it, or a missing score", () => {
    expect(roundingNote("1.0", "1.0")).toBeNull();
    expect(roundingNote("0.85", "0.80")).toBeNull();
    expect(roundingNote("0.994", "1.0")).toBeNull();
    expect(roundingNote(null, "1.0")).toBeNull();
  });
});

describe("the Control Experiment section", () => {
  it("shows the actual Control score, the default target and the rounding note for already_passing", () => {
    const passing = loop({ status: "completed", outcome: "already_passing", next: null, needs: null, experiments: [control("0.996")] });
    expect(controlView(passing)).toEqual({
      score: "0.996",
      target: "1.00",
      note: "Met the target after rounding: 0.996 rounds to 1.00 for the target check.",
      nextStep: "The Control Experiment already met the target",
      deadline: null,
    });
  });

  it("explains a custom target that Control met after rounding", () => {
    const passing = loop({ status: "completed", outcome: "already_passing", next: null, needs: null, setup: target("0.80"), experiments: [control("0.79996")] });
    expect(controlView(passing)).toMatchObject({ score: "0.79996", target: "0.80", note: "Met the target after rounding: 0.79996 rounds to 0.80 for the target check." });
  });

  it("has no rounding note when Control met the target as it is", () => {
    const passing = loop({ status: "completed", outcome: "already_passing", next: null, needs: null, setup: target("0.80"), experiments: [control("0.85")] });
    expect(controlView(passing)).toMatchObject({ score: "0.85", target: "0.80", note: null });
  });

  it("waits for the coding agent's first change below the target, with the backend's deadline", () => {
    expect(controlView(loop({ experiments: [control("0.994")] }))).toEqual({
      score: "0.99",
      target: "1.00",
      note: null,
      nextStep: "Waiting for the coding agent's first change",
      deadline: DEADLINE,
    });
  });

  it("shows expiry only from the backend outcome, and keeps the Control score", () => {
    const stopped = loop({ status: "cancelled", outcome: "stopped_idle", next: null, needs: null });
    expect(controlView(stopped)).toMatchObject({ score: "0.60", nextStep: "Loop stopped: the wait limit expired", deadline: null });
  });

  it("keeps the actual Control score after later Experiments, with no next step of its own", () => {
    const later = loop({ needs: { ...firstChange!, experiment: 2 }, experiments: [control("0.6"), { ...control("0.7"), number: 1 }] });
    expect(controlView(later)).toMatchObject({ score: "0.60", target: "1.00", nextStep: null, deadline: null });
  });

  it("shows nothing before the Control Experiment has a mean", () => {
    expect(controlView(loop({ experiments: [] }))).toBeNull();
    expect(controlView(loop({ experiments: [{ ...control("0"), mean: null } as unknown as LoopDetail["experiments"][number]] }))).toBeNull();
  });

  it("keeps the Control evidence even when later Experiments are in the response first", () => {
    const first = control("0.6");
    expect(controlExperiment(loop({ experiments: [{ ...first, number: 2 }, first] }))).toBe(first);
  });
});

describe("the first-change wait", () => {
  it("only waits for the change of Experiment 1 on a running Loop", () => {
    expect(firstChangeWait(loop())).toEqual({ deadline: DEADLINE });
    expect(firstChangeWait(loop({ needs: { ...firstChange!, experiment: 2 } }))).toBeNull();
    expect(firstChangeWait(loop({ next: { ...loop().next!, action: "replay" } }))).toBeNull();
  });

  it.each(["completed", "cancelled", "failed"] as const)("has no wait after %s", (status) => expect(firstChangeWait(loop({ status }))).toBeNull());

  it("treats local zero as a need to check with the backend", () => {
    const now = Date.parse(DEADLINE);
    expect(deadlinePassed(DEADLINE, now)).toBe(true);
    expect(deadlinePassed(DEADLINE, now - 1)).toBe(false);
    expect(deadlinePassed(null, now)).toBe(false);
  });

  it("counts down from the absolute deadline and never shows a negative time", () => {
    expect(timeLeft(DEADLINE, Date.parse(DEADLINE) - 3_661_000)).toBe("1h 1m 1s");
    expect(timeLeft(DEADLINE, Date.parse(DEADLINE) + 1)).toBe("0m 0s");
  });
});

describe("the bounded status request", () => {
  it("bounds a hung request and aborts its fetch", async () => {
    vi.useFakeTimers();
    let sentSignal: AbortSignal | undefined;
    const pending = boundedRequest((signal) => { sentSignal = signal; return new Promise(() => {}); }, new AbortController().signal, 100);
    const rejected = expect(pending).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(100);
    await rejected;
    expect(sentSignal?.aborted).toBe(true);
  });

  it("aborts work when its page or account changes", async () => {
    const parent = new AbortController();
    const pending = boundedRequest(() => new Promise(() => {}), parent.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    parent.abort();
    await rejected;
  });

  it("clears its timeout after a completed request", async () => {
    vi.useFakeTimers();
    let sentSignal: AbortSignal | undefined;
    expect(await boundedRequest((signal) => { sentSignal = signal; return Promise.resolve("done"); }, new AbortController().signal, 100)).toBe("done");
    await vi.advanceTimersByTimeAsync(100);
    expect(sentSignal?.aborted).toBe(false);
  });
});

describe("Control evaluator labels", () => {
  it("keeps excluded results visible and identifies N/A", () => {
    expect(evaluatorVerdict({ counts: false, passed: true })).toContain("Not included");
    expect(evaluatorVerdict({ counts: true, passed: null })).toBe("N/A");
    expect(evaluatorVerdict({ passed: true })).toBe("Passed");
    expect(evaluatorVerdict({ passed: false })).toBe("Failed");
  });
});

describe("the complete Runs of the Control Experiment", () => {
  const withRuns = (...outcomes: ("complete" | "incomplete" | null)[]) =>
    ({ ...control("0.6"), runs: outcomes.map((outcome, i) => ({ number: i + 1, result: outcome ? { outcome } : null })) }) as unknown as LoopDetail["experiments"][number];

  it("keeps only the Runs with a complete result, which decide what counts in the evidence of every Run", () => {
    expect(completeRuns(withRuns("complete", "incomplete", null, "complete")).map((run) => run.number)).toEqual([1, 4]);
  });

  it("is empty before the Control Experiment", () => {
    expect(completeRuns(null)).toEqual([]);
  });
});
