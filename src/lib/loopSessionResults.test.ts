import { describe, expect, it } from "vitest";
import type { EvalAggregate } from "../api/client";
import type { LoopDetail } from "../api/evalve";
import { backendLoopOf, evaluatorRef, loopCardSquares, loopRunOf, loopSquare } from "./loopSessionResults";

const LOOP_ID = "6566fe7d-2b56-4e14-9cee-07e69c7eeae7";

describe("backendLoopOf", () => {
  it("gives the Loop and the experiment number of an experiment that belongs to a Loop of the Evalve backend", () => {
    expect(backendLoopOf(`evalve-${LOOP_ID}-exp-0`)).toEqual({ loopId: LOOP_ID, experiment: 0 });
    expect(backendLoopOf(`evalve-${LOOP_ID}-exp-12`)).toEqual({ loopId: LOOP_ID, experiment: 12 });
  });

  it("is null for an experiment that does not belong to a Loop", () => {
    expect(backendLoopOf("studybot-scope-test")).toBeNull();
    expect(backendLoopOf(`evalve-${LOOP_ID}`)).toBeNull();
  });

  // A Skill Loop has no Loop in the Evalve backend, so no session results to load.
  it("is null for an experiment of a Skill Loop", () => {
    expect(backendLoopOf("day-30-refunds-round-2")).toBeNull();
  });
});

describe("loopRunOf", () => {
  const run = (number: number, runId: string | null) => ({ number, run_id: runId, result: null }) as LoopDetail["experiments"][number]["runs"][number];
  const loop = {
    loop_id: LOOP_ID,
    experiments: [
      { number: 0, runs: [run(1, "kitaru-a"), run(2, "kitaru-b")] },
      { number: 1, runs: [run(1, "kitaru-c"), run(2, null)] },
    ],
  } as unknown as LoopDetail;

  it("finds the Loop run with the Kitaru run id, in the experiment of that number", () => {
    expect(loopRunOf(loop, 0, "kitaru-b")).toBe(loop.experiments[0].runs[1]);
    expect(loopRunOf(loop, 1, "kitaru-c")).toBe(loop.experiments[1].runs[0]);
  });

  it("is null when the experiment has no run with that id", () => {
    expect(loopRunOf(loop, 0, "kitaru-c")).toBeNull();
    expect(loopRunOf(loop, 0, "kitaru-z")).toBeNull();
  });

  it("is null when the Loop has no experiment of that number", () => {
    expect(loopRunOf(loop, 5, "kitaru-a")).toBeNull();
  });

  it("takes the id of the result for a run with no id of its own, as the Loop page", () => {
    const collected = { number: 3, run_id: null, result: { run_id: "kitaru-d" } } as unknown as LoopDetail["experiments"][number]["runs"][number];
    const withResult = { loop_id: LOOP_ID, experiments: [{ number: 0, runs: [collected] }] } as unknown as LoopDetail;
    expect(loopRunOf(withResult, 0, "kitaru-d")).toBe(collected);
  });
});

describe("evaluatorRef", () => {
  it("is the name@version that the session results of a Loop use as the key of an evaluator", () => {
    expect(evaluatorRef({ evaluator_name: "studybot-targeted-fix-scope", evaluator_version: 2 })).toBe("studybot-targeted-fix-scope@2");
  });

  it("is null when the card has no evaluator name or version", () => {
    expect(evaluatorRef({ evaluator_name: null, evaluator_version: 2 })).toBeNull();
    expect(evaluatorRef({ evaluator_name: "scope", evaluator_version: null })).toBeNull();
  });
});

describe("loopSquare", () => {
  const REF = "scope@2";
  type Evaluation = { passed: boolean | null; n_a: boolean; counts: boolean };
  const session = (result: "pass" | "fail" | "not_counted" | "unscored", evaluation?: Evaluation) =>
    ({ session_id: "s1", result, evaluations: evaluation ? { [REF]: evaluation } : {} }) as Parameters<typeof loopSquare>[0];

  it("gives the square of the Loop tab for each session result", () => {
    expect(loopSquare(session("pass", { passed: true, n_a: false, counts: true }), REF)).toEqual({ state: "pass", label: "Pass" });
    expect(loopSquare(session("fail", { passed: false, n_a: false, counts: true }), REF)).toEqual({ state: "fail", label: "Fail" });
    expect(loopSquare(session("fail", { passed: null, n_a: true, counts: true }), REF)).toEqual({ state: "fail", label: "N/A, which counts as a fail" });
    expect(loopSquare(session("not_counted", { passed: true, n_a: false, counts: false }), REF)).toEqual({ state: "not-counted", label: "Not counted" });
  });

  it("gives no score to a session that the run could not score", () => {
    expect(loopSquare(session("unscored", { passed: true, n_a: false, counts: true }), REF)).toEqual({ state: "no-score", label: "No score" });
  });

  it("gives no score to a session that the run does not list", () => {
    expect(loopSquare(undefined, REF)).toEqual({ state: "no-score", label: "No score" });
  });

  it("does not count an evaluator that has no result for the session, as the Loop tab", () => {
    expect(loopSquare(session("pass"), REF)).toEqual({ state: "not-counted", label: "Not counted" });
  });
});

describe("loopCardSquares", () => {
  const evaluation = (passed: boolean | null, counts: boolean, n_a = false) => ({ passed, n_a, counts });
  // Run #4 of evalve-6566fe7d-…-exp-0, three of its sessions: s10, s45 and s49.
  const sessions = [
    { session_id: "s10", result: "pass", evaluations: { "full@2": evaluation(true, false), "mini@1": evaluation(true, true) } },
    { session_id: "s45", result: "fail", evaluations: { "full@2": evaluation(false, true), "mini@1": evaluation(false, true) } },
    { session_id: "s49", result: "not_counted", evaluations: { "full@2": evaluation(null, false, true), "mini@1": evaluation(false, false) } },
  ];
  const run = { result: { sessions } } as unknown as Parameters<typeof loopCardSquares>[1];
  const card = (name: string, version: number) =>
    ({ name: "targeted_fix_scope", evaluator_name: name, evaluator_version: version, replays: ["p10", "p45", "p49", "p99"].map((id) => ({ replay_id: id, result: null })) }) as unknown as EvalAggregate;
  // Replay p99 has a recorded session that the Loop run does not list.
  const recorded = new Map([["p10", "s10"], ["p45", "s45"], ["p49", "s49"], ["p99", "s99"]]);

  it("gives each replay of a card the square of its session in the Loop run, for the card's evaluator", () => {
    const full = loopCardSquares(card("full", 2), run, (id) => recorded.get(id) ?? null);
    expect([...full].map(([id, sq]) => [id, sq.state])).toEqual([["p10", "not-counted"], ["p45", "fail"], ["p49", "not-counted"], ["p99", "no-score"]]);
    const mini = loopCardSquares(card("mini", 1), run, (id) => recorded.get(id) ?? null);
    expect([...mini].map(([id, sq]) => [id, sq.state])).toEqual([["p10", "pass"], ["p45", "fail"], ["p49", "not-counted"], ["p99", "no-score"]]);
  });

  it("keeps the first replay of a session that the run replayed twice, as the Loop tab", () => {
    const twice = new Map([["p10", "s10"], ["p45", "s10"], ["p49", "s49"], ["p99", "s99"]]);
    const mini = loopCardSquares(card("mini", 1), run, (id) => twice.get(id) ?? null);
    expect([...mini.keys()]).toEqual(["p10", "p49", "p99"]);
  });

  it("gives no score to a replay with no recorded session", () => {
    expect(loopCardSquares(card("mini", 1), run, () => null).get("p10")).toEqual({ state: "no-score", label: "No score" });
  });
});
