import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, UnauthorizedError } from "../api/client";
import type { LoopDetail } from "../api/evalve";
import { canSetTarget, controlExperiment, deadlinePassed, evaluatorVerdict, parseTarget, saveTargetAndReconcile, targetHelp, targetRejection, targetRequest, targetWait, targetWaitText, timeLeft } from "./loopTarget";

const DEADLINE = "2026-12-04T12:00:00Z";
const loop = (over: Partial<LoopDetail> = {}): LoopDetail => ({
  loop_id: "loop-622", name: "Refunds", slug: "refunds", agent_id: "agent", owner_account_id: "owner", status: "running", outcome: null, reason: null,
  created_at: "2026-12-03T11:00:00Z", updated_at: "2026-12-03T12:00:00Z",
  setup: { name: "Refunds", cohort_version_id: "cohort", evaluators: [{ ref: "policy@1" }], tool_policy: { default: { type: "mock" } }, allowed_changes: ["system_prompt"], allowed_models: [], n: 5, k: 3, target: null, max_experiments: 4, budget_usd: "5", allow_live_tools: false },
  next: { action: "needs_target", runs: 5, recorded_cost_usd: "1", accounted_cost_usd: "1" }, needs: null,
  needs_target: { control_mean: "0.6000", idle_deadline: DEADLINE, sessions: [] },
  spend: { recorded_usd: "1", accounted_usd: "1", budget_usd: "5" }, runs: { used: 5, max: 45 },
  experiments: [{ number: 0, name: "Control", experiment_id: "control", override: {}, change: "", state: "complete", mean: "0.6000", confirmation_mean: null, worse_sessions: [], sessions: [], runs: [] }], winner: null, best_experiment: null, no_experiment_did_better: false,
  ...over,
});

afterEach(() => vi.useRealTimers());

describe("the target input", () => {
  it.each([["0.82", "0.82"], ["0.821", "0.83"], ["0.999", "1.00"], ["0.8200001", "0.83"], [" 0.5 ", "0.50"], ["1", "1.00"], ["1.000", "1.00"], ["0", "0.00"]])("rounds %s up to the target %s", (value, target) => {
    expect(parseTarget(value)).toEqual({ target, error: null });
  });

  it.each(["1.01", "1.001", "80", "100"])("rejects %s, a value above 1", (value) => {
    expect(parseTarget(value)).toEqual({ target: null, error: "Enter a target between 0 and 1." });
  });

  it.each(["80%", "0.8%", "80.55%"])("rejects the percentage %s", (value) => {
    expect(parseTarget(value)).toEqual({ target: null, error: "Enter the target as a decimal between 0 and 1, such as 0.85." });
  });

  it.each(["", " ", "NaN", "Infinity", "1e-1", "-0.5", "0,5", "0.8.1"])("rejects invalid input %s", (value) => {
    expect(parseTarget(value).target).toBeNull();
  });

  it("asks for a target above the Control mean, shown as two decimals", () => {
    expect(targetHelp("0.6")).toBe("Choose a target above the Control Experiment's mean pass^k, 0.60. You cannot change it after setting it.");
    expect(targetHelp("0.6650")).toBe("Choose a target above the Control Experiment's mean pass^k, 0.67. You cannot change it after setting it.");
  });

  it("allows a target of 1.00 when a waiting Control mean rounds to 1", () => {
    expect(targetHelp("0.9950")).toBe("The Control Experiment's mean pass^k rounds to 1.00. You can set a target of 1.00. You cannot change it after setting it.");
    expect(targetHelp("1.0000")).toBe("The Control Experiment's mean pass^k rounds to 1.00. You can set a target of 1.00. You cannot change it after setting it.");
    expect(parseTarget("1").target).toBe("1.00");
  });

  it("explains a confirmed rejection at the boundary with the next supported target", () => {
    expect(targetRejection(new ApiError(422, "Choose a higher target."), "0.66", "0.6600")).toBe("Choose a higher target. The Control Experiment's mean pass^k shown is rounded. Minimum target: 0.67.");
  });

  it("does not invent a minimum from a lower rejected value or a non-validation error", () => {
    expect(targetRejection(new ApiError(422, "Choose a higher target."), "0.60", "0.6667")).toBe("Choose a higher target.");
    expect(targetRejection(new ApiError(503, "Busy."), "0.6667", "0.6667")).toBe("Busy.");
    expect(targetRejection(new UnauthorizedError(), "0.8", "0.6")).toContain("sign-in ended");
  });
});

describe("the shared target and first-change wait", () => {
  it("only allows the owner to set a missing target on a waiting Loop", () => {
    expect(canSetTarget(loop(), "owner")).toBe(true);
    expect(canSetTarget(loop(), "other")).toBe(false);
    expect(canSetTarget(loop(), null)).toBe(false);
    expect(canSetTarget(loop({ status: "completed" }), "owner")).toBe(false);
    expect(canSetTarget(loop({ setup: { ...loop().setup, target: "0.8" } }), "owner")).toBe(false);
  });
  it("keeps the backend's deadline unchanged when the target is accepted", () => {
    const starting = loop();
    const accepted = loop({ setup: { ...starting.setup, target: "0.8" }, next: { ...starting.next!, action: "needs_change" }, needs_target: null, needs: { experiment: 1, idle_deadline: DEADLINE, allowed_changes: ["system_prompt"], allowed_models: [], overrides_tried: [], failed_cases: [] } });
    expect(targetWait(starting)).toEqual({ kind: "target", deadline: DEADLINE });
    expect(targetWait(accepted)).toEqual({ kind: "first_change", deadline: DEADLINE });
    expect(targetWaitText(starting)).toBe("Waiting for your target");
    expect(targetWaitText(accepted)).toBe("Waiting for the coding agent's first change");
  });

  it("does not show a first-change wait for later Experiments", () => {
    expect(targetWait(loop({ next: { ...loop().next!, action: "needs_change" }, needs: { experiment: 2, idle_deadline: DEADLINE, allowed_changes: [], allowed_models: [], overrides_tried: [], failed_cases: [] } }))).toBeNull();
  });

  it("treats local zero as a need to check, while expiry text requires the backend outcome", () => {
    const now = Date.parse(DEADLINE);
    expect(deadlinePassed(DEADLINE, now)).toBe(true);
    expect(deadlinePassed(null, now)).toBe(false);
    expect(targetWaitText(loop())).toBe("Waiting for your target");
    const stopped = loop({ status: "cancelled", outcome: "stopped_idle", next: null, needs_target: null });
    expect(targetWait(stopped)).toBeNull();
    expect(targetWaitText(stopped)).toBe("Loop stopped: the wait limit expired");
    expect(controlExperiment(stopped)?.mean).toBe("0.6000");
  });

  it.each(["completed", "cancelled", "failed"] as const)("has no target input wait after %s", (status) => expect(targetWait(loop({ status }))).toBeNull());

  it("keeps the Control evidence even when later Experiments are in the response first", () => {
    const control = loop().experiments[0];
    expect(controlExperiment(loop({ experiments: [{ ...control, number: 2 }, control] }))).toBe(control);
  });

  it("counts down from the absolute deadline and never shows a negative time", () => {
    expect(timeLeft(DEADLINE, Date.parse(DEADLINE) - 3_661_000)).toBe("1h 1m 1s");
    expect(timeLeft(DEADLINE, Date.parse(DEADLINE) + 1)).toBe("0m 0s");
  });
});

describe("target submission recovery", () => {
  it("publishes a confirmed response without an extra read or a second POST", async () => {
    const accepted = loop({ setup: { ...loop().setup, target: "0.8" } });
    const send = vi.fn().mockResolvedValue(accepted);
    const refresh = vi.fn();
    expect(await saveTargetAndReconcile(send, refresh)).toEqual({ kind: "confirmed", loop: accepted });
    expect(send).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([new ApiError(409, "Already set."), new TypeError("Response lost"), new ApiError(503, "Busy")])("reconciles an uncertain or concurrent write without resending", async (error) => {
    const accepted = loop({ setup: { ...loop().setup, target: "0.9" } });
    const send = vi.fn().mockRejectedValue(error);
    const refresh = vi.fn().mockResolvedValue(accepted);
    expect(await saveTargetAndReconcile(send, refresh)).toEqual({ kind: "confirmed", loop: accepted });
    expect(send).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows confirmed expiry when it wins a race with submission", async () => {
    const expired = loop({ status: "cancelled", outcome: "stopped_idle", next: null });
    expect(await saveTargetAndReconcile(() => Promise.reject(new ApiError(409, "Expired")), () => Promise.resolve(expired))).toEqual({ kind: "confirmed", loop: expired });
  });

  it("permits a deliberate retry only after a read confirms the target is still missing", async () => {
    const error = new TypeError("Response lost");
    expect(await saveTargetAndReconcile(() => Promise.reject(error), () => Promise.resolve(loop()))).toEqual({ kind: "rejected", error });
  });

  it("keeps an unresolved save locked when the status read fails too", async () => {
    expect(await saveTargetAndReconcile(() => Promise.reject(new TypeError()), () => Promise.reject(new TypeError()))).toEqual({ kind: "unknown" });
  });

  it.each([new ApiError(422, "Too low"), new ApiError(403, "Not the Loop owner"), new UnauthorizedError()])("shows definitive refusals without repeating the write", async (error) => {
    const refresh = vi.fn();
    expect(await saveTargetAndReconcile(() => Promise.reject(error), refresh)).toEqual({ kind: "rejected", error });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("bounds a hung request and aborts its fetch", async () => {
    vi.useFakeTimers();
    let sentSignal: AbortSignal | undefined;
    const pending = targetRequest((signal) => { sentSignal = signal; return new Promise(() => {}); }, new AbortController().signal, 100);
    const rejected = expect(pending).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(100);
    await rejected;
    expect(sentSignal?.aborted).toBe(true);
  });

  it("aborts work when its page or account changes", async () => {
    const parent = new AbortController();
    const pending = targetRequest(() => new Promise(() => {}), parent.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    parent.abort();
    await rejected;
  });

  it("clears its timeout after a completed request", async () => {
    vi.useFakeTimers();
    let sentSignal: AbortSignal | undefined;
    expect(await targetRequest((signal) => { sentSignal = signal; return Promise.resolve("done"); }, new AbortController().signal, 100)).toBe("done");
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
