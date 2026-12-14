import { describe, expect, it } from "vitest";
import type { EvalAggregate } from "../api/client";
import type { LoopDetail } from "../api/evalve";
import { backendLoopOf, evaluatorRef, experimentReliability, LOOP_NOT_AVAILABLE, loopCardSquares, loopRunningText, loopRunLine, loopRunOf, loopSquare, NOT_A_LOOP_RUN, sessionsWithoutReplay, tabRunLine, type TabLoop } from "./loopSessionResults";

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

  it("finds the sessions of the Loop run that no replay stands for", () => {
    expect(sessionsWithoutReplay(run, new Set(["s10", "s49"])).map((x) => x.session_id)).toEqual(["s45"]);
    expect(sessionsWithoutReplay(run, new Set(["s10", "s45", "s49"]))).toEqual([]);
    expect(sessionsWithoutReplay({ result: null }, new Set())).toEqual([]);
  });

  it("gives no score to a replay with no recorded session", () => {
    expect(loopCardSquares(card("mini", 1), run, () => null).get("p10")).toEqual({ state: "no-score", label: "No score" });
  });
});

// The Experiments tab: a Loop with n = 2, its Control experiment and one change.
describe("the Experiments tab, for an experiment of a Loop", () => {
  type Experiment = LoopDetail["experiments"][number];
  type Run = Experiment["runs"][number];
  const evaluation = (passed: boolean | null, counts: boolean, n_a = false) => ({ passed, n_a, counts });
  // Run #4 of evalve-6566fe7d-…-exp-0, as in loopCardSquares.
  const sessions = [
    { session_id: "s10", result: "pass", evaluations: { "full@2": evaluation(true, false), "mini@1": evaluation(true, true) } },
    { session_id: "s45", result: "fail", evaluations: { "full@2": evaluation(false, true), "mini@1": evaluation(false, true) } },
    { session_id: "s49", result: "not_counted", evaluations: { "full@2": evaluation(null, false, true), "mini@1": evaluation(false, false) } },
  ];
  const result = (outcome: "complete" | "incomplete" = "complete") => ({ outcome, passed: 1, failed: 1, unscored: 0, run_error: null, sessions });
  const run = (number: number, r: ReturnType<typeof result> | null = result()) => ({ number, run_id: `k${number}`, result: r }) as unknown as Run;
  const experiment = (number: number, mean: string | null, runs: Run[], state = "complete") => ({ number, mean, state, runs }) as unknown as Experiment;
  const loopOf = (experiments: Experiment[], n: number | null = 2, status = "running") => ({ loop_id: LOOP_ID, status, setup: { n }, experiments }) as unknown as LoopDetail;
  const card = (name: string, version: number) =>
    ({ name: "targeted_fix_scope", evaluator_name: name, evaluator_version: version, evaluator_version_id: `${name}-v${version}`, replays: [] }) as unknown as EvalAggregate;
  const cards = [card("mini", 1), card("full", 2)];

  describe("experimentReliability", () => {
    const loop = loopOf([experiment(0, "0.6667", [run(1), run(2)]), experiment(1, "0.7667", [run(1), run(2)]), experiment(2, null, [run(1)], "running"), experiment(3, "0.5", [run(1), run(2)])]);

    it("gives the reliability score as the Loop page, and the points from the Control experiment", () => {
      expect(experimentReliability(loop, 1)).toEqual({ cell: "77%", controlPoints: 10 });
      expect(experimentReliability(loop, 3)).toEqual({ cell: "50%", controlPoints: -17 });
    });

    it("gives the Control experiment its score with no change", () => {
      expect(experimentReliability(loop, 0)).toEqual({ cell: "67%", controlPoints: null });
    });

    it("gives the Run it waits for before a score, with no change", () => {
      expect(experimentReliability(loop, 2)).toEqual({ cell: "Run 2 of 2", controlPoints: null });
    });

    it("gives no change when the Control experiment has no score", () => {
      expect(experimentReliability(loopOf([experiment(0, null, []), experiment(1, "0.8", [run(1), run(2)])]), 1)?.controlPoints).toBeNull();
    });

    it("is null when the Loop has no experiment of that number", () => {
      expect(experimentReliability(loop, 9)).toBeNull();
    });
  });

  describe("loopRunLine", () => {
    const loop = loopOf([experiment(1, "0.5", [run(1), run(2, result("incomplete")), run(3), run(4), run(5, null)])]);

    it("gives the words of the Loop page and the sessions that do not count", () => {
      const r = loopRunLine(loop, 1, "k1", cards);
      expect(r.state === "ready" && [r.line.text, r.line.notes, r.line.confirmation]).toEqual(["1 of 2 sessions passed", ["1 not counted"], false]);
    });

    it("counts each evaluator with the squares of its card, in the order of the cards", () => {
      const r = loopRunLine(loop, 1, "k1", cards);
      expect(r.state === "ready" && r.line.evaluators.map((e) => [e.name, e.counts.passed, e.counts.failed, e.counts.notCounted])).toEqual([
        ["full", 0, 1, 2],
        ["mini", 1, 1, 1],
      ]);
    });

    it("marks the runs after the first n complete runs as confirmation; an incomplete run does not move the count", () => {
      expect([1, 2, 3, 4].map((n) => { const r = loopRunLine(loop, 1, `k${n}`, cards); return r.state === "ready" && r.line.confirmation; })).toEqual([false, false, false, true]);
    });

    it("keeps the summary of the Loop when Kitaru gave no result", () => {
      const r = loopRunLine(loop, 1, "k2", []);
      expect(r.state === "ready" && [r.line.text, r.line.evaluators.length]).toEqual(["Incomplete", 0]);
    });

    it("says Incomplete for an incomplete run, as the Loop page", () => {
      const r = loopRunLine(loop, 1, "k2", cards);
      expect(r.state === "ready" && r.line.text).toBe("Incomplete");
    });

    it("waits for a run that the backend has not collected yet", () => {
      expect(loopRunLine(loop, 1, "k5", cards)).toEqual({ state: "waiting", confirmation: true });
    });

    it("never waits for a run of a Loop that ended before the backend collected it", () => {
      const ended = loopOf([experiment(1, "0.5", [run(1), run(2, null)])], 2, "cancelled");
      expect(loopRunLine(ended, 1, "k2", cards)).toEqual({ state: "uncollected" });
      expect(tabRunLine({ kind: "ready", loop: ended, experiment: 1 }, "k2", cards)).toEqual({ kind: "message", text: "The Loop has no session results for this run." });
    });

    it("is missing for a run that the Loop does not list", () => {
      expect(loopRunLine(loop, 1, "k9", cards)).toEqual({ state: "missing" });
      expect(loopRunLine(loop, 7, "k1", cards)).toEqual({ state: "missing" });
    });
  });

  describe("loopRunningText", () => {
    const tenSessions = Array.from({ length: 10 }, (_, i) => ({ session_id: `s${i}` }));
    const open = (provisional: { session_id: string }[] | null) => ({ number: 2, run_id: "k2", result: null, provisional }) as unknown as Run;
    const withSessions = (runs: Run[], status = "running") => loopOf([{ ...experiment(1, "0.5", runs), sessions: tenSessions } as unknown as Experiment], 2, status);

    it("gives the words of the Loop page for the open run: the sessions with a Provisional result", () => {
      expect(loopRunningText(withSessions([run(1), open([{ session_id: "s1" }, { session_id: "s2" }, { session_id: "s3" }, { session_id: "s4" }])]), 1, "k2")).toBe("Running, 4 of 10 sessions scored");
      expect(loopRunningText(withSessions([run(1), open(null)]), 1, "k2")).toBe("Running");
    });

    it("is null for a collected run, a run the Loop does not list, and a Loop that ended", () => {
      expect(loopRunningText(withSessions([run(1), open([])]), 1, "k1")).toBeNull();
      expect(loopRunningText(withSessions([run(1), open([])]), 1, "k9")).toBeNull();
      expect(loopRunningText(withSessions([run(1), open([])], "cancelled"), 1, "k2")).toBeNull();
    });
  });

  describe("tabRunLine", () => {
    const loop = loopOf([experiment(1, "0.5", [run(1), run(2, null)])]);
    const ready: TabLoop = { kind: "ready", loop, experiment: 1 };

    it("uses the Loop for an experiment of a Loop", () => {
      const r = tabRunLine(ready, "k1", cards);
      expect(r.kind === "line" && r.line.text).toBe("1 of 2 sessions passed");
    });

    it("uses the results that Kitaru gives for an experiment with no Loop", () => {
      const kitaru = [{ ...card("mini", 1), replays: [{ replay_id: "p1", result: { passed: true } }, { replay_id: "p2", result: { passed: null } }] }] as unknown as EvalAggregate[];
      const r = tabRunLine({ kind: "none" }, "k1", kitaru);
      expect(r.kind === "line" && [r.line.text, r.line.notes]).toEqual(["1 of 1 session passed", ["1 not counted"]]);
    });

    it("shows … while the results or the Loop load, or the run is not collected yet", () => {
      expect(tabRunLine(ready, "k1", undefined).kind).toBe("loading");
      expect(tabRunLine({ kind: "loading" }, "k1", cards).kind).toBe("loading");
      expect(tabRunLine(ready, "k2", cards)).toEqual({ kind: "loading", confirmation: false });
    });

    it("falls back to the results that Kitaru gives, with a note, when the Loop does not load or does not list the run", () => {
      const kitaru = [{ ...card("mini", 1), replays: [{ replay_id: "p1", result: { passed: true } }] }] as unknown as EvalAggregate[];
      const failed = tabRunLine({ kind: "error" }, "k1", kitaru);
      expect(failed.kind === "line" && [failed.line.text, failed.note]).toEqual(["1 of 1 session passed", LOOP_NOT_AVAILABLE]);
      const outside = tabRunLine(ready, "k9", kitaru);
      expect(outside.kind === "line" && [outside.line.text, outside.note]).toEqual(["1 of 1 session passed", NOT_A_LOOP_RUN]);
    });

    it("applies the rule of the Loop to the results that Kitaru gives: a canceled run is Incomplete", () => {
      const kitaru = [{ ...card("mini", 1), replays: [{ replay_id: "p1", result: { passed: true } }] }] as unknown as EvalAggregate[];
      const r = tabRunLine({ kind: "none" }, "k1", kitaru, "canceled");
      expect(r.kind === "line" && [r.line.text, r.line.detail]).toEqual(["Incomplete", "The run was canceled"]);
    });
  });
});
