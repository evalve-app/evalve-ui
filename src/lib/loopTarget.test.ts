import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoopDetail } from "../api/evalve";
import { boundedRequest, completeRuns, controlExperiment, deadlinePassed, evaluatorVerdict, firstChangeWait, loopTarget, reachesAfterRounding, reliabilityPercent, reliabilityRoundingNote, reliabilityTarget, timeLeft } from "./loopTarget";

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

afterEach(() => vi.useRealTimers());

describe("reliability percentages", () => {
  it.each([["0", "0%"], ["0.6", "60%"], ["0.6667", "67%"], ["0.8055", "81%"], ["0.804", "80%"], ["1", "100%"]])(
    "shows %s as %s", (score, label) => expect(reliabilityPercent(score)).toBe(label),
  );

  it("retains enough precision to distinguish a rounded score from its target", () => {
    expect(reliabilityPercent("0.996", "1.0")).toBe("99.6%");
    expect(reliabilityPercent("0.79996", "0.80")).toBe("79.996%");
    expect(reliabilityPercent("0.99996")).toBe("99.996%");
    expect(reliabilityTarget("0.8005")).toBe("80.05%");
    expect(reliabilityTarget(loopTarget({ target: null, effective_target: null }))).toBe("—");
    expect(reliabilityTarget(loopTarget({ target: "0.8", effective_target: null }))).toBe("80%");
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
    expect(reliabilityRoundingNote("0.996", "1.0")).toBe("Met the target after rounding to 100% for the target check.");
    expect(reliabilityRoundingNote("0.79996", "0.80")).toBe("Met the target after rounding to 80% for the target check.");
    expect(reliabilityRoundingNote("0.7951", "0.7959")).toBe("Met the target after rounding to 80% for the target check.");
  });

  it("has no note for a score at or above its target, one that missed it, or a missing score", () => {
    expect(reliabilityRoundingNote("1.0", "1.0")).toBeNull();
    expect(reliabilityRoundingNote("0.85", "0.80")).toBeNull();
    expect(reliabilityRoundingNote("0.994", "1.0")).toBeNull();
    expect(reliabilityRoundingNote(null, "1.0")).toBeNull();
  });
});

describe("the Control Experiment", () => {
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
